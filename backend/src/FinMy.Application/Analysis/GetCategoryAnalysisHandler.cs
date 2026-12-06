using FinMy.Application.Abstractions;
using FinMy.Application.Categories;
using FinMy.Domain.Categories;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Analysis;

/// <summary>Uma linha da análise, já com a categoria resolvida (sem categoria = a padrão do tipo).</summary>
public sealed record CategoryAnalysisItem(
    YearMonth Month, CategoryKind Kind, Guid CategoryId, Guid? WalletId, Guid? CreditCardId, long Cents, long SettledCents);

/// <summary>Resposta de <c>GET /analysis/categories</c>: as categorias citadas e as somas por mês, categoria e origem.</summary>
public sealed record CategoryAnalysisResult(
    YearMonth From, YearMonth To, DateOnly Today, IReadOnlyList<CategoryView> Categories, IReadOnlyList<CategoryAnalysisItem> Items);

/// <summary>
/// Gastos e recebidos por categoria (painel e visão avançada do mês). Gasto = Saídas das carteiras (débito) + compras no cartão
/// (pela fatura). O pagamento da fatura não é gasto (senão o cartão contaria duas vezes), e transferências não entram.
/// </summary>
public sealed class GetCategoryAnalysisHandler(IAnalysisReader reader, ListCategoriesHandler categories, IClock clock)
{
    /// <summary>Maior intervalo aceito, em meses.</summary>
    public const int MaxMonths = 36;

    private static readonly YearMonth First = YearMonth.Of(2000, 1);
    private static readonly YearMonth Last = YearMonth.Of(2100, 12);

    public async Task<CategoryAnalysisResult> HandleAsync(string? fromText, string? toText, CancellationToken cancellationToken)
    {
        var from = ParseMonth(fromText, "from");
        var to = ParseMonth(toText, "to");
        if (to < from)
        {
            throw Invalid("to.before_from", "to", "O mês final deve ser igual ou depois do inicial");
        }

        if (((to.Year - from.Year) * 12) + to.Month - from.Month >= MaxMonths)
        {
            throw Invalid("range.too_long", "to", $"Use no máximo {MaxMonths} meses");
        }

        var all = await categories.HandleAsync("all", cancellationToken);
        var defaultIncome = all.First(c => c.IsDefault && c.Kind == CategoryKind.Income).Id;
        var defaultExpense = all.First(c => c.IsDefault && c.Kind == CategoryKind.Expense).Id;

        var rows = await reader.ReadCategoryAmountsAsync(from, to, cancellationToken);
        var items = rows
            .Select(r => new
            {
                Row = r,
                CategoryId = r.CategoryId ?? (r.Kind == CategoryKind.Income ? defaultIncome : defaultExpense),
            })
            .GroupBy(x => (x.Row.Month, x.Row.Kind, x.CategoryId, x.Row.WalletId, x.Row.CreditCardId))
            .Select(g => new CategoryAnalysisItem(
                g.Key.Month, g.Key.Kind, g.Key.CategoryId, g.Key.WalletId, g.Key.CreditCardId,
                g.Sum(x => x.Row.Cents), g.Sum(x => x.Row.SettledCents)))
            .Where(i => i.Cents != 0 || i.SettledCents != 0)
            .OrderBy(i => i.Month).ThenBy(i => i.Kind).ThenBy(i => i.CategoryId)
            .ToList();

        var used = items.Select(i => i.CategoryId).ToHashSet();
        return new CategoryAnalysisResult(from, to, clock.Today, all.Where(c => used.Contains(c.Id) || !c.Archived).ToList(), items);
    }

    private static YearMonth ParseMonth(string? text, string field) =>
        YearMonth.TryParse(text, out var month) && month >= First && month <= Last
            ? month
            : throw Invalid($"{field}.invalid", field, "Use um mês entre 01/2000 e 12/2100, no formato AAAA-MM");

    private static DomainException Invalid(string code, string field, string message) =>
        new(new DomainError(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] }));
}
