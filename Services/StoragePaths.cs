namespace SignageApp.Services;

public sealed class StoragePaths
{
    public string RootPath { get; }
    public string SlidesPath => Path.Combine(RootPath, "data", "slides.json");
    public string UploadsPath => Path.Combine(RootPath, "uploads");

    private StoragePaths(string rootPath)
    {
        RootPath = rootPath;
    }

    public static StoragePaths Create(string webRootPath, bool useProjectData, string localApplicationData,
        string? dataRoot = null)
    {
        if (!Path.IsPathFullyQualified(webRootPath) || (useProjectData && !Directory.Exists(webRootPath)))
        {
            throw new InvalidOperationException("De webroot voor opslag of migratie moet een bestaande map met een absoluut pad zijn.");
        }

        string rootPath = webRootPath;
        if (!useProjectData)
        {
            if (dataRoot == null && !Path.IsPathFullyQualified(localApplicationData))
            {
                throw new InvalidOperationException("De lokale gebruikersgegevensmap is niet beschikbaar.");
            }

            rootPath = dataRoot ?? Path.Combine(localApplicationData, "Signage Beheer");
            if (!Path.IsPathFullyQualified(rootPath))
            {
                throw new InvalidOperationException("De gebruikersgegevensmap moet een absoluut pad zijn.");
            }
            UpgradeStore.Initialize(webRootPath, rootPath);
        }

        Directory.CreateDirectory(Path.Combine(rootPath, "data"));
        Directory.CreateDirectory(Path.Combine(rootPath, "uploads"));
        return new StoragePaths(rootPath);
    }
}
