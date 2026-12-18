using System.Security.Cryptography;
using System.Text.Json;
using SignageApp.Models;

namespace SignageApp.Services;

// Shared by the installer helper and the installed backend. All paths are per user.
internal sealed class UpgradeStore(string local)
{
    internal string Root => Path.Combine(local, "Signage Beheer");
    internal string Vault => Path.Combine(local, "Signage Beheer Backups");
    private string Pending => Path.Combine(Vault, "pending");
    private string Recovery => Path.Combine(Vault, "restore.pending");
    private const string Slides = "data/slides.json";
    private record Manifest(int Format, DateTime CreatedUtc, string Source, SortedDictionary<string, string> Files);

    private static void Require(bool ok, string error)
    {
        if (!ok) throw new InvalidDataException(error);
    }

    // Directory.Exists silently returns false on access denied. Only absence is benign.
    private static bool Exists(string path)
    {
        try
        {
            var attributes = File.GetAttributes(path);
            Require(!attributes.HasFlag(FileAttributes.ReparsePoint), $"Koppeling in opslagpad: {path}");
            return true;
        }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }

    internal static void CheckPath(string path)
    {
        Require(Path.IsPathFullyQualified(path), "Absoluut pad vereist");
        for (DirectoryInfo? dir = new(path); dir != null; dir = dir.Parent)
            if (Exists(dir.FullName))
                Require(Directory.Exists(dir.FullName), $"Geen leesbare map: {dir.FullName}");
    }

    internal static void Separate(string first, string second)
    {
        string Full(string p)
        {
            var full = Path.GetFullPath(p);
            return Path.EndsInDirectorySeparator(full) ? full : full + Path.DirectorySeparatorChar;
        }
        var a = Full(first);
        var b = Full(second);
        Require(!a.StartsWith(b, StringComparison.OrdinalIgnoreCase) &&
                !b.StartsWith(a, StringComparison.OrdinalIgnoreCase), "Overlappende opslag- en installatiemappen");
    }

