namespace FinMy.Domain.Cards;

/// <summary>
/// Previsto da fatura com Estimativa (007 FR-010, research R1). Regra pura, com vetor em
/// <c>shared/test-vectors/invoice-forecast.json</c> (e porta no frontend).
/// </summary>
public static class InvoiceForecast
{
    /// <summary>A estimativa só vale enquanto a fatura não fechou: hoje &lt; fechamento (hoje = fechamento já não vale).</summary>
    public static bool EstimateActive(long? estimateCents, DateOnly today, DateOnly closingDate) =>
        estimateCents is not null && today < closingDate;

    /// <summary>
    /// Com estimativa válida: <c>max(total, pago, estimativa, 0)</c>; sem ela, ou depois do fechamento: <c>max(total, pago, 0)</c>
    /// (003 FR-022). Os itens de crédito do planejamento (<paramref name="plannedItemsCents"/>) somam-se ao total até o fechamento:
    /// <c>max(total + itens, pago, estimativa, 0)</c>. O Realizado não muda.
    /// </summary>
    public static long Planned(
        long totalCents, long paidCents, long? estimateCents, DateOnly today, DateOnly closingDate, long plannedItemsCents = 0)
    {
        var withoutForecast = Math.Max(Math.Max(totalCents, paidCents), 0);
        return today < closingDate
            ? Math.Max(withoutForecast, Floor(totalCents, estimateCents, plannedItemsCents))
            : withoutForecast;
    }

    /// <summary>
    /// Piso que a previsão (já filtrada por "ainda vale") dá à fatura: o maior entre a Estimativa e o total mais os itens de
    /// crédito planejados. Os itens são gastos que ainda não viraram compra, por isso somam ao total; a Estimativa é a fatura
    /// inteira, por isso compete com ele.
    /// </summary>
    public static long Floor(long totalCents, long? activeEstimateCents, long activePlannedItemsCents) =>
        Math.Max(activeEstimateCents ?? long.MinValue, totalCents + activePlannedItemsCents);
}
