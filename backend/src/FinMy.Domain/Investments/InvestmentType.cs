namespace FinMy.Domain.Investments;

/// <summary>Tipo do item de investimento ou reserva (issue #287), só informativo: reserva, renda fixa, ações/fundos ou outro.</summary>
public enum InvestmentType
{
    Reserve,
    FixedIncome,
    StocksFunds,
    Other,
}
