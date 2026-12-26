using FinMy.Application.Abstractions;
using FinMy.Domain.Cards;
using FinMy.Domain.Entries;

namespace FinMy.Application.Months;

/// <summary>O que uma linha do extrato do mês referencia (<see cref="MonthTimelineItem.RefId"/>).</summary>
public enum MonthTimelineKind
{
    /// <summary>Lançamento de <c>Entries</c> (Entrada ou Saída): <c>RefId</c> é o id do lançamento.</summary>
    Entry,

    /// <summary>Transferência de <c>Transfers</c>: <c>RefId</c> é o id da transferência.</summary>
    Transfer,

    /// <summary>Linha "Fatura &lt;Cartão&gt;" de <c>Invoices</c>, no vencimento (ou no dia do último pagamento, se Paga): <c>RefId</c> é o id do cartão (a fatura pode ainda não existir).</summary>
    Invoice,

    /// <summary>Compra de <c>Purchases</c> (só com filtro de tags): <c>RefId</c> é o id da compra.</summary>
    Purchase,
}

/// <summary>
/// Uma linha do extrato do mês (issue #247): o item, a data em que aparece e quanto ele mexe no saldo em cada leitura
/// (<see cref="PlannedCents"/> no Previsto, <see cref="ActualCents"/> no Realizado; positivo entra, negativo sai, 0 não mexe).
/// <see cref="PlannedBalanceCents"/> e <see cref="ActualBalanceCents"/> são o saldo acumulado logo depois do item;
/// ficam <c>null</c> com filtro de tags, em que a lista não é o mês inteiro e o saldo não fecharia.
/// </summary>
public sealed record MonthTimelineItem(
    MonthTimelineKind Kind,
    Guid RefId,
    DateOnly Date,
    long PlannedCents,
    long ActualCents,
    long? PlannedBalanceCents,
    long? ActualBalanceCents);

/// <summary>
/// Monta o extrato do mês (issue #247) a partir das listas que a visão do mês já devolve, com as mesmas regras do resumo
/// (<see cref="Domain.Months.MonthSummaryCalculator"/>): lançamentos pelo valor (no Realizado só os efetivados), transferências só
/// quando exatamente um dos lados está no filtro de Carteiras (RT-08), faturas no vencimento (as Pagas, no dia do último pagamento) pelo Previsto/Realizado já no recorte
/// (research R8). O saldo parte do saldo inicial do mês de cada leitura, então a última linha termina no saldo final do resumo.
/// Ordem: data crescente; no mesmo dia, pela criação (RT-12) e as faturas por último.
/// </summary>
public static class MonthTimelineBuilder
{
    public static IReadOnlyList<MonthTimelineItem> Build(
        long plannedOpeningCents,
        long actualOpeningCents,
        IReadOnlyCollection<Guid> selectedWalletIds,
        IReadOnlyList<MonthEntryItem> entries,
        IReadOnlyList<MonthTransferItem> transfers,
        IReadOnlyList<MonthInvoiceItem> invoices,
        IReadOnlyList<CardPurchaseView> purchases,
        bool withBalance)
    {
        ArgumentNullException.ThrowIfNull(selectedWalletIds);
        ArgumentNullException.ThrowIfNull(entries);
        ArgumentNullException.ThrowIfNull(transfers);
        ArgumentNullException.ThrowIfNull(invoices);
        ArgumentNullException.ThrowIfNull(purchases);

        var selected = selectedWalletIds as IReadOnlySet<Guid> ?? selectedWalletIds.ToHashSet();
        var rows = new List<(MonthTimelineKind Kind, Guid RefId, DateOnly Date, int Rank, DateTimeOffset CreatedAt, long Planned, long Actual)>();

        foreach (var e in entries)
        {
            var signed = e.Kind == EntryKind.Income ? e.AmountCents : -e.AmountCents;
            rows.Add((MonthTimelineKind.Entry, e.Id, e.Date, 0, e.CreatedAt, signed, e.Status == EntryStatus.Settled ? signed : 0));
        }

        foreach (var t in transfers)
        {
            var fromSelected = selected.Contains(t.FromWalletId);
            var toSelected = selected.Contains(t.ToWalletId);
            var signed = fromSelected == toSelected ? 0 : toSelected ? t.AmountCents : -t.AmountCents;
            rows.Add((MonthTimelineKind.Transfer, t.Id, t.Date, 0, t.CreatedAt, signed, t.Status == EntryStatus.Settled ? signed : 0));
        }

        foreach (var p in purchases)
        {
            var signed = p.Nature == PurchaseNature.Credit ? p.AmountCents : -p.AmountCents;
            rows.Add((MonthTimelineKind.Purchase, p.Id, p.Date, 0, p.CreatedAt, signed, signed));
        }

        foreach (var i in invoices)
        {
            rows.Add((MonthTimelineKind.Invoice, i.CreditCardId, i.PaidOn ?? i.DueDate, 1, DateTimeOffset.MinValue, -i.PlannedCents, -i.ActualCents));
        }

        var planned = plannedOpeningCents;
        var actual = actualOpeningCents;
        var timeline = new List<MonthTimelineItem>(rows.Count);
        foreach (var r in rows.OrderBy(r => r.Date).ThenBy(r => r.Rank).ThenBy(r => r.CreatedAt).ThenBy(r => r.RefId))
        {
            planned += r.Planned;
            actual += r.Actual;
            timeline.Add(new MonthTimelineItem(
                r.Kind, r.RefId, r.Date, r.Planned, r.Actual, withBalance ? planned : null, withBalance ? actual : null));
        }

        return timeline;
    }
}
