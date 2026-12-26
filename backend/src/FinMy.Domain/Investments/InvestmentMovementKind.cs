namespace FinMy.Domain.Investments;

/// <summary>
/// Movimento gravado em <c>investment_movements</c> (issue #287). Aporte e saque com carteira são transferências; aqui ficam
/// só os sem carteira (dinheiro que já estava fora do app) e as atualizações de valor.
/// </summary>
public enum InvestmentMovementKind
{
    /// <summary>Aporte sem carteira: soma ao saldo do item.</summary>
    Contribution,

    /// <summary>Saque sem carteira: subtrai do saldo do item.</summary>
    Withdrawal,

    /// <summary>Atualização de valor: o saldo do item passa a ser o informado; a diferença é rendimento.</summary>
    Valuation,
}
