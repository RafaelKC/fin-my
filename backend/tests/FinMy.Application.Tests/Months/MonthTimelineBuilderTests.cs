using FinMy.Application.Abstractions;
using FinMy.Application.Months;
using FinMy.Domain.Cards;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Tests.Months;

/// <summary>Extrato do mês (issue #247): ordem, sinal de cada tipo e saldo acumulado nas duas leituras.</summary>
public class MonthTimelineBuilderTests
{
    private static readonly Guid Azul = Guid.NewGuid();
    private static readonly Guid Verde = Guid.NewGuid();
    private static readonly DateTimeOffset T0 = new(2026, 3, 1, 12, 0, 0, TimeSpan.Zero);

    private static MonthEntryItem Entry(EntryKind kind, long cents, int day, EntryStatus status, int createdSeconds = 0) => new(
        Guid.NewGuid(), kind, "Item", cents, new DateOnly(2026, 3, day), new DateOnly(2026, 3, 1), status, Azul, null,
        T0.AddSeconds(createdSeconds), Channel.App, 1, [], null, null, 0, null, null, false);

    private static MonthTransferItem Transfer(Guid from, Guid to, long cents, int day) => new(
        Guid.NewGuid(), from, to, cents, new DateOnly(2026, 3, day), "Transferência", null, T0, Channel.App, 1);

    private static MonthInvoiceItem Invoice(long planned, long actual, int day) => new(
        Guid.NewGuid(), "Cartão", YearMonth.Of(2026, 3), new DateOnly(2026, 3, day - 7), new DateOnly(2026, 3, day), Guid.NewGuid(),
        InvoiceStatus.Closed, planned, actual, planned - actual, planned, actual);

    private static IReadOnlyList<MonthTimelineItem> Build(
        long plannedOpening,
        long actualOpening,
        IReadOnlyCollection<Guid> selected,
        MonthEntryItem[]? entries = null,
        MonthTransferItem[]? transfers = null,
        MonthInvoiceItem[]? invoices = null,
        CardPurchaseView[]? purchases = null,
        bool withBalance = true) =>
        MonthTimelineBuilder.Build(plannedOpening, actualOpening, selected, entries ?? [], transfers ?? [], invoices ?? [], purchases ?? [], withBalance);

    [Fact]
    public void Exemplo_da_US3_termina_nos_saldos_finais_do_resumo()
    {
        // Azul com R$ 500,00; Salário (efetivado), Duda (previsto), Tim (efetivado), Léo Casa (previsto).
        var salario = Entry(EntryKind.Income, 150000, 5, EntryStatus.Settled);
        var duda = Entry(EntryKind.Income, 1827, 20, EntryStatus.Planned);
        var tim = Entry(EntryKind.Expense, 4499, 10, EntryStatus.Settled);
        var leo = Entry(EntryKind.Expense, 77003, 25, EntryStatus.Planned);

        var timeline = Build(50000, 50000, [Azul], [salario, tim, duda, leo]);

        timeline.Select(i => i.RefId).ShouldBe([salario.Id, tim.Id, duda.Id, leo.Id]);
        timeline.Select(i => i.PlannedCents).ShouldBe([150000, -4499, 1827, -77003]);
        timeline.Select(i => i.ActualCents).ShouldBe([150000, -4499, 0, 0]);
        timeline.Select(i => i.PlannedBalanceCents).ShouldBe([200000, 195501, 197328, 120325]);
        timeline.Select(i => i.ActualBalanceCents).ShouldBe([200000, 195501, 195501, 195501]);
        timeline.ShouldAllBe(i => i.Kind == MonthTimelineKind.Entry);
    }

    [Fact]
    public void Transferencia_so_mexe_no_saldo_quando_um_lado_esta_no_filtro()
    {
        var entre = Transfer(Azul, Verde, 1000, 3);
        var recebida = Transfer(Verde, Azul, 2000, 4);

        var todas = Build(0, 0, [Azul, Verde], transfers: [entre, recebida]);
        todas.ShouldAllBe(i => i.PlannedCents == 0 && i.ActualCents == 0 && i.PlannedBalanceCents == 0);

        var soAzul = Build(0, 0, [Azul], transfers: [entre, recebida]);
        soAzul.Select(i => i.PlannedCents).ShouldBe([-1000, 2000]);
        soAzul.Select(i => i.ActualBalanceCents).ShouldBe([-1000, 1000]);
        soAzul.ShouldAllBe(i => i.Kind == MonthTimelineKind.Transfer);
    }

