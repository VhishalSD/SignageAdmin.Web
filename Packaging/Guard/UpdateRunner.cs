using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using SignageApp.Services;

// Executed from a unique directory outside the installation. NSIS still calls
// prepare/complete itself, so we must not hold guard.lock during installation.
internal static class UpdateRunner
{
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetStdHandle(int handle, IntPtr value);

    // The hand-off pipes belong to the old Electron process. Never give the
    // installer or the restarted GUI a console connected to a dead reader.
    private static void DisconnectConsole()
    {
        foreach (var handle in new[] { -10, -11, -12 })
            if (!SetStdHandle(handle, IntPtr.Zero))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }

    internal static bool IsApproved(long issued, long expires, long now) =>
        issued >= 0 && issued <= now && now < expires && expires - issued <= 90L * 86400000;

    internal static int Run(UpgradeStore store, string pid, string installer, string digest, long issued, long expires)
    {
        using var parent = Process.GetProcessById(int.Parse(pid));
        var app = parent.MainModule!.FileName;
        if (!Path.GetFileName(app).Equals("Signage Beheer.exe", StringComparison.OrdinalIgnoreCase)
            || !Path.IsPathFullyQualified(installer) || !installer.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Onverwachte updatepaden");
        UpgradeStore.CheckPath(Path.GetDirectoryName(installer)!);
        UpgradeStore.Separate(Path.GetDirectoryName(app)!, Path.GetDirectoryName(installer)!);
        if (File.GetAttributes(installer).HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("Koppeling naar installer");
        // Deny replacement, deletion and writes from verification through execution.
        using var locked = new FileStream(installer, FileMode.Open, FileAccess.Read, FileShare.Read);
        if (!CryptographicOperations.FixedTimeEquals(SHA512.HashData(locked), Convert.FromBase64String(digest)))
            throw new InvalidDataException("Installer gewijzigd");
        Console.WriteLine("READY");
        Console.Out.Flush();
        if (Console.ReadLine() != "INSTALL") return 0;
        DisconnectConsole();
        if (!parent.WaitForExit(60000)) throw new IOException("Afsluiten mislukt");
        var result = 23;
        var expired = false;
        try
        {
            // The Electron host terminates the backend on quit. Wait for its lease.
            for (var i = 0; i < 100 && Process.GetProcessesByName("SignageAdmin.Web").Length > 0; i++)
                Thread.Sleep(200);
            if (Process.GetProcessesByName("SignageAdmin.Web").Length != 0 ||
                DateTime.Now.Hour is < 2 or >= 5) throw new IOException("Installatie uitgesteld");
            // Approval can expire while Electron or its backend is shutting down.
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            expired = expires <= now;
            if (!IsApproved(issued, expires, now))
                throw new InvalidDataException("Installatiegoedkeuring verlopen of ongeldig");
            using var setup = Process.Start(new ProcessStartInfo(installer)
            {
                UseShellExecute = false, ArgumentList = { "--updated", "/S" },
                WorkingDirectory = Path.GetDirectoryName(installer)!
            }) ?? throw new IOException("NSIS niet gestart");
            setup.WaitForExit();
            result = setup.ExitCode;
        }
        finally
        {
            // Never reopen storage with a pending migration or incomplete restore.
            using (store.Lock(backend: true)) { }
            var restart = new ProcessStartInfo(app) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(app)! };
            restart.Environment.Remove("SIGNAGE_UPDATE_SESSION");
            restart.Environment["SIGNAGE_RESUME_PLAYER"] = "1";
            restart.Environment["SIGNAGE_SETUP_RESULT"] = expired ? "approval-expired" : result.ToString();
            Process.Start(restart);
        }
        return result;
    }
}
