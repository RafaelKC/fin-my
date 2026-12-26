using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Investments;

/// <summary>
/// Movimento de um item de investimento (<c>investment_movements</c>, issue #287) que não passa por carteira: aporte ou saque
/// sem carteira (<see cref="AmountCents"/> &gt; 0) ou atualização de valor (<see cref="AmountCents"/> = saldo informado, ≥ 0).
/// O rendimento nunca é gravado: sai do <see cref="InvestmentPerformance"/>, então editar ou excluir um movimento antigo já
/// recalcula os períodos seguintes.
/// </summary>
public sealed class InvestmentMovement : TenantEntity
{
    // Construtor para o EF Core.
    private InvestmentMovement()
    {
    }

    private InvestmentMovement(Guid investmentId, InvestmentMovementKind kind, Money amount, DateOnly date, string? notes)
    {
        InvestmentId = investmentId;
        Kind = kind;
        Apply(amount, date, notes);
    }

    /// <summary>O item (uma <c>wallet</c> com tipo de investimento).</summary>
    public Guid InvestmentId { get; private set; }

    public InvestmentMovementKind Kind { get; private set; }

    /// <summary>Valor do aporte/saque, ou o saldo informado na atualização de valor.</summary>
    public long AmountCents { get; private set; }

    public DateOnly MovementDate { get; private set; }

    public string? Notes { get; private set; }

    public static InvestmentMovement Create(Guid investmentId, InvestmentMovementKind kind, Money amount, DateOnly date, string? notes) =>
        new(investmentId, kind, amount, date, notes);

    public void Update(Money amount, DateOnly date, string? notes) => Apply(amount, date, notes);

    private void Apply(Money amount, DateOnly date, string? notes)
    {
        if (Kind == InvestmentMovementKind.Valuation)
        {
            if (amount.Cents < 0)
            {
                throw Rules.Invalid("investment.balance_negative", "balance", "O valor atual não pode ser negativo");
            }

            if (amount.Cents > Money.MaxCents)
            {
                throw Rules.AmountError(ValueExpressionErrors.TooLarge, "balance");
            }

            AmountCents = amount.Cents;
        }
        else
        {
            AmountCents = Rules.EntryAmount(amount);
        }

        MovementDate = Rules.Date(date, "date");
        Notes = Rules.OptionalText(notes, Rules.NotesMaxLength, "notes", "notes", "a observação");
    }
}
