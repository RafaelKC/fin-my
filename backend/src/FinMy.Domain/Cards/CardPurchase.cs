using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Cards;

/// <summary>
/// Compra ou parcela no cartão (<c>card_purchases</c>, 003 FR-008..016). Valor sempre positivo; o sentido vem de
/// <see cref="Nature"/>. Compra e fatura são sempre do mesmo cartão (FK tripla no banco). Crédito (estorno) é sempre à vista.
/// </summary>
public sealed class CardPurchase : TenantEntity
{
    // Construtor para o EF Core.
    private CardPurchase()
    {
    }

    private CardPurchase(
        Guid creditCardId,
        Guid invoiceId,
        string description,
        Money amount,
        PurchaseNature nature,
        DateOnly purchaseDate,
        PurchaseOrigin origin,
        string? notes)
    {
        CreditCardId = creditCardId;
        InvoiceId = invoiceId;
        Nature = nature;
        Origin = origin;
        ChangeDescription(description);
        ChangeAmount(amount);
        ChangeNotes(notes);
        PurchaseDate = Rules.Date(purchaseDate, "purchaseDate");
    }

    public Guid CreditCardId { get; private set; }

    public Guid InvoiceId { get; private set; }

    /// <summary>Descrição base; a exibição acrescenta "k/N" quando é parcela (<see cref="DisplayDescription"/>).</summary>
    public string Description { get; private set; } = string.Empty;

    public string DescriptionNormalized { get; private set; } = string.Empty;

    public long AmountCents { get; private set; }

    public PurchaseNature Nature { get; private set; }

    public DateOnly PurchaseDate { get; private set; }

    public PurchaseOrigin Origin { get; private set; }

    /// <summary>"Conferida" contra a fatura do banco (003 FR-027).</summary>
    public bool Reconciled { get; private set; }

    /// <summary>Compra movida à mão para outra fatura: a mudança de dias do cartão não a redistribui (003 FR-028).</summary>
    public bool ManuallyMoved { get; private set; }

    public string? Notes { get; private set; }

    public Guid? InstallmentPlanId { get; private set; }

    public int? InstallmentNumber { get; private set; }

    public int? InstallmentTotal { get; private set; }

    /// <summary>Mesmo valor nas duas compras do par de "saldo levado" (003 FR-020).</summary>
    public Guid? CarryOverPairId { get; private set; }

    /// <summary>Tag de acerto da compra (no máximo uma, 004 FR-002); a aplicação garante que a tag tem <c>is_settlement</c>.</summary>
    public Guid? SettlementTagId { get; private set; }

    /// <summary>Categoria; nula = a categoria padrão do tipo ("Entrada" ou "Saída").</summary>
    public Guid? CategoryId { get; private set; }

    public void ChangeCategory(Guid? categoryId) => CategoryId = categoryId;

    /// <summary>Mesmo valor nas partes de uma divisão (004 FR-014).</summary>
    public Guid? SplitGroupId { get; private set; }

    /// <summary>Recorrência de origem (005); nula em compras comuns.</summary>
    public Guid? RecurrenceId { get; private set; }

    /// <summary>Mês da ocorrência na recorrência (dia 1); nulo se <see cref="RecurrenceId"/> é nulo.</summary>
    public DateOnly? RecurrenceMonth { get; private set; }

    /// <summary>Ocorrência alterada à mão (005 FR-005): a recorrência não a sobrescreve.</summary>
    public bool RecurrenceModified { get; private set; }

    public Money Amount => new(AmountCents);

    /// <summary>Marca como "alterada" uma ocorrência de recorrência (005 FR-005); sem efeito em compras comuns.</summary>
    public void MarkRecurrenceModified()
    {
        if (RecurrenceId is not null)
        {
            RecurrenceModified = true;
        }
    }

    /// <summary>Desfaz o vínculo com a recorrência: a compra vira manual, como as demais compras comuns (005 FR-007).</summary>
    public void UnlinkFromRecurrence()
    {
        Origin = PurchaseOrigin.Manual; // o CHECK liga origin = 'recurrence' a recurrence_id
        RecurrenceId = null;
        RecurrenceMonth = null;
        RecurrenceModified = false;
    }

    /// <summary>
    /// Valores cuja mudança torna a ocorrência "alterada" (005 research R3): tudo menos "conferida" (e as tags, que quem
    /// chama compara).
    /// </summary>
    public (string Description, long AmountCents, PurchaseNature Nature, DateOnly Date, string? Notes, Guid CreditCardId, Guid InvoiceId, Guid? SettlementTagId) RecurrenceContent =>
        (Description, AmountCents, Nature, PurchaseDate, Notes, CreditCardId, InvoiceId, SettlementTagId);

    /// <summary>Compra à vista, débito, gerada por uma recorrência (005 research R2).</summary>
    public static CardPurchase CreateFromRecurrence(
        Guid creditCardId,
        Guid invoiceId,
        string description,
        Money amount,
        DateOnly purchaseDate,
        Guid recurrenceId,
        YearMonth month) =>
        new(creditCardId, invoiceId, description, amount, PurchaseNature.Debit, purchaseDate, PurchaseOrigin.Recurrence, null)
        {
            RecurrenceId = recurrenceId,
            RecurrenceMonth = month.FirstDay,
        };

    /// <summary>
    /// Torna a compra a ocorrência de <paramref name="month"/> de uma recorrência criada a partir dela (005 research R5); a
    /// origem passa a <c>recurrence</c> (o CHECK liga os dois). Só compra à vista, débito e manual (<see cref="IsRecurrenceEligible"/>).
    /// </summary>
    public void LinkToRecurrence(Guid recurrenceId, YearMonth month)
    {
        Origin = PurchaseOrigin.Recurrence;
        RecurrenceId = recurrenceId;
        RecurrenceMonth = month.FirstDay;
    }

