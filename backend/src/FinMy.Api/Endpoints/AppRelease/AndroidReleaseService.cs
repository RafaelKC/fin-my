using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using FinMy.Application.OAuth;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace FinMy.Api.Endpoints.AppRelease;

/// <summary>
/// Versão mais recente do APK do celular, como o deploy publica em <c>version.json</c> na Release <c>app-latest</c>.
/// <c>Sha256</c> é o hash do arquivo em <c>ApkUrl</c> (o app confere antes de instalar).
/// </summary>
public sealed record AndroidReleaseManifest(
    int VersionCode,
    string VersionName,
    string? Sha,
    string ApkUrl,
    string Sha256,
    string? PublishedAt)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { NumberHandling = JsonNumberHandling.AllowReadingFromString };

    /// <summary>Lê e confere o <c>version.json</c>; <c>null</c> se faltar campo, a URL não for https ou o hash não for SHA-256.</summary>
    public static AndroidReleaseManifest? Parse(string json)
    {
        AndroidReleaseManifest? m;
        try
        {
            m = JsonSerializer.Deserialize<AndroidReleaseManifest>(json, Json);
        }
        catch (JsonException)
        {
            return null;
        }

        if (m is null || m.VersionCode <= 0 || string.IsNullOrWhiteSpace(m.VersionName) || string.IsNullOrWhiteSpace(m.Sha256))
        {
            return null;
        }

        var sha256 = m.Sha256.Trim().ToLowerInvariant();
        if (!Uri.TryCreate(m.ApkUrl, UriKind.Absolute, out var apk) || apk.Scheme != Uri.UriSchemeHttps || !Sha256Pattern().IsMatch(sha256))
        {
            return null;
        }

        return m with { VersionName = m.VersionName.Trim(), Sha256 = sha256 };
    }

    private static Regex Sha256Pattern() => new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
}

/// <summary>
/// Busca o <c>version.json</c> da Release (link de download, sem a API do GitHub) e guarda por alguns minutos, para o app
/// perguntar ao próprio domínio sem bater no GitHub a cada abertura. Se o GitHub falhar, devolve a última versão boa.
/// </summary>
public sealed partial class AndroidReleaseService(
    IHttpClientFactory httpClients,
    IMemoryCache cache,
    IOptions<AndroidOptions> options,
    ILogger<AndroidReleaseService> logger) : IDisposable
{
    public const string HttpClientName = "android-release";

    public static readonly TimeSpan FreshFor = TimeSpan.FromMinutes(5);

    /// <summary>Depois de uma falha, espera este tempo antes de tentar o GitHub de novo.</summary>
    public static readonly TimeSpan RetryAfterFailure = TimeSpan.FromMinutes(1);

    private const string FreshKey = "android-release:fresh";
    private const string LastGoodKey = "android-release:last-good";
    private const string FailedKey = "android-release:failed";

    private readonly SemaphoreSlim _gate = new(1, 1);

    public async Task<AndroidReleaseManifest?> GetLatestAsync(CancellationToken cancellationToken)
    {
        if (cache.TryGetValue(FreshKey, out AndroidReleaseManifest? fresh))
        {
            return fresh;
        }

        await _gate.WaitAsync(cancellationToken);
        try
        {
            if (cache.TryGetValue(FreshKey, out fresh))
            {
                return fresh;
            }

            if (!cache.TryGetValue(FailedKey, out _))
            {
                var fetched = await FetchAsync(cancellationToken);
                if (fetched is not null)
                {
                    cache.Set(FreshKey, fetched, FreshFor);
                    cache.Set(LastGoodKey, fetched);
                    return fetched;
                }

                cache.Set(FailedKey, true, RetryAfterFailure);
            }

            return cache.TryGetValue(LastGoodKey, out AndroidReleaseManifest? lastGood) ? lastGood : null;
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task<AndroidReleaseManifest?> FetchAsync(CancellationToken cancellationToken)
    {
        var url = options.Value.EffectiveReleaseManifestUrl;
        try
        {
            using var response = await httpClients.CreateClient(HttpClientName).GetAsync(new Uri(url), cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                LogFetchFailed(logger, url, ((int)response.StatusCode).ToString(System.Globalization.CultureInfo.InvariantCulture));
                return null;
            }

            var manifest = AndroidReleaseManifest.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
            if (manifest is null)
            {
                LogFetchFailed(logger, url, "manifesto inválido");
            }

            return manifest;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or UriFormatException)
        {
            if (cancellationToken.IsCancellationRequested)
            {
                throw;
            }

            LogFetchFailed(logger, url, ex.GetType().Name);
            return null;
        }
    }

    public void Dispose() => _gate.Dispose();

    [LoggerMessage(Level = LogLevel.Warning, Message = "Não foi possível ler a versão do app Android em {Url}: {Reason}")]
    private static partial void LogFetchFailed(ILogger logger, string url, string reason);
}
