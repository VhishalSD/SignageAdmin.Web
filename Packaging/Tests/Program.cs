using SignageApp.Services;
using SignageApp.Models;

static void Check(bool condition)
{
    if (!condition) throw new Exception("Test failed");
}

static void Blocked(Action action)
{
    try { action(); }
    catch (Exception e) when (e is IOException or InvalidDataException or System.Text.Json.JsonException or UnauthorizedAccessException)
    {
        return;
    }
    throw new Exception("Expected refusal");
}

static string Slides(string root) => Path.Combine(root, "data", "slides.json");
static string Upload(string root) => Path.Combine(root, "uploads", "test.png");
static void Seed(string root, string json = """[{"Id":1,"Type":"vrije-slide","Afbeelding":"/uploads/test.png"}]""")
{
    Directory.CreateDirectory(Path.Combine(root, "data"));
    Directory.CreateDirectory(Path.Combine(root, "uploads"));
    File.WriteAllText(Slides(root), json);
    File.WriteAllText(Upload(root), "fictional");
}

static void Test(string name, Action<UpgradeStore,string> test)
{
    var temp = Directory.CreateTempSubdirectory("signage-test-").FullName;
    if (OperatingSystem.IsMacOS() && temp.StartsWith("/var/")) temp = "/private" + temp;
    try
    {
        var store = new UpgradeStore(temp);
        using var lease = store.Lock();
        test(store, Path.Combine(temp, "legacy"));
        Console.WriteLine("OK " + name);
    }
    finally { Directory.Delete(temp, true); }
}

