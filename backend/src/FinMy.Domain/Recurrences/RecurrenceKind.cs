namespace FinMy.Domain.Recurrences;

/// <summary>O que a recorrência gera todo mês: entrada, saída, compra no cartão (005 FR-001) ou aporte num investimento (issue #287).</summary>
public enum RecurrenceKind
{
    Income,
    Expense,
    CardPurchase,

    /// <summary>Aporte: transferência Prevista da carteira para o item de investimento.</summary>
    InvestmentContribution,
}
