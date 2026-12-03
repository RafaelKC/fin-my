using FinMy.Domain.Cards;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Months;
using Dinheiro = FinMy.Domain.Monetary.Money;

namespace FinMy.Domain.Tests.Cards;

/// <summary>Itens de crédito do planejamento no Previsto da fatura: somam ao total até o fechamento e competem com a Estimativa.</summary>
public class PlannedCardItemForecastTests
{
    private static readonly DateOnly Closing = new(2027, 5, 18);
    private static readonly DateOnly Before = new(2027, 5, 10);
    private static readonly Guid Wallet = Guid.CreateVersion7();

    [Theory]
    [InlineData(20000, 0, null, 5000, 25000)] // itens somam ao total lançado
    [InlineData(20000, 0, 30000L, 5000, 30000)] // estimativa acima de total + itens
    [InlineData(20000, 0, 22000L, 5000, 25000)] // estimativa abaixo de total + itens
    [InlineData(20000, 26000, null, 5000, 26000)] // pago acima de tudo
    [InlineData(-3000, 0, null, 5000, 2000)] // total negativo (estorno) + itens
    [InlineData(0, 0, null, 0, 0)]
    public void Antes_do_fechamento(long total, long paid, long? estimate, long items, long expected)
    {
        InvoiceForecast.Planned(total, paid, estimate, Before, Closing, items).ShouldBe(expected);

        var paidByWallet = paid == 0 ? new Dictionary<Guid, long>() : new Dictionary<Guid, long> { [Wallet] = paid };
        var activeEstimate = InvoiceForecast.EstimateActive(estimate, Before, Closing) ? estimate : null;
        var figure = new InvoiceFigure(YearMonth.Of(2027, 5), total, Wallet, paidByWallet, activeEstimate, items);
        figure.Planned(new HashSet<Guid> { Wallet }).ShouldBe(expected);
    }

    [Fact]
    public void No_dia_do_fechamento_os_itens_ja_nao_contam()
    {
        InvoiceForecast.Planned(20000, 0, null, Closing, Closing, 5000).ShouldBe(20000);
    }

    [Fact]
    public void Item_guarda_descricao_normalizada_e_recusa_valor_fora_da_faixa()
    {
        var item = PlannedCardItem.Create(Guid.CreateVersion7(), Guid.CreateVersion7(), "  Streaming Música ", Dinheiro.FromCents(4990));
        item.Description.ShouldBe("Streaming Música");
        item.DescriptionNormalized.ShouldBe("streaming musica");
        item.AmountCents.ShouldBe(4990);

        item.ChangeAmount(Dinheiro.FromCents(5500));
        item.AmountCents.ShouldBe(5500);

        Should.Throw<DomainException>(() => item.ChangeAmount(Dinheiro.FromCents(0)));
        Should.Throw<DomainException>(
            () => PlannedCardItem.Create(Guid.CreateVersion7(), Guid.CreateVersion7(), " ", Dinheiro.FromCents(100)));
    }
}
