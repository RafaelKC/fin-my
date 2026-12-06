using FinMy.Domain.Calendar;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;
using FinMy.Domain.Months;

namespace FinMy.Application.Planning;

/// <summary>Lançamento com Mês de referência no ano (a grade ignora Compras e transferências).</summary>
public sealed record PlanningEntry(
    Guid Id,
    EntryKind Kind,
    string Description,
    string DescriptionNormalized,
    long AmountCents,
    DateOnly Date,
    YearMonth Month,
    EntryStatus Status,
    Guid WalletId,
    DateTimeOffset CreatedAt,
    IReadOnlyList<Guid> TagIds,
    Guid? SettlementTagId = null,
    Guid? RecurrenceId = null);

public sealed record PlanningCard(Guid Id, string Name, bool Archived);

/// <summary>
/// Fatura do cartão com vencimento no ano: Previsto (com estimativa e itens de crédito quando valem), total lançado, a
/// estimativa gravada e a soma dos itens de crédito que ainda contam (antes do fechamento).
/// </summary>
public sealed record PlanningInvoice(
    Guid CreditCardId, YearMonth DueMonth, long PlannedCents, long TotalCents, long? EstimateCents, long PlannedItemsCents);

/// <summary>
/// Item de crédito do planejamento numa fatura do ano; <c>Month</c> é o mês de vencimento da fatura. <c>Active</c>: a fatura
/// ainda não fechou, então o item conta no Previsto dela.
/// </summary>
public sealed record PlanningCardItem(
    Guid Id, Guid CreditCardId, string Description, string DescriptionNormalized, long AmountCents, YearMonth Month, bool Active, DateTimeOffset CreatedAt);

public sealed record PlanningData(
    IReadOnlyList<PlanningEntry> Entries,
    IReadOnlySet<Guid> ActiveWalletIds,
    IReadOnlyList<PlanningCard> Cards,
    IReadOnlyList<PlanningInvoice> Invoices,
    IReadOnlyList<PlanningCardItem> CardItems);

/// <summary>Célula de Entrada/Saída (research R2): <c>EntryId</c> só quando há exatamente um item.</summary>
public sealed record PlanningCell(YearMonth Month, long PlannedCents, int ItemCount, bool AllSettled, bool Editable, Guid? EntryId);

public sealed record PlanningRow(
    EntryKind Kind,
    string Key,
    string Description,
    Guid? LatestWalletId,
    int LatestDay,
    IReadOnlyList<Guid> LatestTagIds,
    IReadOnlyList<PlanningCell> Cells,
    DayRule LatestDayRule = DayRule.Fixed);

public sealed record InvoiceCell(YearMonth Month, long PlannedCents, long TotalCents, long? EstimateCents, long PlannedItemsCents);

public sealed record InvoiceRow(Guid CreditCardId, string CreditCardName, bool Archived, IReadOnlyList<InvoiceCell> Cells);

/// <summary>Célula de crédito: soma dos itens na fatura que vence no mês; <c>Active</c> = ainda conta (fatura não fechou).</summary>
public sealed record CardCell(YearMonth Month, long PlannedCents, int ItemCount, bool Active);

/// <summary>Linha de crédito: um cartão e uma descrição (chave <c>card:{cartão}:{descrição normalizada}</c>).</summary>
public sealed record CardRow(
    Guid CreditCardId, string CreditCardName, bool Archived, string Key, string Description, IReadOnlyList<CardCell> Cells);

/// <summary>Totais Previstos de um mês: os mesmos do painel (006) e da visão do mês.</summary>
public sealed record PlanningTotalsMonth(YearMonth Month, long IncomeCents, long ExpenseCents, long ResultCents, long FinalBalanceCents);

public sealed record PlanningGridResult(
    int Year,
    DateOnly Today,
    IReadOnlyList<PlanningRow> IncomeRows,
    IReadOnlyList<PlanningRow> ExpenseRows,
    IReadOnlyList<InvoiceRow> InvoiceRows,
    IReadOnlyList<CardRow> CardRows,
    IReadOnlyList<PlanningTotalsMonth> Totals);
