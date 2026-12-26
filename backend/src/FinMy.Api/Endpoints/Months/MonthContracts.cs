using FinMy.Api.Endpoints.Cards;
using FinMy.Application.Entries;
using FinMy.Application.Months;
using FinMy.Domain.Cards;
using FinMy.Domain.Monetary;
using FinMy.Domain.Months;

namespace FinMy.Api.Endpoints.Months;

/// <summary>Coluna do resumo (contracts/openapi.yaml <c>SummaryColumn</c>).</summary>
public sealed record SummaryColumnDto(
    long OpeningBalanceCents,
    long WalletsInitialBalanceCents,
    long IncomeCents,
    long ExpenseCents,
    long ResultCents,
    long TransfersInCents,
    long TransfersOutCents,
    long FinalBalanceCents);

public sealed record EntryDto(
    Guid Id,
    string Kind,
    string Description,
    long AmountCents,
    DateOnly Date,
    string ReferenceMonth,
    string Status,
    Guid WalletId,
    string? Notes,
    DateTimeOffset CreatedAt,
    string CreatedVia,
    long Version,
    IReadOnlyList<Guid> TagIds,
    Guid? SettlementTagId,
    Guid? SplitGroupId,
    int SplitCount,
    Guid? RecurrenceId,
    string? RecurrenceMonth,
    bool RecurrenceModified,
    Guid? CategoryId);

public sealed record TransferDto(
    Guid Id,
    Guid FromWalletId,
    Guid ToWalletId,
    long AmountCents,
    DateOnly Date,
    string Description,
    string? Notes,
    DateTimeOffset CreatedAt,
    string CreatedVia,
    long Version,
    string Status = "settled",
    Guid? RecurrenceId = null,
    string? RecurrenceMonth = null,
    bool RecurrenceModified = false,
    Guid? InvestmentId = null,
    string? InvestmentName = null);

/// <summary>Item de <c>MonthView.invoices</c> (<c>MonthInvoiceLine</c>).</summary>
public sealed record MonthInvoiceDto(
    Guid CreditCardId,
    string DueMonth,
    DateOnly ClosingDate,
    DateOnly DueDate,
    Guid? Id,
    string Status,
    long TotalCents,
    long PaidCents,
    long RemainingCents,
    string CreditCardName,
    long PlannedCents,
    long ActualCents,
    long? EstimateCents,
    bool EstimateActive,
    DateOnly? PaidOn);

public sealed record PendingDto(int Count, long ToReceiveCents, long ToPayCents);

/// <summary>Totais dos itens listados com filtro de tags (<c>filterTotals</c>).</summary>
public sealed record FilterTotalsDto(long IncomeCents, long ExpenseCents, long PurchasesNetCents);

/// <summary>
/// Linha do extrato do mês (<c>timeline</c>, issue #247). <c>kind</c>: <c>entry</c>, <c>transfer</c>, <c>invoice</c> ou <c>purchase</c>;
/// <c>refId</c> é o id do item na lista correspondente (na fatura, o id do cartão). Valores com sinal: positivo entra, negativo sai.
/// </summary>
public sealed record MonthTimelineItemDto(
    string Kind,
    Guid RefId,
    DateOnly Date,
    long PlannedCents,
    long ActualCents,
    long? PlannedBalanceCents,
    long? ActualBalanceCents);

