using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Recurrences;
using Dinheiro = FinMy.Domain.Monetary.Money;

namespace FinMy.Domain.Tests.Recurrences;

public class RecurrenceKindTests
{
    private static readonly Guid Carteira = Guid.CreateVersion7();
    private static readonly Guid Cartao = Guid.CreateVersion7();

    private static Recurrence Saida() => Recurrence.Create(
        RecurrenceKind.Expense, "Academia", new Dinheiro(9_990), 5, Carteira, null, null, YearMonth.Of(2026, 3),
        RecurrenceEndType.None, null, null, ReferenceMonthRule.SameMonth);

    private static Recurrence Compra() => Recurrence.Create(
        RecurrenceKind.CardPurchase, "Streaming", new Dinheiro(4_490), 10, null, Cartao, null, YearMonth.Of(2026, 3),
        RecurrenceEndType.None, null, null, null);

    [Fact]
    public void Saida_vira_entrada_e_volta()
    {
        var rec = Saida();

        rec.ChangeKind(RecurrenceKind.Income);
        rec.Kind.ShouldBe(RecurrenceKind.Income);

        rec.ChangeKind(RecurrenceKind.Expense);
        rec.Kind.ShouldBe(RecurrenceKind.Expense);
    }

    [Fact]
    public void Lancamento_na_carteira_nao_vira_compra_no_cartao_nem_o_contrario()
    {
        var saida = Saida();
        var compra = Compra();

        Should.Throw<DomainException>(() => saida.ChangeKind(RecurrenceKind.CardPurchase)).Error.Code.ShouldBe("recurrence.kind_immutable");
        Should.Throw<DomainException>(() => compra.ChangeKind(RecurrenceKind.Income)).Error.Code.ShouldBe("recurrence.kind_immutable");
        saida.Kind.ShouldBe(RecurrenceKind.Expense);
        compra.Kind.ShouldBe(RecurrenceKind.CardPurchase);
    }

    [Fact]
    public void Mesmo_tipo_nao_muda_nada()
    {
        var compra = Compra();

        compra.ChangeKind(RecurrenceKind.CardPurchase);

        compra.Kind.ShouldBe(RecurrenceKind.CardPurchase);
    }
}
