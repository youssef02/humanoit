using Microsoft.Web.WebView2.Core;
using System.Reflection;
using System.Text.Json;

namespace Humanoit;

internal sealed class EditorResources(string dataRoot)
{
    // Companion pairs with this exact origin. Requests go directly to the
    // assembly, including worker scripts. There is no HTTP listener.
    internal const string Origin = "http://127.0.0.1:5848";
    private static readonly Assembly Bundle = typeof(EditorResources).Assembly;
    private static readonly Dictionary<string, string> Assets = Bundle.GetManifestResourceNames()
        .Where(name => name.StartsWith("editor/"))
        .ToDictionary(name => name["editor".Length..].Replace('\\', '/'));
    private record Pin(int bytes, string sha256);
    private static readonly Dictionary<string, Pin> Library =
        JsonSerializer.Deserialize<Dictionary<string, Pin>>(Bundle.GetManifestResourceStream("library.json")!)!;
    private readonly CharacterStore character = new(Path.Combine(dataRoot, "Character"));
    private CancellationTokenSource? download;
    private readonly CancellationTokenSource lifetime = new();

    public void Attach(CoreWebView2 core, bool main)
    {
        core.AddWebResourceRequestedFilter(Origin + "/*", CoreWebView2WebResourceContext.All,
            CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested += Request;
        if (main) core.WebMessageReceived += Message;
    }

    public void Stop() => lifetime.Cancel();

    private async void Message(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (sender is not CoreWebView2 core || !args.Source.StartsWith(Origin + "/", StringComparison.Ordinal)) return;
        if (args.WebMessageAsJson == "\"cancel-character\"") { download?.Cancel(); return; }
        if (args.WebMessageAsJson != "\"install-character\"" || download is not null) return;
        using var job = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        download = job;
        void Send(object message)
        {
            if (!job.IsCancellationRequested) core.PostWebMessageAsJson(JsonSerializer.Serialize(message));
        }
        try
        {
            await character.Load((message, fraction) => Send(new { type = "character", message, fraction }), job.Token);
            Send(new { type = "character", ready = true });
        }
        catch (Exception ex)
        {
            var error = ex switch {
                HttpRequestException or OperationCanceledException => "Could not download the files from humanoit.dev. Check your connection and try again.",
                InvalidDataException => ex.Message,
                IOException or UnauthorizedAccessException => "Could not save the files. Check the available disk space and try again.",
                _ => "Could not read this character release. Please try again later."
            };
            Send(new { type = "character", error });
        }
        finally { download = null; }
    }

    private static string ContentType(string path) => Path.GetExtension(path) switch {
        ".html" => "text/html; charset=utf-8", ".css" => "text/css",
        ".js" => "text/javascript", ".json" => "application/json",
        ".wasm" => "application/wasm", ".woff" => "font/woff", ".woff2" => "font/woff2",
        ".webp" => "image/webp", ".png" => "image/png", ".jpg" => "image/jpeg",
        ".svg" => "image/svg+xml", ".txt" => "text/plain; charset=utf-8",
        _ when path.EndsWith("/LICENSE") => "text/plain; charset=utf-8",
        _ => "application/octet-stream"
    };

    private async void Request(object? sender, CoreWebView2WebResourceRequestedEventArgs args)
    {
        var env = ((CoreWebView2)sender!).Environment;
        using var deferred = args.GetDeferral();
        var request = args.Request;
        var path = new Uri(request.Uri).AbsolutePath;
        path = path switch {
            "/" => "/index.html", "/editor" => "/editor.html", "/humanoit-favicon.png" => "/humanoit.png", _ => path
        };
        Stream? body = null;
        int status = 404;
        try
        {
            if (request.Method is "GET" or "HEAD")
            {
                if (Assets.TryGetValue(path, out var resource))
                    body = Bundle.GetManifestResourceStream(resource);
                else if (path.StartsWith("/character/"))
                {
                    var bytes = await character.Read(path, lifetime.Token);
                    if (bytes != null) body = new MemoryStream(bytes, false);
                }
                else if (Library.TryGetValue(path, out var pin))
                {
                    var data = await character.Library(path, pin.sha256, pin.bytes, lifetime.Token);
                    body = new MemoryStream(data, false);
                }
                if (body != null) status = 200;
            }
        }
        catch (Exception) { status = path.StartsWith("/character/") ? 409 : 502; }
        if (lifetime.IsCancellationRequested) return;
        const string policy = "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; " +
            "connect-src 'self' data: blob: http://127.0.0.1:5868 ws://127.0.0.1:5867 ws://127.0.0.1:15867 ws://127.0.0.1:25867";
        var headers = $"Content-Type: {ContentType(path)}\r\nContent-Length: {body?.Length ?? 0}\r\n" +
            "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n" +
            "Cross-Origin-Resource-Policy: same-origin\r\nContent-Security-Policy: " + policy;
        args.Response = env.CreateWebResourceResponse(request.Method == "HEAD" ? null : body,
            status, status == 200 ? "OK" : "Unavailable", headers);
    }
}