/// <summary>Resposta de <c>GET /months/{month}</c> (<c>MonthView</c>).</summary>
public sealed record MonthViewDto(
    string Month,
    DateOnly Today,
    IReadOnlyList<Guid>? WalletIds,
    SummaryColumnDto Planned,
    SummaryColumnDto Actual,
    IReadOnlyList<EntryDto> Entries,
    IReadOnlyList<TransferDto> Transfers,
    IReadOnlyList<MonthInvoiceDto> Invoices,
    PendingDto Pending,
    IReadOnlyList<CardPurchaseResponse> Purchases,
    FilterTotalsDto? FilterTotals,
    IReadOnlyList<MonthTimelineItemDto> Timeline)
{
    public static MonthViewDto From(MonthViewResult r) => new(
        r.Month,
        r.Today,
        r.WalletIds,
        From(r.Summary.Planned),
        From(r.Summary.Actual),
        r.Entries.Select(From).ToList(),
        r.Transfers.Select(From).ToList(),
        r.Invoices.Select(From).ToList(),
        new PendingDto(r.Pending.Count, r.Pending.ToReceiveCents, r.Pending.ToPayCents),
        r.Purchases.Select(CardPurchaseResponse.From).ToList(),
        r.FilterTotals is { } t ? new FilterTotalsDto(t.IncomeCents, t.ExpenseCents, t.PurchasesNetCents) : null,
        r.Timeline.Select(From).ToList());

    private static MonthTimelineItemDto From(MonthTimelineItem i) => new(
        SnakeCase(i.Kind.ToString()), i.RefId, i.Date, i.PlannedCents, i.ActualCents, i.PlannedBalanceCents, i.ActualBalanceCents);

    internal static SummaryColumnDto From(SummaryColumn c) => new(
        c.OpeningBalanceCents,
        c.WalletsInitialBalanceCents,
        c.IncomeCents,
        c.ExpenseCents,
        c.ResultCents,
        c.TransfersInCents,
        c.TransfersOutCents,
        c.FinalBalanceCents);

    private static EntryDto From(MonthEntryItem e) => new(
        e.Id,
        SnakeCase(e.Kind.ToString()),
        e.Description,
        e.AmountCents,
        e.Date,
        e.ReferenceMonth.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture),
        SnakeCase(e.Status.ToString()),
        e.WalletId,
        e.Notes,
        e.CreatedAt,
        ChannelText.Of(e.CreatedVia),
        e.Version,
        e.TagIds,
        e.SettlementTagId,
        e.SplitGroupId,
        e.SplitCount,
        e.RecurrenceId,
        e.RecurrenceMonth?.ToString("yyyy-MM", System.Globalization.CultureInfo.InvariantCulture),
        e.RecurrenceModified,
        e.CategoryId);

    private static TransferDto From(MonthTransferItem t) => new(
        t.Id, t.FromWalletId, t.ToWalletId, t.AmountCents, t.Date, t.Description, t.Notes, t.CreatedAt, ChannelText.Of(t.CreatedVia), t.Version,
        EntryInput.ToText(t.Status), t.RecurrenceId, t.RecurrenceMonth is { } m ? YearMonth.From(m).ToString() : null, t.RecurrenceModified,
        t.InvestmentId, t.InvestmentName);

    private static MonthInvoiceDto From(MonthInvoiceItem i) => new(
        i.CreditCardId,
        i.DueMonth.ToString(),
        i.ClosingDate,
        i.DueDate,
        i.Id,
        i.Status.ToCode(),
        i.TotalCents,
        i.PaidCents,
        i.RemainingCents,
        i.CreditCardName,
        i.PlannedCents,
        i.ActualCents,
        i.EstimateCents,
        i.EstimateActive,
        i.PaidOn);

    private static string SnakeCase(string name) => name.ToLowerInvariant();
}

public sealed record ClosingExpenseDto(string Description, long AmountCents, DateOnly Date, Guid? CategoryId, Guid? WalletId, Guid? CreditCardId);

public sealed record ClosingCategoryDto(Guid CategoryId, string Name, string Icon, string Color, long Cents);

public sealed record ClosingDebtDto(Guid TagId, string TagName, string TagColor, long AccumulatedCents);

/// <summary>Resposta de <c>GET /months/{month}/closing</c> ("Fechamento do mês").</summary>
public sealed record MonthClosingDto(
    string Month,
    DateOnly Today,
    SummaryColumnDto Planned,
    SummaryColumnDto Actual,
    SummaryColumnDto PreviousActual,
    IReadOnlyList<ClosingExpenseDto> TopExpenses,
    IReadOnlyList<ClosingCategoryDto> TopCategories,
    PendingDto Pending,
    IReadOnlyList<ClosingDebtDto> Debts)
{
    public static MonthClosingDto From(MonthClosingResult r) => new(
        r.Month.ToString(),
        r.Today,
        MonthViewDto.From(r.Summary.Planned),
        MonthViewDto.From(r.Summary.Actual),
        MonthViewDto.From(r.PreviousActual),
        r.TopExpenses.Select(e => new ClosingExpenseDto(e.Description, e.AmountCents, e.Date, e.CategoryId, e.WalletId, e.CreditCardId)).ToList(),
        r.TopCategories.Select(c => new ClosingCategoryDto(c.CategoryId, c.Name, c.Icon, c.Color, c.Cents)).ToList(),
        new PendingDto(r.Pending.Count, r.Pending.ToReceiveCents, r.Pending.ToPayCents),
        r.Debts.Select(d => new ClosingDebtDto(d.TagId, d.TagName, d.TagColor, d.AccumulatedCents)).ToList());
}
