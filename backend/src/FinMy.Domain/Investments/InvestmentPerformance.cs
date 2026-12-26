namespace FinMy.Domain.Investments;

/// <summary>Aporte (positivo) ou saque (negativo) efetivado num item, com ou sem carteira.</summary>
public sealed record InvestmentFlow(DateOnly Date, long Cents);

/// <summary>Valor conhecido do item numa data: o saldo inicial ou uma atualização de valor.</summary>
public sealed record InvestmentMark(DateOnly Date, long BalanceCents);

/// <summary>
/// Rendimento de um período (issue #287). <see cref="StartDate"/>/<see cref="EndDate"/> são as datas dos valores conhecidos usados
/// ("valor de dd/mm"): a última atualização até o começo e até o fim do período. Vale sempre
/// <c>YieldCents = EndBalanceCents − StartBalanceCents − ContributionsCents + WithdrawalsCents</c>.
/// <see cref="Rate"/> é a rentabilidade (fração: 0,0103 = 1,03%) pelo Dietz modificado encadeado; <c>null</c> quando a base de
/// algum trecho com rendimento é zero ou negativa ("—").
/// </summary>
public sealed record InvestmentPeriodResult(
    DateOnly StartDate,
    long StartBalanceCents,
    DateOnly EndDate,
    long EndBalanceCents,
    long ContributionsCents,
    long WithdrawalsCents,
    long YieldCents,
    decimal? Rate);

/// <summary>Ponto do gráfico do item: o saldo (pelo último valor conhecido mais os fluxos desde então) e o total aportado líquido.</summary>
public sealed record InvestmentSeriesPoint(DateOnly Date, long BalanceCents, long InvestedCents);

/// <summary>
/// Cálculos puros de um item de investimento (issue #287), sem I/O. Regras:
/// <list type="bullet">
/// <item>O saldo inicial vale no começo do dia dele: fluxos da mesma data (ou anteriores) vêm depois dele.</item>
/// <item>Uma atualização de valor vale no fim do dia dela: já inclui os fluxos da mesma data.</item>
/// <item>Saldo numa data = último valor conhecido até ela + fluxos depois dele até a data. Aporte sozinho não rende.</item>
/// <item>Entre dois valores conhecidos (um trecho): <c>rendimento = final − inicial − aportes + saques</c> e
/// <c>r = rendimento / (inicial + Σ fluxo × dias restantes no trecho após o fluxo / dias do trecho)</c>; o período encadeia os
/// trechos: <c>(1 + r1) × (1 + r2) × … − 1</c>.</item>
/// </list>
/// </summary>
public static class InvestmentPerformance
{
    /// <summary>Saldo do item em <paramref name="date"/> (fim do dia). Antes do saldo inicial, 0.</summary>
    public static long BalanceAt(InvestmentMark initial, IReadOnlyCollection<InvestmentFlow> flows, IReadOnlyCollection<InvestmentMark> valuations, DateOnly date)
    {
        ArgumentNullException.ThrowIfNull(initial);
        ArgumentNullException.ThrowIfNull(flows);
        ArgumentNullException.ThrowIfNull(valuations);

        if (date < initial.Date)
        {
            return 0;
        }

        var marks = Marks(initial, valuations);
        var index = LastIndex(marks, m => m.Date <= date);
        var mark = marks[index];
        return mark.BalanceCents + FlowsIn(flows, index == 0 ? null : mark.Date, date).Sum(f => f.Cents);
    }

    /// <summary>Saldo atual: o último valor conhecido mais todos os fluxos efetivados depois dele (qualquer data).</summary>
    public static long CurrentBalance(InvestmentMark initial, IReadOnlyCollection<InvestmentFlow> flows, IReadOnlyCollection<InvestmentMark> valuations) =>
        BalanceAt(initial, flows, valuations, DateOnly.MaxValue);

    /// <summary>
    /// Rendimento entre <paramref name="from"/> e <paramref name="to"/> (inclusivos). Usa a última atualização de valor antes do
    /// começo (ou o saldo inicial) e a última até o fim; sem atualização no período, o rendimento é 0 (não inventa rendimento).
    /// </summary>
    public static InvestmentPeriodResult Period(
        InvestmentMark initial,
        IReadOnlyCollection<InvestmentFlow> flows,
        IReadOnlyCollection<InvestmentMark> valuations,
        DateOnly from,
        DateOnly to)
    {
        ArgumentNullException.ThrowIfNull(initial);
        ArgumentNullException.ThrowIfNull(flows);
        ArgumentNullException.ThrowIfNull(valuations);

        var marks = Marks(initial, valuations);

        // Começo: o valor que já valia ao fim do dia anterior a "from" (o saldo inicial vale no começo do próprio dia).
        var start = Math.Max(LastIndex(marks, m => m.Date < from), 0);

        var end = Math.Max(LastIndex(marks, m => m.Date <= to), start);

        long contributions = 0, withdrawals = 0, yield = 0;
        decimal growth = 1;
        var rateKnown = true;
        for (var i = start; i < end; i++)
        {
            var a = marks[i];
            var b = marks[i + 1];
            var segment = FlowsIn(flows, i == 0 ? null : a.Date, b.Date).ToList();
            var net = segment.Sum(f => f.Cents);
            var segmentYield = b.BalanceCents - a.BalanceCents - net;

            contributions += segment.Where(f => f.Cents > 0).Sum(f => f.Cents);
            withdrawals -= segment.Where(f => f.Cents < 0).Sum(f => f.Cents);
            yield += segmentYield;

            var days = b.Date.DayNumber - a.Date.DayNumber;
            decimal weighted = a.BalanceCents;
            if (days > 0)
            {
                foreach (var f in segment)
                {
                    var flowDate = f.Date < a.Date ? a.Date : f.Date;
                    weighted += f.Cents * (decimal)(b.Date.DayNumber - flowDate.DayNumber) / days;
                }
            }

            if (weighted > 0)
            {
                growth *= 1 + (segmentYield / weighted);
            }
            else if (segmentYield != 0)
            {
                rateKnown = false;
            }
        }

        return new InvestmentPeriodResult(
            marks[start].Date,
            marks[start].BalanceCents,
            marks[end].Date,
            marks[end].BalanceCents,
            contributions,
            withdrawals,
            yield,
            rateKnown ? decimal.Round(growth - 1, 8) : null);
    }