    [Fact]
    public void Fatura_entra_no_vencimento_com_o_Previsto_e_o_Realizado_e_fica_por_ultimo_no_dia()
    {
        var fatura = Invoice(planned: 20000, actual: 15000, day: 25);
        var mesmoDia = Entry(EntryKind.Expense, 100, 25, EntryStatus.Settled);

        var timeline = Build(100000, 100000, [Azul], [mesmoDia], invoices: [fatura]);

        timeline.Select(i => i.Kind).ShouldBe([MonthTimelineKind.Entry, MonthTimelineKind.Invoice]);
        var linha = timeline[1];
        linha.RefId.ShouldBe(fatura.CreditCardId);
        linha.Date.ShouldBe(new DateOnly(2026, 3, 25));
        linha.PlannedCents.ShouldBe(-20000);
        linha.ActualCents.ShouldBe(-15000);
        linha.PlannedBalanceCents.ShouldBe(79900);
        linha.ActualBalanceCents.ShouldBe(84900);
    }

    [Fact]
    public void Fatura_paga_adiantada_entra_no_dia_do_pagamento()
    {
        var fatura = Invoice(planned: 20000, actual: 20000, day: 25) with
        {
            Status = InvoiceStatus.Paid,
            RemainingCents = 0,
            PaidOn = new DateOnly(2026, 3, 10),
        };
        var depois = Entry(EntryKind.Expense, 100, 15, EntryStatus.Settled);

        var timeline = Build(100000, 100000, [Azul], [depois], invoices: [fatura]);

        timeline.Select(i => i.Kind).ShouldBe([MonthTimelineKind.Invoice, MonthTimelineKind.Entry]);
        timeline[0].Date.ShouldBe(new DateOnly(2026, 3, 10));
        timeline[0].ActualBalanceCents.ShouldBe(80000);
        timeline[1].ActualBalanceCents.ShouldBe(79900);
    }

    [Fact]
    public void Mesmo_dia_desempata_pela_criacao()
    {
        var segundo = Entry(EntryKind.Expense, 1, 12, EntryStatus.Settled, createdSeconds: 2);
        var primeiro = Entry(EntryKind.Income, 1, 12, EntryStatus.Settled, createdSeconds: 1);
        var antes = Entry(EntryKind.Expense, 1, 2, EntryStatus.Settled, createdSeconds: 3);

        var timeline = Build(0, 0, [Azul], [segundo, primeiro, antes]);

        timeline.Select(i => i.RefId).ShouldBe([antes.Id, primeiro.Id, segundo.Id]);
    }

    [Fact]
    public void Com_filtro_de_tags_traz_as_compras_sem_saldo_acumulado()
    {
        var debito = new CardPurchaseView(
            Guid.NewGuid(), Guid.NewGuid(), YearMonth.Of(2026, 3), "Mercado", "Mercado", 5000, PurchaseNature.Debit,
            new DateOnly(2026, 2, 27), PurchaseOrigin.Manual, false, false, null, null, null, null, T0, Channel.App, 1, [], null, null, 0);
        var credito = debito with { Id = Guid.NewGuid(), Nature = PurchaseNature.Credit, AmountCents = 1000, Date = new DateOnly(2026, 3, 2) };
        var entrada = Entry(EntryKind.Income, 300, 1, EntryStatus.Planned);

        var timeline = Build(0, 0, [Azul], [entrada], purchases: [credito, debito], withBalance: false);

        timeline.Select(i => i.RefId).ShouldBe([debito.Id, entrada.Id, credito.Id]);
        timeline.Select(i => i.PlannedCents).ShouldBe([-5000, 300, 1000]);
        timeline.ShouldAllBe(i => i.PlannedBalanceCents == null && i.ActualBalanceCents == null);
        timeline[0].Kind.ShouldBe(MonthTimelineKind.Purchase);
    }
}
