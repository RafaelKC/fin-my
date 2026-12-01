using FinMy.Application.Abstractions;
using FinMy.Application.Tags;
using FinMy.Domain.Cards;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;
using FinMy.Domain.Months;

namespace FinMy.Application.Months;

/// <summary><c>GET /months/{month}</c> (US3, FR-014..FR-019, research R4).</summary>
public sealed class GetMonthHandler(IMonthReader reader, IClock clock)
{
    private static readonly YearMonth First = YearMonth.Of(2000, 1);
    private static readonly YearMonth Last = YearMonth.Of(2100, 12);

    /// <summary>Até quantas categorias o filtro <c>categoryIds=</c> aceita.</summary>
    public const int MaxCategories = 50;

    public async Task<MonthViewResult> HandleAsync(
        string? month, string? walletIds, string? tagIds, string? categoryIds, CancellationToken cancellationToken)
    {
        if (!YearMonth.TryParse(month, out var parsed) || parsed < First || parsed > Last)
        {
            throw Invalid("month.invalid", "month", "Use um mês entre 01/2000 e 12/2100, no formato AAAA-MM");
        }

        var filter = ParseWalletIds(walletIds);
        var tags = TagSelector.ParseFilter(tagIds);
        var categories = ParseCategoryIds(categoryIds);
        var listFiltered = tags.Count > 0 || categories.Count > 0;
        var today = clock.Today;
        var data = await reader.ReadAsync(parsed, filter, tags, categories, today, cancellationToken);

        // Extensão da 003 (RT-07, research R8): faturas entram nas Saídas, no mês de vencimento (Previsto: valor da fatura; Realizado: pagamentos).
        var summary = MonthSummaryCalculator.Calculate(parsed, data.Wallets, data.EntryTotals, data.TransferTotals, data.InvoiceFigures);

        IReadOnlyList<Guid>? applied = filter is null ? null : data.Wallets.Select(w => w.WalletId).ToList();
        var totals = listFiltered ? FilterTotals(data) : null;

        // Com filtro de tags ou de categorias a lista não é o mês inteiro: o extrato sai sem saldo acumulado.
        var timeline = MonthTimelineBuilder.Build(
            summary.Planned.OpeningBalanceCents,
            summary.Actual.OpeningBalanceCents,
            data.Wallets.Select(w => w.WalletId).ToHashSet(),
            data.Entries,
            data.Transfers,
            data.Invoices,
            data.Purchases,
            withBalance: !listFiltered);
        return new MonthViewResult(
            parsed.ToString(), today, applied, summary, data.Entries, data.Transfers, data.Invoices, data.Pending, data.Purchases, totals, timeline);
    }

    private static MonthFilterTotals FilterTotals(MonthData data) => new(
        data.Entries.Where(e => e.Kind == EntryKind.Income).Sum(e => e.AmountCents),
        data.Entries.Where(e => e.Kind == EntryKind.Expense).Sum(e => e.AmountCents),
        data.Purchases.Sum(p => p.Nature == PurchaseNature.Credit ? -p.AmountCents : p.AmountCents));

    private static List<Guid>? ParseWalletIds(string? walletIds)
    {
        if (string.IsNullOrWhiteSpace(walletIds))
        {
            return null;
        }

        var ids = new List<Guid>();
        foreach (var part in walletIds.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            if (!Guid.TryParse(part, out var id))
            {
                throw Invalid("wallet_ids.invalid", "walletIds", "Informe ids de carteira válidos, separados por vírgula");
            }

            ids.Add(id);
        }

        return ids.Count == 0 ? null : ids.Distinct().ToList();
    }

    /// <summary>Lê o filtro <c>categoryIds=</c> (uuids separados por vírgula); vazio = sem filtro.</summary>
    private static List<Guid> ParseCategoryIds(string? categoryIds)
    {
        var ids = new List<Guid>();
        foreach (var part in (categoryIds ?? string.Empty).Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            if (!Guid.TryParse(part, out var id))
            {
                throw Invalid("categoryIds.invalid", "categoryIds", "Informe ids de categoria válidos, separados por vírgula");
            }

            if (!ids.Contains(id))
            {
                ids.Add(id);
            }
        }

        return ids.Count <= MaxCategories
            ? ids
            : throw Invalid("categoryIds.invalid", "categoryIds", $"Use no máximo {MaxCategories} categorias no filtro");
    }

    private static DomainException Invalid(string code, string field, string message) =>
        new(new DomainError(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] }));
}
