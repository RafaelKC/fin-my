using FinMy.Application.Analysis;
using FinMy.Application.Categories;

namespace FinMy.Api.Endpoints.Analysis;

public sealed record AnalysisCategoryDto(Guid Id, string Name, string Kind, string Icon, string Color, bool IsDefault, bool Archived);

/// <param name="Source"><c>wallet</c> (Entradas e Saídas da carteira) ou <c>card</c> (compras no cartão, pela fatura).</param>
/// <param name="SettledCents">Parte efetivada; compra no cartão conta sempre como efetivada.</param>
public sealed record AnalysisItemDto(
    string Month, string Kind, Guid CategoryId, string Source, Guid? WalletId, Guid? CreditCardId, long Cents, long SettledCents);

/// <summary>Resposta de <c>GET /analysis/categories</c>.</summary>
public sealed record CategoryAnalysisDto(
    string From, string To, DateOnly Today, IReadOnlyList<AnalysisCategoryDto> Categories, IReadOnlyList<AnalysisItemDto> Items)
{
    public static CategoryAnalysisDto Of(CategoryAnalysisResult r) => new(
        r.From.ToString(),
        r.To.ToString(),
        r.Today,
        r.Categories.Select(c => new AnalysisCategoryDto(c.Id, c.Name, CategoryErrors.ToText(c.Kind), c.Icon, c.Color, c.IsDefault, c.Archived)).ToList(),
        r.Items.Select(i => new AnalysisItemDto(
            i.Month.ToString(),
            CategoryErrors.ToText(i.Kind),
            i.CategoryId,
            i.CreditCardId is null ? "wallet" : "card",
            i.WalletId,
            i.CreditCardId,
            i.Cents,
            i.SettledCents)).ToList());
}

/// <summary>
/// Gastos e recebidos por categoria: <c>GET /api/v1/analysis/categories?from=AAAA-MM&amp;to=AAAA-MM</c> (até 36 meses). Gasto =
/// Saídas das carteiras + compras no cartão pela fatura; pagamento de fatura e transferências não entram.
/// </summary>
public sealed class AnalysisEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);

        app.MapGet(
            "/api/v1/analysis/categories",
            async (string? from, string? to, GetCategoryAnalysisHandler handler, HttpContext http, CancellationToken cancellationToken) =>
            {
                var result = await handler.HandleAsync(from, to, cancellationToken);
                http.Response.Headers.CacheControl = "no-store";
                return Results.Ok(CategoryAnalysisDto.Of(result));
            }).WithTags("panel").RequireAuthorization();
    }
}
