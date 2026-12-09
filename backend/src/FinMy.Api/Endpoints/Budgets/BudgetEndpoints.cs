using FinMy.Application.Budgets;

namespace FinMy.Api.Endpoints.Budgets;

/// <summary>Corpo de <c>PUT /budgets/categories/{id}</c>: <c>amount</c> como no lançamento (<c>"800,00"</c>); vazio tira o orçamento.</summary>
public sealed record BudgetRequest(string? Amount);

public sealed record BudgetLineResponse(
    Guid CategoryId, string Name, string Icon, string Color, long BudgetCents, long SpentCents, long SettledCents, int Percent, string Level);

public sealed record BudgetsResponse(string Month, IReadOnlyList<BudgetLineResponse> Lines);

/// <summary>Orçamento mensal por categoria de Saída e o quanto já foi usado no mês.</summary>
public sealed class BudgetEndpoints : IEndpointModule
{
    public void MapEndpoints(IEndpointRouteBuilder app)
    {
        ArgumentNullException.ThrowIfNull(app);
        var group = app.MapGroup("/api/v1/budgets").WithTags("budgets").RequireAuthorization();

        group.MapGet("/{month}", async (string month, GetBudgetsHandler handler, HttpContext http, CancellationToken cancellationToken) =>
        {
            var result = await handler.HandleAsync(month, cancellationToken);
            http.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new BudgetsResponse(
                result.Month.ToString(),
                result.Lines.Select(l => new BudgetLineResponse(
                    l.CategoryId, l.Name, l.Icon, l.Color, l.BudgetCents, l.SpentCents, l.SettledCents, l.Percent, l.Level)).ToList()));
        });

        group.MapPut("/categories/{id:guid}", async (Guid id, BudgetRequest body, SetCategoryBudgetHandler handler, CancellationToken cancellationToken) =>
        {
            await handler.HandleAsync(id, body.Amount, cancellationToken);
            return Results.NoContent();
        });
    }
}
