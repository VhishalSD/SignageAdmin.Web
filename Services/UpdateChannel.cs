using System.Text.Json;

namespace SignageApp.Services;

// Only the packaged Electron main process knows the ephemeral session secret.
public sealed class UpdateChannel
{
    private readonly string? secret = Environment.GetEnvironmentVariable("SIGNAGE_UPDATE_SESSION");
    private readonly object gate = new();
    private JsonElement? snapshot;
    private long heartbeat, reservation, nextCheck;
    private bool requested;
    private int writes;

    public bool Authorized(HttpRequest request) =>
        secret is { Length: 64 } && request.Headers["X-Signage-Session"].ToString() == secret;

    public bool EnterWrite()
    {
        lock (gate)
        {
            if (reservation > Environment.TickCount64) return false;
            writes++;
            return true;
        }
    }

    public void LeaveWrite() { lock (gate) writes--; }

    public IResult Exchange(JsonElement status, bool install, AdminSessions sessions)
    {
        lock (gate)
        {
            var now = Environment.TickCount64;
            heartbeat = now + 30000;
            snapshot = status.Clone();
            var idle = writes == 0 && !sessions.IsActive && now >= reservation;
            var allowed = idle && DateTime.Now.Hour is >= 2 and < 5;
            if (install && allowed) reservation = now + 60000;
            var busy = status.TryGetProperty("busy", out var value) && value.GetBoolean();
            var check = requested && !install && !busy;
            if (check) requested = false;
            return Results.Json(new { check, allowed, idle });
        }
    }

    public object Read()
    {
        lock (gate)
            return new { installed = typeof(UpdateChannel).Assembly.GetName().Version!.ToString(3),
                state = Environment.TickCount64 < heartbeat ? snapshot : null };
    }

    public bool RequestCheck()
    {
        lock (gate)
        {
            var now = Environment.TickCount64;
            if (now >= heartbeat || now < nextCheck || snapshot is not { } state ||
                !state.TryGetProperty("enabled", out var enabled) || !enabled.GetBoolean()) return false;
            requested = true;
            nextCheck = now + 60000;
            return true;
        }
    }
}
