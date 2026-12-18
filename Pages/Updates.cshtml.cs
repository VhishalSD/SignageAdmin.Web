using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using SignageApp.Services;

namespace SignageAdmin.Web.Pages;

[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class UpdatesModel(UpdateChannel channel) : PageModel
{
    public void OnGet() => Response.Headers.ContentSecurityPolicy = "frame-ancestors 'self'";
    public JsonResult OnGetStatus() => new(channel.Read());
    public JsonResult OnPostCheck() => new(new { accepted = channel.RequestCheck() });
}
