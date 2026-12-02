using FinMy.Api.Errors;

namespace FinMy.Api.Endpoints.AppRelease;

/// <summary>
/// <c>GET /api/v1/app/android/latest</c>: a versão mais recente do APK do celular (Perfil › App Android, botão Atualizar).
/// Pública (o APK também é), com cache curto; 503 se o manifesto nunca pôde ser lido. Fora do OpenAPI: não é dado do
/// Espaço (como o <c>assetlinks.json</c>).
/// </summary>
public sealed class AndroidReleaseEndpoints : IEndpointModule
{
    public const string Path = "/api/v1/app/android/latest";

    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        app.MapGet(Path, async (AndroidReleaseService releases, HttpContext http, CancellationToken cancellationToken) =>
        {
            var latest = await releases.GetLatestAsync(cancellationToken);
            if (latest is null)
            {
                return Results.Problem(ProblemFactory.ForStatus(StatusCodes.Status503ServiceUnavailable));
            }

            http.Response.Headers.CacheControl = "public, max-age=300";
            return Results.Ok(latest);
        }).ExcludeFromDescription();
    }
}
