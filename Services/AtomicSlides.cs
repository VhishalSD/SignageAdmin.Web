using System.Security.Cryptography;

namespace SignageApp.Services;

internal static class AtomicSlides
{
    internal static void Write(string file, byte[] bytes, byte[]? expected)
    {
        var folder = Path.GetDirectoryName(file)!;
        var temp = Path.Combine(folder, $".{Guid.NewGuid():N}.tmp");
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
            {
                stream.Write(bytes);
                stream.Flush(true);
            }
            if (!bytes.AsSpan().SequenceEqual(File.ReadAllBytes(temp)))
                throw new IOException("Schrijfcontrole mislukt.");
            if (expected is null)
            {
                File.Move(temp, file);
                return;
            }

            // Hold the original against concurrent writes through the atomic replacement.
            using var original = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            if (!SHA256.HashData(original).SequenceEqual(expected))
                throw new IOException("Slides zijn extern gewijzigd. Herlaad de applicatie.");
            var backup = file + ".previous";
            var copy = temp + ".previous";
            try
            {
                original.Position = 0;
                using (var stream = new FileStream(copy, FileMode.CreateNew, FileAccess.Write))
                {
                    original.CopyTo(stream);
                    stream.Flush(true);
                }
                if (!SHA256.HashData(File.ReadAllBytes(copy)).SequenceEqual(expected))
                    throw new IOException("Controle van vorige versie mislukt.");
                File.Move(copy, backup, overwrite: true);
                File.Replace(temp, file, null);
            }
            finally { File.Delete(copy); }
        }
        finally { File.Delete(temp); }
    }
}
