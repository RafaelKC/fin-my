using FinMy.Domain.Entries;

namespace FinMy.Application.Planning;

/// <summary>Lançamento de uma célula não editável (extensão <c>items</c> do 409).</summary>
public sealed record PlanningCellItem(Guid Id, string Description, long AmountCents, DateOnly Date, string Status, Guid WalletId);

/// <param name="Kind"><c>income</c>, <c>expense</c>, <c>invoice</c> ou <c>card</c> (item de crédito).</param>
/// <param name="Description">Entrada/Saída/Crédito: descrição da linha (a chave é a descrição normalizada, e o cartão no crédito).</param>
/// <param name="CreditCardId">Fatura e Crédito: o cartão.</param>
/// <param name="Month"><c>AAAA-MM</c> da coluna (de vencimento, na fatura).</param>
/// <param name="Value">Expressão de valor (RT-05, <c>=</c> inicial aceito); vazio apaga.</param>
/// <param name="WalletId">Só de "Nova linha": carteira de um lançamento novo (FR-005).</param>
/// <param name="Day">Só de "Nova linha": dia de um lançamento novo (FR-004), ou o N de <c>business_day</c>.</param>
/// <param name="DayRule">Só de "Nova linha": <c>fixed</c> (padrão), <c>last_day</c>, <c>last_business_day</c> ou <c>business_day</c>.</param>
public sealed record SetPlanningCellCommand(
    string? Year, string? Kind, string? Description, Guid? CreditCardId, string? Month, string? Value, Guid? WalletId, int? Day, string? DayRule = null);

/// <param name="Months"><c>AAAA-MM</c> dos meses a preencher (do ano da rota).</param>
public sealed record FillPlanningMonthsCommand(
    string? Year, string? Kind, string? Description, Guid? CreditCardId, string? Amount, IReadOnlyList<string>? Months, Guid? WalletId, int? Day, string? DayRule = null);

/// <summary>
/// Resposta de uma edição: a linha atualizada (de Entrada/Saída, de fatura ou de crédito) e os totais dos 12 meses. No crédito,
/// <c>InvoiceRow</c> traz também a fatura do cartão, cujo Previsto mudou junto.
/// </summary>
public sealed record PlanningRowOutcome(
    PlanningRow? Row, InvoiceRow? InvoiceRow, IReadOnlyList<PlanningTotalsMonth> Totals, CardRow? CardRow = null);

public sealed record SetPlanningCellResult(PlanningRowOutcome Outcome, Guid? DeletionBatchId);

public sealed record FillPlanningMonthsResult(int Created, int Skipped, PlanningRowOutcome Outcome);

internal static class PlanningKinds
{
    public const string Invoice = "invoice";

    /// <summary>Item de crédito: gasto previsto num cartão, que conta na fatura (não na carteira).</summary>
    public const string Card = "card";

    public static string Text(EntryKind kind) => kind == EntryKind.Income ? "income" : "expense";
}