Test("fresh", (s,l) => { Check(s.Prepare([l], false) == "fresh"); s.Complete(); });
Test("unknown existing installation", (s,l) => Blocked(() => s.Prepare([l], true)));
Test("empty target and interrupted upgrade", (s,l) =>
{
    Seed(l);
    Directory.CreateDirectory(s.Root);
    var id = s.Prepare([l], true);
    Directory.Delete(l, true); // Simulate old uninstaller and interruption before completion.
    Check(new UpgradeStore(Path.GetDirectoryName(s.Root)!).Prepare([l], true) == id);
    s.Complete();
    Check(File.ReadAllText(Upload(s.Root)) == "fictional");
});
Test("conflict", (s,l) =>
{
    Seed(l); Seed(s.Root, "[]");
    Blocked(() => s.Prepare([l], true));
    Check(File.ReadAllText(Slides(s.Root)) == "[]" && Directory.GetDirectories(s.Vault).Length == 2);
});
Test("equal datasets and intentional empty list", (s,l) =>
{
    Seed(s.Root, "[]"); Seed(l, "[]"); s.Prepare([l], true); s.Complete();
    Check(File.ReadAllText(Slides(s.Root)) == "[]");
});
Test("invalid JSON", (s,l) => { Seed(s.Root,"{"); Blocked(() => s.Prepare([l],true)); });
Test("missing upload", (s,l) =>
{
    Seed(l); File.Delete(Upload(l)); Blocked(() => s.Prepare([l], true));
});
Test("orphaned uploads", (s,l) =>
{
    Seed(s.Root); File.Delete(Slides(s.Root));
    Blocked(() => s.Prepare([l], true));
    Blocked(() => UpgradeStore.Initialize(l, s.Root));
});
Test("locked file", (s,l) =>
{
    Seed(l);
    using var locked = File.Open(Upload(l), FileMode.Open, FileAccess.ReadWrite, FileShare.None);
    Blocked(() => s.Prepare([l], true));
    Check(!File.Exists(Path.Combine(s.Vault, "pending")));
});
Test("failed backup", (s,l) =>
{
    Seed(s.Root);
    var other = Path.Combine(l, "Signage Beheer Backups");
    Directory.CreateDirectory(l); File.WriteAllText(other, "blocked");
    Blocked(() => new UpgradeStore(l).Prepare([s.Root], true));
    Check(File.Exists(Slides(s.Root)));
});
Test("corrupt backup and interrupted install", (s,l) =>
{
    Seed(s.Root);
    var id = s.Prepare([l], true);
    File.Delete(Upload(Path.Combine(s.Vault, id)));
    Blocked(s.Complete);
    Blocked(() => s.Prepare([l], true));
    Blocked(() => s.Restore(id));
    Check(File.Exists(Upload(s.Root)));
});
Test("controlled restore", (s,l) =>
{
    Seed(s.Root);
    var id = s.Prepare([l], true);
    s.Complete();
    File.WriteAllText(Slides(s.Root), "corrupt");
    File.WriteAllText(Upload(s.Root), "changed");
    File.WriteAllText(Path.Combine(s.Vault, "restore.pending"), id);
    Blocked(() => s.Prepare([l], true));
    s.Restore(id);
    Check(File.ReadAllText(Upload(s.Root)) == "fictional");
    Check(Directory.GetDirectories(s.Vault).Any(d => File.Exists(Slides(d)) && File.ReadAllText(Slides(d)) == "corrupt"));
});
Test("overlap", (s,l) => Blocked(() => UpgradeStore.Separate(s.Root, Path.Combine(s.Root, "data"))));
Test("atomic writes and failed replacement", (s,l) =>
{
    Seed(l, "[]");
    var service = new SlideService(StoragePaths.Create(l,true,""));
    service.AddSlide(new Slide { Id = 1, Titel = "test" });
    Check(File.ReadAllText(Slides(l)+".previous") == "[]");
    var saved = File.ReadAllText(Slides(l));
    File.Delete(Slides(l)+".previous");
    Directory.CreateDirectory(Slides(l)+".previous");
    Blocked(() => service.RemoveSlideById(1));
    Check(service.GetSlides().Count == 1 && saved == File.ReadAllText(Slides(l)));
    File.WriteAllText(Slides(l), "external");
    Blocked(() => service.RemoveSlideById(1));
    Check(File.ReadAllText(Slides(l)) == "external");
});
Test("corrupt manifest", (s,l) =>
{
    Seed(s.Root);
    var id = s.Prepare([l], true);
    File.AppendAllText(Path.Combine(s.Vault,id,"manifest.json"), " ");
    Blocked(s.Complete);
    Blocked(() => s.Restore(id));
});
Test("interruption after moving old root", (s,l) =>
{
    Seed(s.Root);
    var id = s.Prepare([l], true);
    s.Complete();
    File.WriteAllText(Path.Combine(s.Vault, "restore.pending"), id);
    Directory.Move(s.Root, Path.Combine(s.Vault, "interrupted.previous"));
    s.Restore(id);
    Check(File.Exists(Slides(s.Root)) && File.Exists(Upload(s.Root)));
});
Test("backend lock during upgrade", (s,l) => Blocked(() => s.Lock(backend: true).Dispose()));
Test("direct legacy initialization", (s,l) =>
{
    Seed(l);
    Directory.CreateDirectory(s.Root);
    UpgradeStore.Initialize(l,s.Root);
    Check(File.ReadAllText(Slides(l)) == File.ReadAllText(Slides(s.Root)));
    Check(File.ReadAllText(Upload(l)) == File.ReadAllText(Upload(s.Root)));
});
Test("duplicate slide identifiers", (s,l) =>
{
    Seed(l, """[{"Id":2,"Type":"pand"},{"Id":2,"Type":"pand"}]""");
    Blocked(() => s.Prepare([l], true));
});
Test("failed restore preflight keeps live storage available", (s,l) =>
{
    Seed(s.Root);
    var id = s.Prepare([l], true);
    s.Complete();
    File.WriteAllText(Path.Combine(s.Root, "unknown.txt"), "preserve");
    Blocked(() => s.Restore(id));
    Check(!File.Exists(Path.Combine(s.Vault, "restore.pending")) && File.Exists(Slides(s.Root)));
});

Test("guard rejects expired approval after shutdown", (_, _) =>
{
    const long day = 86400000;
    Check(UpdateRunner.IsApproved(1, 90 * day + 1, 90 * day));
    Check(!UpdateRunner.IsApproved(1, 90 * day + 1, 90 * day + 1));
    Check(!UpdateRunner.IsApproved(1, 90 * day + 2, day));
    Check(!UpdateRunner.IsApproved(2, day, 1));
    Check(!UpdateRunner.IsApproved(1, day, 365 * day));
});
