using ElectronNET;
using ElectronNET.API;
using System.Net.Sockets;
using Microsoft.AspNetCore.HttpOverrides;
using SignageApp.Services;
using Microsoft.Extensions.FileProviders;

var webRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot");
var developmentRootFile = Path.Combine(AppContext.BaseDirectory, "SignageAdmin.Web.development-root");
var useProjectData = File.Exists(developmentRootFile);

if (useProjectData)
{
    var projectDirectory = File.ReadAllText(developmentRootFile).Trim();

    if (!Path.IsPathFullyQualified(projectDirectory) || !Directory.Exists(projectDirectory))
    {
        throw new InvalidOperationException(
            $"De development-projectmap in '{developmentRootFile}' bestaat niet of is geen absoluut pad. Bouw het project opnieuw.");
    }

    webRootPath = Path.Combine(projectDirectory, "wwwroot");
}

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = AppContext.BaseDirectory,
    WebRootPath = webRootPath
});

// Direct DLL launches also need the fingerprinted admin scripts from the build manifest.
if (useProjectData && !builder.Environment.IsDevelopment())
{
    builder.WebHost.UseStaticWebAssets();
}

builder.Services.AddRazorPages();
// This app is accessed directly, not through a trusted reverse proxy.
// Also neutralize automatic forwarding enabled through environment configuration.
builder.Services.PostConfigure<ForwardedHeadersOptions>(options =>
    options.ForwardedHeaders = ForwardedHeaders.None);
var legacyWebRoot = useProjectData ? webRootPath : builder.Configuration["Storage:LegacyWebRoot"] ?? webRootPath;
var localData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
using var storageLease = !useProjectData && OperatingSystem.IsWindows()
    ? new UpgradeStore(localData).Lock(backend: true) : null;
var storagePaths = StoragePaths.Create(legacyWebRoot, useProjectData, localData,
    builder.Configuration["Storage:DataRoot"]);
builder.Services.AddSingleton(storagePaths);
builder.Services.AddSingleton<SlideService>();
builder.Services.AddElectron();
builder.Services.AddSingleton<AdminSessions>();
builder.Services.AddSingleton<UpdateChannel>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<AdminSessions>());

// Keep the public LAN player and the desktop window on the same fixed port.
const int backendPort = 8001;
var backendUrl = $"http://localhost:{backendPort}";
if (!builder.Configuration.GetValue<bool>("WebOnly"))
{
    builder.UseElectron(args, async () =>
    {
        try
        {
            await DesktopHost.StartAsync(backendUrl);
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine(exception);
            await DesktopHost.ShowStartupErrorAsync("Het beheervenster kon niet starten: " + exception.Message);
        }
    });
}
builder.WebHost.UseUrls(Socket.OSSupportsIPv6
    ? new[] { $"http://0.0.0.0:{backendPort}", $"http://[::1]:{backendPort}" }
    : new[] { $"http://0.0.0.0:{backendPort}" });

var app = builder.Build();
// Initialize or validate storage before the player can request its JSON directly.
_ = app.Services.GetRequiredService<SlideService>();

// Guard all routes, including static files, before any request can be handled.
app.UseMiddleware<LocalAdminAccess>();

// Drain admin writes and prevent a new session between reservation and shutdown.
var updates = app.Services.GetRequiredService<UpdateChannel>();
app.Use(async (context, next) =>
{
    if (HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method)
        || context.Request.Path == "/internal/update-host")
    {
        await next(context);
        return;
    }
    if (!updates.EnterWrite())
    {
        context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
        return;
    }
    try { await next(context); }
    finally { updates.LeaveWrite(); }
});
app.MapPost("/internal/update-host", async (HttpRequest request, AdminSessions sessions) =>
{
    if (!updates.Authorized(request)) return Results.NotFound();
    var state = await request.ReadFromJsonAsync<System.Text.Json.JsonElement>();
    return updates.Exchange(state, request.Query["install"] == "1", sessions);
});

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error");
    app.UseHsts();
}

var storageFileProvider = new PhysicalFileProvider(storagePaths.RootPath);
app.Lifetime.ApplicationStopped.Register(storageFileProvider.Dispose);
app.MapWhen(context => context.Request.Path.StartsWithSegments("/data")
    || context.Request.Path.StartsWithSegments("/uploads"), storageApp =>
{
    storageApp.UseStaticFiles(new StaticFileOptions { FileProvider = storageFileProvider });
    storageApp.Run(context =>
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return Task.CompletedTask;
    });
});

app.UseStaticFiles();
app.MapStaticAssets();

app.UseRouting();
app.MapRazorPages()
    .WithStaticAssets();

// Both preview routes are restricted to loopback by LocalAdminAccess.
app.MapGet("/Beheervoorbeeld/speler", (HttpResponse response) =>
{
    response.Headers.CacheControl = "no-store";
    response.Headers.ContentSecurityPolicy = "frame-ancestors 'self'";
    return Results.File(Path.Combine(webRootPath, "preview", "index.html"), "text/html; charset=utf-8");
});

app.MapGet("/api/admin/status", (AdminSessions sessions, HttpResponse response) =>
{
    response.Headers.CacheControl = "no-store";
    return Results.Json(new { isActive = sessions.IsActive });
});

app.MapPost("/api/admin/ping", (Guid sessionId, AdminSessions sessions) =>
{
    if (sessionId == Guid.Empty) return Results.BadRequest("Een geldige sessionId is verplicht.");
    sessions.Ping(sessionId);
    return Results.Ok();
});

app.MapPost("/api/admin/clear", (Guid sessionId, AdminSessions sessions) =>
{
    if (sessionId == Guid.Empty) return Results.BadRequest("Een geldige sessionId is verplicht.");
    sessions.Clear(sessionId);
    return Results.Ok();
});

try
{
    await app.StartAsync();
}
catch (IOException exception)
{
    var message = $"Signage Beheer kan {backendUrl} niet starten. Poort {backendPort} is mogelijk al in gebruik. "
        + "Sluit de andere backend of het andere programma en probeer opnieuw. Er wordt geen andere poort gekozen.";
    app.Logger.LogCritical(exception, "{Message}", message);
    Environment.ExitCode = 1;
    if (HybridSupport.IsElectronActive)
    {
        await DesktopHost.ShowStartupErrorAsync(message);
        await app.WaitForShutdownAsync();
    }
    return;
}

await app.WaitForShutdownAsync();
