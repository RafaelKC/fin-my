using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Endpoints.AppRelease;
using FinMy.Api.Tests.Support;
using FinMy.Application.Tests.Infrastructure;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace FinMy.Api.Tests.AppRelease;

/// <summary>Resposta falsa do GitHub (o <c>version.json</c> da Release), contando as chamadas.</summary>
public sealed class FakeReleaseHandler : HttpMessageHandler
{
    public Func<HttpRequestMessage, HttpResponseMessage> Respond { get; set; } = _ => new HttpResponseMessage(HttpStatusCode.NotFound);

    public List<Uri> Requests { get; } = [];

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request.RequestUri!);
        return Task.FromResult(Respond(request));
    }

    public static HttpResponseMessage Json(string body) =>
        new(HttpStatusCode.OK) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };
}

/// <summary><c>GET /api/v1/app/android/latest</c>: repassa o <c>version.json</c> da Release com cache curto, sem login.</summary>
[System.Diagnostics.CodeAnalysis.SuppressMessage("Design", "CA1001", Justification = "O handler falso é entregue ao IHttpClientFactory, que o descarta.")]
public class AndroidReleaseEndpointTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Sha256 = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    private const string Manifest = $$"""
        {"versionCode":44,"versionName":"1.0.44","sha":"abc1234","apkUrl":"https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk","sha256":"{{Sha256}}","publishedAt":"2026-12-01T10:00:00Z"}
        """;

    private readonly FakeReleaseHandler _github = new();

    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?>
    {
        ["Android:ReleaseManifestUrl"] = "https://example.test/version.json",
    };

    private HttpClient ClientWithFakeGitHub() => Factory.WithWebHostBuilder(b => b.ConfigureTestServices(services =>
        services.AddHttpClient(AndroidReleaseService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => _github))).CreateClient();

    [Fact]
    public async Task Devolve_a_versao_publicada_sem_login_e_com_cache_curto()
    {
        _github.Respond = _ => FakeReleaseHandler.Json(Manifest);
        using var client = ClientWithFakeGitHub();

        var response = await client.GetAsync(AndroidReleaseEndpoints.Path);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        response.Headers.CacheControl!.MaxAge.ShouldBe(TimeSpan.FromMinutes(5));
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("versionCode").GetInt32().ShouldBe(44);
        body.GetProperty("versionName").GetString().ShouldBe("1.0.44");
        body.GetProperty("apkUrl").GetString().ShouldBe("https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk");
        body.GetProperty("sha256").GetString().ShouldBe(Sha256);
        _github.Requests.ShouldHaveSingleItem().ShouldBe(new Uri("https://example.test/version.json"));
    }

    [Fact]
    public async Task Guarda_a_resposta_e_nao_pergunta_ao_GitHub_a_cada_chamada()
    {
        _github.Respond = _ => FakeReleaseHandler.Json(Manifest);
        using var client = ClientWithFakeGitHub();

        (await client.GetAsync(AndroidReleaseEndpoints.Path)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await client.GetAsync(AndroidReleaseEndpoints.Path)).StatusCode.ShouldBe(HttpStatusCode.OK);

        _github.Requests.Count.ShouldBe(1);
    }

    [Fact]
    public async Task GitHub_fora_do_ar_e_sem_versao_anterior_responde_503()
    {
        _github.Respond = _ => new HttpResponseMessage(HttpStatusCode.BadGateway);
        using var client = ClientWithFakeGitHub();

        var response = await client.GetAsync(AndroidReleaseEndpoints.Path);

        response.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
        (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString().ShouldNotBeNullOrEmpty();
    }

    [Fact]
    public async Task Manifesto_invalido_responde_503()
    {
        _github.Respond = _ => FakeReleaseHandler.Json("""{"versionCode":44,"versionName":"1.0.44","apkUrl":"http://inseguro/fin-my.apk","sha256":"xyz"}""");
        using var client = ClientWithFakeGitHub();

        (await client.GetAsync(AndroidReleaseEndpoints.Path)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
    }
}

/// <summary>Leitura e conferência do <c>version.json</c> (sem HTTP).</summary>
public class AndroidReleaseManifestTests
{
    private const string Sha256 = "9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08";

    [Fact]
    public void Le_o_manifesto_e_normaliza_o_hash()
    {
        var m = AndroidReleaseManifest.Parse($$"""{"versionCode":"7","versionName":" 1.0.7 ","apkUrl":"https://x.test/a.apk","sha256":"{{Sha256}}"}""");

        m.ShouldNotBeNull();
        m.VersionCode.ShouldBe(7);
        m.VersionName.ShouldBe("1.0.7");
        m.Sha256.ShouldBe(Sha256.ToLowerInvariant());
        m.Sha.ShouldBeNull();
    }

    [Theory]
    [InlineData("não é json")]
    [InlineData("null")]
    [InlineData("""{"versionCode":0,"versionName":"1.0.0","apkUrl":"https://x.test/a.apk","sha256":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}""")]
    [InlineData("""{"versionCode":3,"versionName":"","apkUrl":"https://x.test/a.apk","sha256":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}""")]
    [InlineData("""{"versionCode":3,"versionName":"1.0.3","apkUrl":"http://x.test/a.apk","sha256":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}""")]
    [InlineData("""{"versionCode":3,"versionName":"1.0.3","apkUrl":"https://x.test/a.apk","sha256":"abc"}""")]
    [InlineData("""{"versionCode":3,"versionName":"1.0.3","sha256":"9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"}""")]
    public void Recusa_manifesto_incompleto_ou_inseguro(string json)
    {
        AndroidReleaseManifest.Parse(json).ShouldBeNull();
    }
}