    internal FileStream Lock(bool backend = false)
    {
        CheckPath(Vault);
        Directory.CreateDirectory(Vault);
        var path = Path.Combine(Vault, "guard.lock");
        Exists(path);
        var lease = new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite,
            backend ? FileShare.ReadWrite : FileShare.None);
        try
        {
            if (backend) Require(!Exists(Pending) && !Exists(Recovery), "Onderbroken upgrade. Voer de installer opnieuw uit of herstel de back-up.");
            return lease;
        }
        catch { lease.Dispose(); throw; }
    }

    private static string Hash(string path)
    {
        using var stream = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream));
    }

    private static SortedDictionary<string, string> Scan(string root)
    {
        CheckPath(root);
        var result = new SortedDictionary<string, string>(StringComparer.Ordinal);
        void Walk(string folder)
        {
            if (!Exists(folder)) return;
            foreach (var item in Directory.EnumerateFileSystemEntries(folder))
            {
                Require(Exists(item), $"Bestand verdwenen: {item}");
                if (Directory.Exists(item)) Walk(item);
                else result.Add(Path.GetRelativePath(root, item).Replace(Path.DirectorySeparatorChar, '/'), Hash(item));
            }
        }
        Walk(Path.Combine(root, "data"));
        Walk(Path.Combine(root, "uploads"));
        return result;
    }

    internal static void Validate(string root)
    {
        var path = Path.Combine(root, Slides);
        var slides = JsonSerializer.Deserialize<List<Slide>>(File.ReadAllText(path));
        if (slides == null || slides.Any(s => s == null || s.Id <= 0 || string.IsNullOrWhiteSpace(s.Type)) ||
            slides.Select(s => s.Id).Distinct().Count() != slides.Count)
            throw new InvalidDataException("Ongeldige of dubbele slides");
        foreach (var slide in slides)
        {
            var url = (slide.Afbeelding ?? "").TrimStart('~', '/');
            if (!url.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase)) continue;
            var relative = Uri.UnescapeDataString(url.Split('?', '#')[0]);
            Require(!relative.Contains('\\') && !relative.Contains(':') && !relative.Split('/').Contains(".."),
                "Ongeldig uploadpad");
            var file = Path.Combine(root, relative);
            Require(Exists(file) && File.Exists(file), $"Upload ontbreekt: {relative}");
        }
    }

    private static void WriteNew(string path, string value)
    {
        using var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
        stream.Write(System.Text.Encoding.UTF8.GetBytes(value));
        stream.Flush(true);
    }

    private static void Mark(string path, string value)
    {
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        WriteNew(temp, value);
        File.Move(temp, path);
    }

    private static void Copy(string source, string destination, SortedDictionary<string, string> files)
    {
        foreach (var folder in new[] { "data", "uploads" })
            Directory.CreateDirectory(Path.Combine(destination, folder));
        foreach (var key in files.Keys)
        {
            var path = Path.Combine(destination, key);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            using var input = File.OpenRead(Path.Combine(source, key));
            using var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
            input.CopyTo(output);
            output.Flush(true);
        }
        Require(files.SequenceEqual(Scan(destination)) && files.SequenceEqual(Scan(source)),
            "Bestanden gewijzigd of kopie onvolledig");
    }

    private string Folder(string id)
    {
        Require(Guid.TryParseExact(id, "N", out _), "Ongeldig back-upnummer");
        return Path.Combine(Vault, id);
    }

    private Manifest Verify(string id, bool validate = true)
    {
        var folder = Folder(id);
        var path = Path.Combine(folder, "manifest.json");
        var seal = Path.Combine(folder, "verified.sha256");
        CheckPath(folder);
        Require(Exists(path) && Exists(seal) && Hash(path) == File.ReadAllText(seal), "Manifest beschadigd");
        var manifest = JsonSerializer.Deserialize<Manifest>(File.ReadAllText(path))!;
        var actual = Scan(folder);
        Require(manifest.Format == 1 && actual.Count > 0 && manifest.Files.OrderBy(f => f.Key, StringComparer.Ordinal).SequenceEqual(actual),
            "Back-up onvolledig of gewijzigd");
        if (validate) Validate(folder);
        return manifest with { Files = actual };
    }

    private string Snapshot(string source, SortedDictionary<string, string> files)
    {
        var id = Guid.NewGuid().ToString("N");
        var folder = Folder(id);
        var staging = folder + ".partial";
        Copy(source, staging, files);
        var manifest = Path.Combine(staging, "manifest.json");
        WriteNew(manifest, JsonSerializer.Serialize(new Manifest(1, DateTime.UtcNow, source, files)));
        WriteNew(Path.Combine(staging, "verified.sha256"), Hash(manifest));
        Directory.Move(staging, folder);
        Verify(id, false);
        return id;
    }

    // A direct backend launch must never initialize defaults over orphaned media.
    internal static void Initialize(string legacy, string root)
    {
        CheckPath(root);
        if (Exists(Path.Combine(root, Slides))) return;
        Require(Scan(root).Count == 0, "Gebruikersgegevens zonder slides.json. Herstel een back-up.");
        Require(Exists(legacy), "Migratiebron ontbreekt");
        var files = Scan(legacy);
        if (files.Count == 0) return;
        Validate(legacy);
        Separate(legacy, root);
        var staged = root + ".migrating-" + Guid.NewGuid().ToString("N");
        Copy(legacy, staged, files);
        Validate(staged);
        // Only publish into absent or genuinely empty directories.
        if (Exists(root))
        {
            foreach (var folder in new[] { "uploads", "data" })
            {
                var path = Path.Combine(root, folder);
                if (Exists(path)) Directory.Delete(path, recursive: false);
            }
            Directory.Delete(root, recursive: false);
        }
        Directory.Move(staged, root);
    }

    // Before NSIS removes any files, publish a verified legacy copy outside its tree.
    internal string Prepare(IEnumerable<string> legacy, bool upgrading)
    {
        Require(!Exists(Recovery), "Voltooi het onderbroken herstel eerst.");
        var sources = legacy.Prepend(Root).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        foreach (var source in sources.Skip(1))
        {
            Separate(source, Root);
            Separate(source, Vault);
        }
        var previous = Exists(Pending) ? File.ReadAllText(Pending) : null;
        var copies = new List<string>();
        var originals = new Dictionary<string, SortedDictionary<string, string>>();
        if (previous != null && previous != "fresh") copies.Add(previous);
        foreach (var source in sources)
        {
            var files = Scan(source);
            originals.Add(source, files);
            if (files.Count > 0) copies.Add(Snapshot(source, files));
        }
        if (copies.Count == 0)
        {
            Require(!upgrading || previous == "fresh", "Bestaande installatie zonder vindbare gegevens");
            if (previous == null) Mark(Pending, "fresh");
            return "fresh";
        }

        var expected = Verify(copies[0]).Files;
        foreach (var id in copies.Skip(1))
            Require(expected.SequenceEqual(Verify(id).Files), "Conflicterende gegevens. Beide kopieën zijn bewaard.");
        Require(previous != "fresh", "Nieuwe gegevens tijdens onderbroken installatie");
        if (Scan(Root).Count == 0) Publish(copies[0], false);
        Require(expected.SequenceEqual(Scan(Root)), "Lokale opslag gewijzigd");
        foreach (var source in sources.Skip(1))
        {
            var current = Scan(source);
            Require(current.SequenceEqual(originals[source]), "Bron gewijzigd tijdens back-up");
        }
        if (previous == null) Mark(Pending, copies[0]);
        return copies[0];
    }

    internal void Complete()
    {
        Require(Exists(Pending), "Geen lopende upgrade");
        var id = File.ReadAllText(Pending);
        if (id != "fresh") Require(Verify(id).Files.SequenceEqual(Scan(Root)), "Controle na installatie mislukt");
        else Require(Scan(Root).Count == 0, "Onverwachte gegevens bij installatie");
        File.Move(Pending, Path.Combine(Vault, Guid.NewGuid().ToString("N") + ".completed"));
    }

    internal void Restore(string id)
    {
        Verify(id);
        if (Exists(Recovery))
            Require(File.ReadAllText(Recovery) == id, "Hervat met hetzelfde back-upnummer.");
        Publish(id, true);
        if (Exists(Pending)) File.Move(Pending, Path.Combine(Vault, Guid.NewGuid().ToString("N") + ".recovered"));
        File.Delete(Recovery);
    }

    private void Publish(string id, bool restore)
    {
        var expected = Verify(id).Files;
        var current = Scan(Root);
        if (current.Count > 0)
        {
            Require(restore, "Doelmap niet leeg");
            Snapshot(Root, current);
        }
        var staged = Path.Combine(Vault, Guid.NewGuid().ToString("N") + ".restore");
        Copy(Folder(id), staged, expected);
        Validate(staged);
        Require(current.SequenceEqual(Scan(Root)), "Doel gewijzigd tijdens herstel");
        var old = staged + ".previous";
        if (Exists(Root))
        {
            Require(Directory.EnumerateFileSystemEntries(Root).All(p =>
                Path.GetFileName(p) is "data" or "uploads"), "Onbekende bestanden in doelmap");
        }
        // A failed preflight must not leave the live application blocked.
        if (restore && !Exists(Recovery)) Mark(Recovery, id);
        if (Exists(Root)) Directory.Move(Root, old);
        try
        {
            Directory.Move(staged, Root);
            Require(expected.SequenceEqual(Scan(Root)), "Herstelcontrole mislukt");
        }
        catch
        {
            if (!Exists(Root) && Exists(old)) Directory.Move(old, Root);
            throw;
        }
    }
}
