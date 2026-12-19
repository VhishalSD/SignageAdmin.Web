using SignageApp.Services;
using System.Diagnostics;
using System.Text.Json;

var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
var store = new UpgradeStore(local);
try
{
    if (!Path.IsPathFullyQualified(local)) throw new IOException("Geen lokale gebruikersmap");
    if (args is ["supervise", var pid, var installer, var digest, var issued, var expires])
        return UpdateRunner.Run(store, pid, installer, digest, long.Parse(issued), long.Parse(expires));
    using var lease = store.Lock();
    if (Process.GetProcessesByName("SignageAdmin.Web").Length > 0)
        throw new IOException("Sluit Signage Beheer volledig af.");

    switch (args)
    {
        case ["prepare", var target, var registered, var user, var mode]:
            // NSIS appends a sentinel so a trailing backslash cannot escape the closing quote.
            string Decode(string arg) => arg.EndsWith('|') ? arg[..^1] : throw new IOException("Ongeldig pad");
            var installs = new[] { Decode(target), Decode(registered), Decode(user) };
            if (mode == "all" || installs[0] == "" ||
                Environment.GetEnvironmentVariable("Storage__DataRoot") != null ||
                Environment.GetEnvironmentVariable("Storage__LegacyWebRoot") != null)
                throw new IOException("Controleer afwijkende opslag of installatie voor alle gebruikers handmatig.");
            var legacy = new List<string>();
            foreach (var install in installs.Where(p => p.Length != 0))
            {
                UpgradeStore.CheckPath(install);
                UpgradeStore.Separate(install, store.Vault);
                UpgradeStore.Separate(install, store.Root);
                var bin = Path.Combine(install, "resources", "bin");
                UpgradeStore.CheckPath(bin);
                if (Directory.Exists(bin))
                {
                    foreach (var config in Directory.EnumerateFiles(bin, "appsettings*.json"))
                    {
                        using var json = JsonDocument.Parse(File.ReadAllText(config), new JsonDocumentOptions
                            { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
                        if (json.RootElement.EnumerateObject().Any(e =>
                            e.Name.Split(':')[0].Equals("Storage", StringComparison.OrdinalIgnoreCase)))
                            throw new IOException("Aangepaste opslag vereist handmatige controle.");
                    }
                }
                legacy.Add(Path.Combine(bin, "wwwroot"));
                legacy.Add(Path.Combine(install, "wwwroot"));
            }
            Console.WriteLine(store.Prepare(legacy, installs.Skip(1).Any(p => p != "") ||
                File.Exists(Path.Combine(installs[0], "Signage Beheer.exe"))));
            break;
        case ["complete"]:
            store.Complete();
            break;
        case ["restore", var id, "--confirm"]:
            store.Restore(id);
            Console.WriteLine("Herstel gecontroleerd.");
            break;
        default:
            throw new ArgumentException("Gebruik SignageGuard.exe restore <back-upnummer> --confirm");
    }
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine(error.Message);
    try
    {
        UpgradeStore.CheckPath(store.Vault);
        File.WriteAllText(Path.Combine(store.Vault, $"{Guid.NewGuid():N}.error.txt"), error.Message);
    }
    catch { /* The vault may itself be inaccessible. Return failure regardless. */ }
    return 23;
}
