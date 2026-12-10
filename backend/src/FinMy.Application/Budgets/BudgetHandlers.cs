using FinMy.Application.Abstractions;
using FinMy.Application.Categories;
using FinMy.Application.Entries;
using FinMy.Domain.Categories;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Budgets;

/// <summary>
/// Orçamento de uma categoria no mês. <paramref name="SpentCents"/> é o gasto Previsto (tudo, como na análise por categoria:
/// Saídas pelo Mês de referência e compras no cartão pela fatura); <paramref name="SettledCents"/>, só o efetivado.
/// <paramref name="Level"/>: <c>ok</c>, <c>warning</c> (a partir de <see cref="GetBudgetsHandler.WarningPercent"/>%) ou <c>over</c> (passou).
/// </summary>
public sealed record BudgetLine(
    Guid CategoryId, string Name, string Icon, string Color, long BudgetCents, long SpentCents, long SettledCents, int Percent, string Level);

public sealed record BudgetsResult(YearMonth Month, IReadOnlyList<BudgetLine> Lines);

/// <summary><c>GET /budgets/{month}</c>: as categorias de Saída com orçamento e quanto já foi usado no mês, da mais usada para a menos.</summary>
public sealed class GetBudgetsHandler(ICategoryStore categories, IAnalysisReader reader, CategoryDefaultsHandler defaults)
{
    public const int WarningPercent = 80;

    public async Task<BudgetsResult> HandleAsync(string? monthText, CancellationToken cancellationToken)
    {
        if (!YearMonth.TryParse(monthText, out var month))
        {
            throw new DomainException(new DomainError("month.invalid", "Use o mês no formato AAAA-MM", DomainErrorKind.Validation));
        }

        await defaults.EnsureAsync(cancellationToken);
        var all = await categories.ListEntitiesAsync(cancellationToken);
        var budgeted = all.Where(c => c.MonthlyBudgetCents is not null && !c.IsArchived).ToList();
        if (budgeted.Count == 0)
        {
            return new BudgetsResult(month, []);
        }

        var defaultExpense = all.First(c => c.IsDefault && c.Kind == CategoryKind.Expense).Id;
        var sums = (await reader.ReadCategoryAmountsAsync(month, month, cancellationToken))
            .Where(r => r.Kind == CategoryKind.Expense)
            .GroupBy(r => r.CategoryId ?? defaultExpense)
            .ToDictionary(g => g.Key, g => (Cents: g.Sum(r => r.Cents), Settled: g.Sum(r => r.SettledCents)));

        var lines = budgeted
            .Select(c =>
            {
                var budget = c.MonthlyBudgetCents!.Value;
                var (spent, settled) = sums.GetValueOrDefault(c.Id);
                var percent = (int)Math.Min(int.MaxValue, Math.Max(0, spent) * 100 / budget);
                var level = spent > budget ? "over" : percent >= WarningPercent ? "warning" : "ok";
                return new BudgetLine(c.Id, c.Name, c.Icon, c.Color, budget, spent, settled, percent, level);
            })
            .OrderByDescending(l => l.Percent).ThenBy(l => l.Name, StringComparer.CurrentCulture)
            .ToList();
        return new BudgetsResult(month, lines);
    }
}

/// <summary><c>PUT /budgets/categories/{id}</c>: define o orçamento mensal da categoria de Saída; valor vazio tira o orçamento.</summary>
public sealed class SetCategoryBudgetHandler(ICategoryStore store)
{
    public async Task HandleAsync(Guid categoryId, string? amount, CancellationToken cancellationToken)
    {
        var category = await store.FindAsync(categoryId, cancellationToken) ?? throw new DomainException(CategoryErrors.NotFound);
        category.ChangeMonthlyBudget(string.IsNullOrWhiteSpace(amount) ? null : EntryInput.ParseAmount(amount).Cents);
        await store.SaveAsync(cancellationToken);
    }
}