    /// <summary>Pode virar a primeira ocorrência de uma recorrência: compra manual, à vista, de débito, fora de qualquer recorrência (005 research R5).</summary>
    public bool IsRecurrenceEligible =>
        Origin == PurchaseOrigin.Manual && Nature == PurchaseNature.Debit && InstallmentPlanId is null && RecurrenceId is null;

    /// <summary>Descrição exibida: base + " k/N" quando é parcela.</summary>
    public string DisplayDescription =>
        InstallmentNumber is { } k && InstallmentTotal is { } n ? $"{Description} {k}/{n}" : Description;

    /// <summary>Compra à vista lançada à mão (débito ou crédito/estorno).</summary>
    public static CardPurchase CreateManual(
        Guid creditCardId,
        Guid invoiceId,
        string description,
        Money amount,
        PurchaseNature nature,
        DateOnly purchaseDate,
        string? notes) =>
        new(creditCardId, invoiceId, description, amount, nature, purchaseDate, PurchaseOrigin.Manual, notes);

    /// <summary>Parcela <paramref name="number"/> de <paramref name="total"/> de um plano; sempre débito.</summary>
    public static CardPurchase CreateInstallment(
        Guid creditCardId,
        Guid invoiceId,
        InstallmentPlan plan,
        int number,
        Money amount,
        string? notes)
    {
        if (number < 1 || number > plan.InstallmentTotal)
        {
            throw Rules.Invalid("installment.number_invalid", "installmentNumber", "O número da parcela deve ficar entre 1 e o total de parcelas");
        }

        return new CardPurchase(
            creditCardId, invoiceId, plan.Description, amount, PurchaseNature.Debit, plan.PurchaseDate, PurchaseOrigin.Installment, notes)
        {
            InstallmentPlanId = plan.Id,
            InstallmentNumber = number,
            InstallmentTotal = plan.InstallmentTotal,
        };
    }

    /// <summary>Uma das duas compras do par de "saldo levado" (débito na fatura nova, crédito na antiga — FR-020).</summary>
    public static CardPurchase CreateCarryOver(
        Guid creditCardId,
        Guid invoiceId,
        string description,
        Money amount,
        PurchaseNature nature,
        DateOnly purchaseDate,
        Guid pairId) =>
        new(creditCardId, invoiceId, description, amount, nature, purchaseDate, PurchaseOrigin.CarryOver, null)
        {
            CarryOverPairId = pairId,
        };

    public void ChangeDescription(string description)
    {
        Description = Rules.RequiredText(description, Rules.DescriptionMaxLength, "description", "description", "a descrição");
        DescriptionNormalized = TextNormalizer.Normalize(Description);
    }

    public void ChangeAmount(Money amount) => AmountCents = Rules.EntryAmount(amount);

    /// <summary>Débito ou crédito. Parcela é sempre débito: estorno é à vista (003 FR-009, research R6).</summary>
    public void ChangeNature(PurchaseNature nature)
    {
        if (nature == PurchaseNature.Credit && InstallmentPlanId is not null)
        {
            throw Rules.Invalid("card_purchase.credit_must_be_single", "nature", "Estorno ou crédito não pode ser parcelado");
        }

        Nature = nature;
    }

    public void ChangeDate(DateOnly purchaseDate) => PurchaseDate = Rules.Date(purchaseDate, "purchaseDate");

    /// <summary>
    /// Passa a compra para outro cartão e fatura (FR-015). A FK tripla garante que a fatura é do cartão; a marca de
    /// "movida à mão" não muda.
    /// </summary>
    public void Reassign(Guid creditCardId, Guid invoiceId)
    {
        CreditCardId = creditCardId;
        InvoiceId = invoiceId;
    }

    public void ChangeNotes(string? notes) =>
        Notes = Rules.OptionalText(notes, Rules.NotesMaxLength, "notes", "notes", "a observação");

    public void ChangeSettlementTag(Guid? tagId) => SettlementTagId = tagId;

    /// <summary>Cobrança (Entrada com a mesma Tag de acerto) que já cobrou esta compra; só vale enquanto a cobrança existir.</summary>
    public Guid? ChargedByEntryId { get; private set; }

    public void MarkCharged(Guid chargeEntryId) => ChargedByEntryId = chargeEntryId;

    /// <summary>
    /// "Já acertado": a pessoa já pagou esta compra por fora (ex.: antes de o app ser usado), sem cobrança lançada. Sai dos
    /// pendentes do "Gerar cobrança" sem mexer em nenhum número.
    /// </summary>
    public bool SettledWithoutCharge { get; private set; }

    public void ChangeSettledWithoutCharge(bool settled) => SettledWithoutCharge = settled;

    public void ChangeSplitGroup(Guid? splitGroupId) => SplitGroupId = splitGroupId;

    public void ChangeReconciled(bool reconciled) => Reconciled = reconciled;

    /// <summary>Move para outra fatura do mesmo cartão e marca como movida à mão (FR-028).</summary>
    public void MoveToInvoice(Guid invoiceId)
    {
        InvoiceId = invoiceId;
        ManuallyMoved = true;
    }

    /// <summary>Redistribuição automática pela mudança de dias do cartão (research R3): não marca como movida à mão.</summary>
    public void Redistribute(Guid invoiceId) => InvoiceId = invoiceId;
}
