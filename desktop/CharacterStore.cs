using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Humanoit;

// Match deploy/character.mjs. Disk names are always SHA-256 digests, never
// paths from a manifest, a project, or a renderer request.
internal sealed class CharacterStore(string root)
{
    private const string Manifest = "/character/manifest.json";
    private static readonly string[] Required = [
        "model.json", "calibration.bin", "pose.student", "body.student",
        "skinning.student", "face.student", "detail.student", "lining.bin",
        "layout.bin", "studio/epic.ao", "studio/epic.skin", "foot.gz"
    ];
    private static readonly HttpClient Publisher = new(new HttpClientHandler {
        AllowAutoRedirect = false, UseCookies = false
    }) { BaseAddress = new Uri("https://humanoit.dev/"), Timeout = TimeSpan.FromMinutes(3) };

    private record Entry(string Name, string Hash, int Size);
    private readonly string index = Path.Combine(root, "manifest.json");
    private Dictionary<string, byte[]>? routes;
    public bool HasIndex => File.Exists(index);
    private static string Digest(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static Entry[] Parse(byte[] data)
    {
        using var doc = JsonDocument.Parse(data);
        var json = doc.RootElement;
        var files = json.GetProperty("files");
        if (json.GetProperty("version").GetInt32() != 1 ||
            json.GetProperty("revision").GetString() != Digest(JsonSerializer.SerializeToUtf8Bytes(files)) ||
            Required.Any(name => !files.TryGetProperty(name, out _)))
            throw new InvalidDataException("The character release is incomplete.");

        var entries = new Dictionary<string, Entry>();
        foreach (var property in files.EnumerateObject())
        {
            string name = property.Name;
            int size = property.Value.GetProperty("bytes").GetInt32();
            var hash = property.Value.GetProperty("sha256").GetString() ?? "";
            if ((!Required.Contains(name) && !Regex.IsMatch(name, @"\Amakeup-[A-Za-z]+\.gz\z")) ||
                size is < 1 or > 64_000_000 || !Regex.IsMatch(hash, @"\A[a-f0-9]{64}\z") ||
                !entries.TryAdd(name, new Entry(name, hash, size)))
                throw new InvalidDataException("Invalid character file record.");
        }
        if (entries.Values.Sum(e => (long)e.Size) > 256_000_000)
            throw new InvalidDataException("Unexpected character release size.");
        return entries.Values.ToArray();
    }

    private static async Task<byte[]> Fetch(string path, int limit, CancellationToken token)
    {
        using var reply = await Publisher.GetAsync(path, HttpCompletionOption.ResponseHeadersRead, token);
        reply.EnsureSuccessStatusCode();
        if (reply.Content.Headers.ContentLength > limit) throw new InvalidDataException("Unexpected download size.");
        await reply.Content.LoadIntoBufferAsync(limit);
        return await reply.Content.ReadAsByteArrayAsync(token);
    }

    public static async Task<byte[]> VerifiedDownload(string path, int size, string hash, CancellationToken token)
    {
        var data = await Fetch(path, size, token);
        if (data.Length != size || Digest(data) != hash)
            throw new InvalidDataException("File verification failed. Please retry the download.");
        return data;
    }

    private static async Task Save(string path, byte[] bytes, CancellationToken token)
    {
        string temp = path + "." + Guid.NewGuid().ToString("N") + ".part";
        try
        {
            await File.WriteAllBytesAsync(temp, bytes, token);
            File.Move(temp, path, overwrite: true);
        }
        finally { File.Delete(temp); }
    }

    // No network on startup. Only the agreement button supplies a progress
    // callback and permits downloading missing or damaged files.
    public async Task Load(Action<string, double>? progress, CancellationToken token)
    {
        bool install = progress != null;
        byte[] manifest = install ? await Fetch(Manifest, 128_000, token) : await File.ReadAllBytesAsync(index, token);
        var entries = Parse(manifest);
        int completed = 0, total = entries.Sum(e => e.Size);
        var verified = new Dictionary<string, byte[]> { [Manifest] = manifest };
        if (install) Directory.CreateDirectory(root);
        foreach (var entry in entries)
        {
            token.ThrowIfCancellationRequested();
            string path = Path.Combine(root, entry.Hash);
            string url = "/character/" + entry.Hash;
            byte[]? data = null;
            if (File.Exists(path) && new FileInfo(path).Length == entry.Size)
                data = await File.ReadAllBytesAsync(path, token);
            if (data == null || Digest(data) != entry.Hash)
            {
                if (!install) throw new InvalidDataException("Character files need repair.");
                progress!("Downloading " + entry.Name + "…", (double)completed / total);
                data = await VerifiedDownload(url, entry.Size, entry.Hash, token);
                await Save(path, data, token);
            }
            verified[url] = data;
            // Motion workers use synchronous XHR for these three names.
            if (entry.Name is "model.json" or "calibration.bin" or "pose.student")
                verified["/character/" + entry.Name] = data;
            completed += entry.Size;
            progress?.Invoke($"Verified {completed / 1e6:F1} of {total / 1e6:F1} MB", (double)completed / total);
        }
        if (install) await Save(index, manifest, token);
        routes = verified;
    }

    public async Task<byte[]?> Read(string path, CancellationToken token)
    {
        if (routes == null && path == Manifest && HasIndex) await Load(null, token);
        return routes?.GetValueOrDefault(path);
    }

    public async Task<byte[]> Library(string url, string hash, int size, CancellationToken token)
    {
        var path = Path.Combine(root, hash);
        if (File.Exists(path) && new FileInfo(path).Length == size)
        {
            var cached = await File.ReadAllBytesAsync(path, token);
            if (Digest(cached) == hash) return cached;
        }
        var bytes = await VerifiedDownload(url, size, hash, token);
        Directory.CreateDirectory(root);
        await Save(path, bytes, token);
        return bytes;
    }
}
