using FinMy.Domain.Investments;

namespace FinMy.Domain.Tests.Investments;

/// <summary>Cálculo do rendimento em R$ e % (issue #287), com o exemplo da issue e os casos de borda.</summary>
public class InvestmentPerformanceTests
{
    private static readonly InvestmentMark Inicial = new(new DateOnly(2026, 3, 31), 100_000);

    private static DateOnly D(int month, int day) => new(2026, month, day);

    [Fact]
    public void Issue287_exemplo_rende_13_reais_e_1_03_por_cento()
    {
        InvestmentFlow[] flows = [new(D(4, 10), 50_000), new(D(4, 20), -20_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 131_300)];

        var result = InvestmentPerformance.Period(Inicial, flows, valuations, D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(1_300);
        result.ContributionsCents.ShouldBe(50_000);
        result.WithdrawalsCents.ShouldBe(20_000);
        result.StartDate.ShouldBe(D(3, 31));
        result.StartBalanceCents.ShouldBe(100_000);
        result.EndDate.ShouldBe(D(4, 30));
        result.EndBalanceCents.ShouldBe(131_300);
        // 13 / 1.266,67 = 1,0263%
        decimal.Round(result.Rate!.Value * 100, 2).ShouldBe(1.03m);
        decimal.Round(result.Rate!.Value, 6).ShouldBe(0.010263m);
    }

    [Fact]
    public void Issue287_periodo_desde_o_saldo_inicial_da_o_mesmo_resultado()
    {
        InvestmentFlow[] flows = [new(D(4, 10), 50_000), new(D(4, 20), -20_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 131_300)];

        var result = InvestmentPerformance.Period(Inicial, flows, valuations, D(3, 31), D(4, 30));

        result.YieldCents.ShouldBe(1_300);
        decimal.Round(result.Rate!.Value * 100, 2).ShouldBe(1.03m);
    }

    [Fact]
    public void Aporte_sozinho_sem_atualizacao_rende_zero()
    {
        InvestmentFlow[] flows = [new(D(4, 10), 50_000)];

        var result = InvestmentPerformance.Period(Inicial, flows, [], D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(0);
        result.Rate.ShouldBe(0m);
        InvestmentPerformance.CurrentBalance(Inicial, flows, []).ShouldBe(150_000);
    }

    [Fact]
    public void Saque_reduz_o_saldo_sem_virar_rendimento()
    {
        InvestmentFlow[] flows = [new(D(4, 10), -30_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 70_000)];

        var result = InvestmentPerformance.Period(Inicial, flows, valuations, D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(0);
        result.WithdrawalsCents.ShouldBe(30_000);
        result.Rate.ShouldBe(0m);
    }

    [Fact]
    public void Rendimento_negativo_e_aceito()
    {
        InvestmentMark[] valuations = [new(D(4, 30), 95_000)];

        var result = InvestmentPerformance.Period(Inicial, [], valuations, D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(-5_000);
        result.Rate.ShouldBe(-0.05m);
    }

    [Fact]
    public void Base_zero_mostra_so_o_valor_e_sem_porcentagem()
    {
        var zero = new InvestmentMark(D(3, 31), 0);
        InvestmentFlow[] flows = [new(D(4, 30), 50_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 50_500)];

        var result = InvestmentPerformance.Period(zero, flows, valuations, D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(500);
        result.Rate.ShouldBeNull();
    }

    [Fact]
    public void Base_zero_sem_rendimento_fica_zero_por_cento()
    {
        var zero = new InvestmentMark(D(3, 31), 0);

        var result = InvestmentPerformance.Period(zero, [], [new(D(4, 30), 0)], D(4, 1), D(4, 30));

        result.YieldCents.ShouldBe(0);
        result.Rate.ShouldBe(0m);
    }

    [Fact]
    public void Varios_trechos_encadeiam_a_rentabilidade()
    {
        // 1.000 → 1.010 (1%), aporte de 500 no dia da atualização, depois 1.510 → 1.525,10 (1%).
        InvestmentFlow[] flows = [new(D(4, 30), 50_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 151_000), new(D(5, 31), 152_510)];

        var result = InvestmentPerformance.Period(Inicial, flows, valuations, D(4, 1), D(5, 31));

        // Primeiro trecho: 151.000 − 100.000 − 50.000 = 1.000; segundo: 1.510.
        result.YieldCents.ShouldBe(2_510);
        result.ContributionsCents.ShouldBe(50_000);
        decimal.Round(result.Rate!.Value, 6).ShouldBe(0.0201m); // 1,01 × 1,01 − 1
    }

    [Fact]
    public void Periodo_que_comeca_entre_atualizacoes_usa_a_ultima_ate_a_data()
    {
        InvestmentMark[] valuations = [new(D(4, 30), 101_000), new(D(5, 31), 102_010)];

        // Maio: começa no valor de 30/04 e termina no de 31/05.
        var maio = InvestmentPerformance.Period(Inicial, [], valuations, D(5, 1), D(5, 31));
        maio.StartDate.ShouldBe(D(4, 30));
        maio.YieldCents.ShouldBe(1_010);

        // De 15/05 a 20/05 não há atualização: nenhum rendimento inventado.
        var meio = InvestmentPerformance.Period(Inicial, [], valuations, D(5, 15), D(5, 20));
        meio.StartDate.ShouldBe(D(4, 30));
        meio.EndDate.ShouldBe(D(4, 30));
        meio.YieldCents.ShouldBe(0);
    }

    [Fact]
    public void Movimento_antigo_editado_muda_o_rendimento_do_trecho()
    {
        InvestmentMark[] valuations = [new(D(4, 30), 131_300)];

        var antes = InvestmentPerformance.Period(Inicial, [new(D(4, 10), 30_000)], valuations, D(4, 1), D(4, 30));
        var depois = InvestmentPerformance.Period(Inicial, [new(D(4, 10), 31_000)], valuations, D(4, 1), D(4, 30));

        antes.YieldCents.ShouldBe(1_300);
        depois.YieldCents.ShouldBe(300);
    }

    [Fact]
    public void Saldo_numa_data_soma_os_fluxos_depois_da_ultima_atualizacao()
    {
        InvestmentFlow[] flows = [new(D(4, 10), 50_000), new(D(5, 10), 10_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 151_000)];

        InvestmentPerformance.BalanceAt(Inicial, flows, valuations, D(3, 30)).ShouldBe(0);
        InvestmentPerformance.BalanceAt(Inicial, flows, valuations, D(4, 10)).ShouldBe(150_000);
        InvestmentPerformance.BalanceAt(Inicial, flows, valuations, D(4, 30)).ShouldBe(151_000);
        InvestmentPerformance.BalanceAt(Inicial, flows, valuations, D(5, 10)).ShouldBe(161_000);
        InvestmentPerformance.CurrentBalance(Inicial, flows, valuations).ShouldBe(161_000);
    }

    [Fact]
    public void Serie_tem_o_saldo_e_o_total_aportado_por_data()
    {
        InvestmentFlow[] flows = [new(D(4, 10), 50_000)];
        InvestmentMark[] valuations = [new(D(4, 30), 151_000)];

        var series = InvestmentPerformance.Series(Inicial, flows, valuations);

        series.Select(p => (p.Date, p.BalanceCents, p.InvestedCents)).ShouldBe(
        [
            (D(3, 31), 100_000L, 100_000L),
            (D(4, 10), 150_000L, 150_000L),
            (D(4, 30), 151_000L, 150_000L),
        ]);
    }
}