    /// <summary>
    /// Prévia de "Atualizar valor": quanto rendeu desde o último valor conhecido até <paramref name="date"/> se o saldo passar a ser
    /// <paramref name="balanceCents"/> ("Rendeu R$ X desde dd/mm"). Pode ser negativo.
    /// </summary>
    public static (DateOnly Since, long YieldCents) Preview(
        InvestmentMark initial,
        IReadOnlyCollection<InvestmentFlow> flows,
        IReadOnlyCollection<InvestmentMark> valuations,
        DateOnly date,
        long balanceCents)
    {
        ArgumentNullException.ThrowIfNull(initial);
        ArgumentNullException.ThrowIfNull(valuations);

        var marks = Marks(initial, valuations);
        var since = marks[Math.Max(LastIndex(marks, m => m.Date <= date), 0)].Date;
        return (since, balanceCents - BalanceAt(initial, flows, valuations, date));
    }

    /// <summary>Rendimento de cada atualização de valor (diferença para o saldo que o item teria sem ela), na ordem recebida.</summary>
    public static IReadOnlyList<long> ValuationYields(
        InvestmentMark initial, IReadOnlyCollection<InvestmentFlow> flows, IReadOnlyList<InvestmentMark> valuations)
    {
        ArgumentNullException.ThrowIfNull(valuations);

        var ordered = valuations.Select((v, i) => (v, i)).OrderBy(x => x.v.Date).ThenBy(x => x.i).ToList();
        var yields = new long[valuations.Count];
        for (var k = 0; k < ordered.Count; k++)
        {
            var (v, i) = ordered[k];
            var before = ordered.Take(k).Select(x => x.v).ToList();
            yields[i] = v.Date < initial.Date ? 0 : v.BalanceCents - BalanceAt(initial, flows, before, v.Date);
        }

        return yields;
    }

    /// <summary>Pontos do gráfico: um por data com fluxo ou valor conhecido, em ordem.</summary>
    public static IReadOnlyList<InvestmentSeriesPoint> Series(
        InvestmentMark initial, IReadOnlyCollection<InvestmentFlow> flows, IReadOnlyCollection<InvestmentMark> valuations)
    {
        ArgumentNullException.ThrowIfNull(initial);
        ArgumentNullException.ThrowIfNull(flows);
        ArgumentNullException.ThrowIfNull(valuations);

        var dates = flows.Select(f => f.Date < initial.Date ? initial.Date : f.Date)
            .Concat(valuations.Select(v => v.Date))
            .Append(initial.Date)
            .Where(d => d >= initial.Date)
            .Distinct()
            .Order();

        return dates.Select(d => new InvestmentSeriesPoint(
                d,
                BalanceAt(initial, flows, valuations, d),
                initial.BalanceCents + flows.Where(f => f.Date <= d || f.Date < initial.Date).Sum(f => f.Cents)))
            .ToList();
    }

    /// <summary>O saldo inicial seguido das atualizações em ordem de data (as anteriores ao saldo inicial são ignoradas).</summary>
    private static List<InvestmentMark> Marks(InvestmentMark initial, IReadOnlyCollection<InvestmentMark> valuations) =>
        [initial, .. valuations.Where(v => v.Date >= initial.Date).OrderBy(v => v.Date)];

    private static int LastIndex(List<InvestmentMark> marks, Func<InvestmentMark, bool> predicate)
    {
        for (var i = marks.Count - 1; i >= 0; i--)
        {
            if (predicate(marks[i]))
            {
                return i;
            }
        }

        return -1;
    }

    /// <summary>
    /// Fluxos depois do valor conhecido de <paramref name="after"/> até <paramref name="until"/>. Sem <paramref name="after"/>
    /// (o saldo inicial), todos até <paramref name="until"/>, inclusive os de antes do saldo inicial.
    /// </summary>
    private static IEnumerable<InvestmentFlow> FlowsIn(IReadOnlyCollection<InvestmentFlow> flows, DateOnly? after, DateOnly until) =>
        flows.Where(f => f.Date <= until && (after is null || f.Date > after.Value));
}
