using FinMy.Api.Composition;
using FinMy.Application.Settlements;

namespace FinMy.Api.Endpoints.Settlements;

public sealed record PublicStatementItemResponse(string Kind, string Description, DateOnly Date, long Cents);

public sealed record PublicStatementMonthResponse(string Month, long SpentCents, long PaidCents, IReadOnlyList<PublicStatementItemResponse> Items);

public sealed record PublicPixResponse(string Key, string? Name, string? City);

public sealed record PublicStatementResponse(
    string TagName, DateOnly Today, long OwedCents, PublicPixResponse? Pix, DateTimeOffset ExpiresAt, IReadOnlyList<PublicStatementMonthResponse> Months)
{
    public static PublicStatementResponse From(PublicStatement s) => new(
        s.TagName,
        s.Today,
        s.OwedCents,
        s.Pix is { Key: { } key } pix ? new PublicPixResponse(key, pix.Name, pix.City) : null,
        s.ExpiresAt,
        s.Months.Select(m => new PublicStatementMonthResponse(
            m.Month.ToString(), m.SpentCents, m.PaidCents,
            m.Items.Select(i => new PublicStatementItemResponse(i.Kind, i.Description, i.Date, i.Cents)).ToList())).ToList());
}

/// <summary>
/// Extrato aberto pelo link, sem conta: <c>GET /api/v1/public/statements/{token}</c>. Só leitura, com limite de chamadas,
/// sem cache e fora dos buscadores.
/// </summary>
public sealed class PublicStatementEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        app.MapGet("/api/v1/public/statements/{token}", async (string token, GetPublicStatementHandler handler, HttpContext http, CancellationToken cancellationToken) =>
            {
                http.Response.Headers.CacheControl = "no-store";
                http.Response.Headers["X-Robots-Tag"] = "noindex, nofollow";
                http.Response.Headers["Referrer-Policy"] = "no-referrer";
                return Results.Ok(PublicStatementResponse.From(await handler.HandleAsync(token, cancellationToken)));
            })
            .WithTags("public")
            .AllowAnonymous()
            .RequireRateLimiting(RateLimitPolicies.Auth);
    }
}
