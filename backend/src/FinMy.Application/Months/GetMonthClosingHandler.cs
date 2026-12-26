using FinMy.Application.Abstractions;
using FinMy.Application.Categories;
using FinMy.Application.Settlements;
using FinMy.Domain.Categories;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Months;

namespace FinMy.Application.Months;

/// <summary>Uma categoria de Saída no fechamento, com o gasto Previsto do mês.</summary>
public sealed record ClosingCategory(Guid CategoryId, string Name, string Icon, string Color, long Cents);

/// <summary>Quem fechou o mês devendo (acumulado positivo da Tag de acerto).</summary>
public sealed record ClosingDebt(Guid TagId, string TagName, string TagColor, long AccumulatedCents);

/// <summary>
/// "Fechamento do mês": o resumo nas duas leituras, o mês anterior (Realizado) para comparar, os maiores gastos, as categorias
/// que mais gastaram, as pendências e quem ainda deve.
/// </summary>
public sealed record MonthClosingResult(
    YearMonth Month,
    DateOnly Today,
    MonthSummary Summary,
    SummaryColumn PreviousActual,
    IReadOnlyList<TopExpenseRow> TopExpenses,
    IReadOnlyList<ClosingCategory> TopCategories,
    PendingSummary Pending,
    IReadOnlyList<ClosingDebt> Debts);

/// <summary><c>GET /months/{month}/closing</c>: tudo do fechamento numa chamada, com as mesmas contas da visão do mês, do painel e dos acertos.</summary>
public sealed class GetMonthClosingHandler(
    GetMonthHandler months, IAnalysisReader analysis, ListCategoriesHandler categories, GetSettlementsHandler settlements, IClock clock)
{
    public const int TopLimit = 5;

    public async Task<MonthClosingResult> HandleAsync(string? month, CancellationToken cancellationToken)
    {
        var view = await months.HandleAsync(month, null, null, null, cancellationToken);
        var parsed = YearMonth.Parse(view.Month);
        var previous = await months.HandleAsync(parsed.AddMonths(-1).ToString(), null, null, null, cancellationToken);

        var all = await categories.HandleAsync("all", cancellationToken);
        var defaultExpense = all.First(c => c.IsDefault && c.Kind == CategoryKind.Expense).Id;
        var byId = all.ToDictionary(c => c.Id);
        var topCategories = (await analysis.ReadCategoryAmountsAsync(parsed, parsed, cancellationToken))
            .Where(r => r.Kind == CategoryKind.Expense)
            .GroupBy(r => r.CategoryId ?? defaultExpense)
            .Select(g => (Id: g.Key, Cents: g.Sum(r => r.Cents)))
            .Where(x => x.Cents > 0 && byId.ContainsKey(x.Id))
            .OrderByDescending(x => x.Cents).ThenBy(x => x.Id)
            .Take(TopLimit)
            .Select(x => new ClosingCategory(x.Id, byId[x.Id].Name, byId[x.Id].Icon, byId[x.Id].Color, x.Cents))
            .ToList();

        var debts = (await settlements.HandleAsync(view.Month, cancellationToken))
            .Where(r => r.Figures.AccumulatedToReceiveCents > 0)
            .OrderByDescending(r => r.Figures.AccumulatedToReceiveCents)
            .Select(r => new ClosingDebt(r.TagId, r.TagName, r.TagColor, r.Figures.AccumulatedToReceiveCents))
            .ToList();

        return new MonthClosingResult(
            parsed,
            clock.Today,
            view.Summary,
            previous.Summary.Actual,
            await analysis.ReadTopExpensesAsync(parsed, TopLimit, cancellationToken),
            topCategories,
            view.Pending,
            debts);
    }
}
