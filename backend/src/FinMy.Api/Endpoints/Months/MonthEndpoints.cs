using FinMy.Application.Months;

namespace FinMy.Api.Endpoints.Months;

/// <summary>Visão do mês (US3): <c>GET /api/v1/months/{month}</c> (contracts/openapi.yaml).</summary>
public sealed class MonthEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        var group = app.MapGroup("/api/v1/months").WithTags("months").RequireAuthorization();

        group.MapGet("/{month}", async (string month, string? walletIds, string? tagIds, string? categoryIds, GetMonthHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(month, walletIds, tagIds, categoryIds, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(MonthViewDto.From(result));
        });

        // "Fechamento do mês": resumo, comparação com o mês anterior, maiores gastos, categorias, pendências e quem deve.
        group.MapGet("/{month}/closing", async (string month, GetMonthClosingHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(month, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(MonthClosingDto.From(result));
        });
    }
}
