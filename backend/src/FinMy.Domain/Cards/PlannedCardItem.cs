using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Cards;

/// <summary>
/// Item de crédito do planejamento (<c>planned_card_items</c>): um gasto previsto num cartão, na fatura de um mês de
/// vencimento. Não é compra: não entra em Total, Restante, limite, acertos nem saldos; só no Previsto da fatura, somado ao
/// total até o fechamento (<see cref="InvoiceForecast"/>). Item e fatura são sempre do mesmo cartão (FK tripla no banco).
/// </summary>
public sealed class PlannedCardItem : TenantEntity
{
    // Construtor para o EF Core.
    private PlannedCardItem()
    {
    }

    private PlannedCardItem(Guid creditCardId, Guid invoiceId, string description, Money amount)
    {
        CreditCardId = creditCardId;
        InvoiceId = invoiceId;
        Description = Rules.RequiredText(description, Rules.DescriptionMaxLength, "description", "description", "a descrição");
        DescriptionNormalized = TextNormalizer.Normalize(Description);
        ChangeAmount(amount);
    }

    public Guid CreditCardId { get; private set; }

    /// <summary>Fatura (cartão + mês de vencimento) em que o gasto é previsto.</summary>
    public Guid InvoiceId { get; private set; }

    public string Description { get; private set; } = string.Empty;

    /// <summary>Com o cartão, identifica a linha do planejamento (como a descrição normalizada dos lançamentos).</summary>
    public string DescriptionNormalized { get; private set; } = string.Empty;

    public long AmountCents { get; private set; }

    public static PlannedCardItem Create(Guid creditCardId, Guid invoiceId, string description, Money amount) =>
        new(creditCardId, invoiceId, description, amount);

    public void ChangeAmount(Money amount) => AmountCents = Rules.EntryAmount(amount);
}
