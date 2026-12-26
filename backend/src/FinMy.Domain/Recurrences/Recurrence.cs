using FinMy.Domain.Calendar;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Recurrences;

/// <summary>
/// Recorrência (<c>recurrences</c>, 005): modelo mensal que gera Entradas, Saídas ou compras no cartão à vista.
/// Guarda a regra; as ocorrências são lançamentos comuns ligados a ela.
/// </summary>
public sealed class Recurrence : TenantEntity
{
    public const int MaxOccurrenceLimit = 360;

    // Construtor para o EF Core.
    private Recurrence()
    {
    }

    private Recurrence(
        RecurrenceKind kind,
        string description,
        Money amount,
        int dayOfMonth,
        Guid? walletId,
        Guid? creditCardId,
        Guid? settlementTagId,
        YearMonth startMonth,
        RecurrenceEndType endType,
        YearMonth? endMonth,
        int? occurrenceLimit,
        ReferenceMonthRule? referenceMonthRule,
        DayRule dayRule,
        Guid? investmentWalletId)
    {
        Kind = kind;
        StartMonth = Rules.Date(startMonth.FirstDay, "startMonth");
        Configure(description, amount, dayOfMonth, walletId, creditCardId, settlementTagId, endType, endMonth, occurrenceLimit, referenceMonthRule, dayRule, investmentWalletId);
    }

    public RecurrenceKind Kind { get; private set; }

    public string Description { get; private set; } = string.Empty;

    public string DescriptionNormalized { get; private set; } = string.Empty;

    public long AmountCents { get; private set; }

    /// <summary>
    /// Número da regra de dia: o dia de 1 a 31 (dia fixo; mês mais curto usa o último dia, RT-03), o N do N-ésimo dia útil, ou 31
    /// nas regras de último dia.
    /// </summary>
    public int DayOfMonth { get; private set; }

    /// <summary>Como achar o dia em cada mês (dia fixo, último dia, último dia útil ou N-ésimo dia útil).</summary>
    public DayRule DayRule { get; private set; }

    public MonthDay Day => new(DayRule, DayOfMonth);

    /// <summary>Carteira das entradas/saídas; nula para compra no cartão.</summary>
    public Guid? WalletId { get; private set; }

    /// <summary>Cartão das compras; nulo para entrada/saída.</summary>
    public Guid? CreditCardId { get; private set; }

    public Guid? SettlementTagId { get; private set; }

    /// <summary>Item de investimento que recebe o aporte (só em <see cref="RecurrenceKind.InvestmentContribution"/>).</summary>
    public Guid? InvestmentWalletId { get; private set; }

    public bool IsContribution => Kind == RecurrenceKind.InvestmentContribution;

    /// <summary>Categoria; nula = a categoria padrão do tipo ("Entrada" ou "Saída").</summary>
    public Guid? CategoryId { get; private set; }

    public void ChangeCategory(Guid? categoryId) => CategoryId = categoryId;

    /// <summary>Primeiro mês (dia 1).</summary>
    public DateOnly StartMonth { get; private set; }

    public RecurrenceEndType EndType { get; private set; }

    /// <summary>Último mês gerado (dia 1); obrigatório quando há término. Em <c>after_count</c> é derivado do limite.</summary>
    public DateOnly? EndMonth { get; private set; }

    public int? OccurrenceLimit { get; private set; }

    /// <summary>Nula para compra no cartão (a fatura vem do ciclo do cartão).</summary>
    public ReferenceMonthRule? ReferenceMonthRule { get; private set; }

    /// <summary>Último mês já gerado; o gerador só cria meses posteriores (005 FR-008).</summary>
    public DateOnly? GeneratedUntilMonth { get; private set; }

    public Money Amount => new(AmountCents);

    public YearMonth StartYearMonth => YearMonth.From(StartMonth);

    public YearMonth? EndYearMonth => EndMonth is { } m ? YearMonth.From(m) : null;

    public YearMonth? GeneratedUntil => GeneratedUntilMonth is { } m ? YearMonth.From(m) : null;

    public static Recurrence Create(
        RecurrenceKind kind,
        string description,
        Money amount,
        int dayOfMonth,
        Guid? walletId,
        Guid? creditCardId,
        Guid? settlementTagId,
        YearMonth startMonth,
        RecurrenceEndType endType,
        YearMonth? endMonth,
        int? occurrenceLimit,
        ReferenceMonthRule? referenceMonthRule,
        DayRule dayRule = DayRule.Fixed,
        Guid? investmentWalletId = null) =>
        new(kind, description, amount, dayOfMonth, walletId, creditCardId, settlementTagId, startMonth, endType, endMonth, occurrenceLimit, referenceMonthRule, dayRule, investmentWalletId);

    /// <summary>
    /// Atualiza o modelo (005 FR-006). O mês inicial não muda (o tipo muda à parte, em <see cref="ChangeKind"/>); quem chama
    /// aplica as mudanças às ocorrências elegíveis.
    /// </summary>
    public void ChangeFrom(
        string description,
        Money amount,
        int dayOfMonth,
        Guid? walletId,
        Guid? creditCardId,
        Guid? settlementTagId,
        RecurrenceEndType endType,
        YearMonth? endMonth,
        int? occurrenceLimit,
        ReferenceMonthRule? referenceMonthRule,
        DayRule dayRule = DayRule.Fixed,
        Guid? investmentWalletId = null) =>
        Configure(description, amount, dayOfMonth, walletId, creditCardId, settlementTagId, endType, endMonth, occurrenceLimit, referenceMonthRule, dayRule, investmentWalletId);

    /// <summary>
    /// Troca Entrada ↔ Saída. Entre lançamento na carteira e compra no cartão as ocorrências são de outra espécie: não muda no
    /// lugar (<c>recurrence.kind_immutable</c>); quem chama encerra esta e cria outra.
    /// </summary>
    public void ChangeKind(RecurrenceKind kind)
    {
        if (kind == Kind)
        {
            return;
        }

        if (kind == RecurrenceKind.CardPurchase || Kind == RecurrenceKind.CardPurchase)
        {
            throw Rules.Invalid(
                "recurrence.kind_immutable", "kind", "Entrada ou saída não vira compra no cartão (nem o contrário): encerre esta e crie outra");
        }

        if (kind == RecurrenceKind.InvestmentContribution || Kind == RecurrenceKind.InvestmentContribution)
        {
            throw Rules.Invalid(
                "recurrence.kind_immutable", "kind", "Para virar aporte, use \"Converter em aporte\" no investimento");
        }

        Kind = kind;
    }

    /// <summary>
    /// Converte uma recorrência de Saída em aporte no item (issue #287); quem chama converte as ocorrências. Tags e categoria
    /// deixam de valer (aporte não é gasto).
    /// </summary>
    public void ConvertToContribution(Guid investmentWalletId)
    {
        if (Kind != RecurrenceKind.Expense)
        {
            throw Rules.Invalid("recurrence.not_expense", "recurrenceId", "Só uma recorrência de Saída pode virar aporte");
        }

        if (WalletId == investmentWalletId)
        {
            throw Rules.Invalid("recurrence.same_wallet", "investmentId", "Escolha um investimento diferente da carteira");
        }

        Kind = RecurrenceKind.InvestmentContribution;
        InvestmentWalletId = investmentWalletId;
        SettlementTagId = null;
        CategoryId = null;
        ReferenceMonthRule = null;
    }

    /// <summary>Encerra a recorrência: o último mês gerado passa a ser <c>fromMonth − 1</c> (005 FR-007).</summary>
    public void End(YearMonth fromMonth)
    {
        if (fromMonth <= StartYearMonth)
        {
            throw Rules.Invalid("recurrence.end_before_start", "fromMonth", "O encerramento deve ser depois do mês inicial");
        }

        EndType = RecurrenceEndType.UntilMonth;
        EndMonth = Rules.Date(fromMonth.Previous().FirstDay, "endMonth");
        OccurrenceLimit = null;
    }

    /// <summary>Registra o último mês gerado; nunca retrocede.</summary>
    public void AdvanceGeneratedUntil(YearMonth month)
    {
        if (GeneratedUntil is { } current && month <= current)
        {
            return;
        }

        GeneratedUntilMonth = month.FirstDay;
    }

    private void Configure(
        string description,
        Money amount,
        int dayOfMonth,
        Guid? walletId,
        Guid? creditCardId,
        Guid? settlementTagId,
        RecurrenceEndType endType,
        YearMonth? endMonth,
        int? occurrenceLimit,
        ReferenceMonthRule? referenceMonthRule,
        DayRule dayRule,
        Guid? investmentWalletId)
    {
        var text = Rules.RequiredText(description, Rules.DescriptionMaxLength, "description", "description", "a descrição");
        var cents = Rules.EntryAmount(amount);

        var day = MonthDay.Create(dayRule, dayOfMonth, "recurrence.day_invalid", "dayOfMonth");

        var isCard = Kind == RecurrenceKind.CardPurchase;
        if (IsContribution)
        {
            if (walletId is null)
            {
                throw Rules.Invalid("recurrence.wallet_required", "walletId", "Informe a carteira de onde sai o aporte");
            }

            if (investmentWalletId is null)
            {
                throw Rules.Invalid("recurrence.investment_required", "investmentId", "Informe o investimento");
            }

            if (investmentWalletId == walletId)
            {
                throw Rules.Invalid("recurrence.same_wallet", "investmentId", "Escolha um investimento diferente da carteira");
            }

            if (creditCardId is not null)
            {
                throw Rules.Invalid("recurrence.card_not_allowed", "creditCardId", "Aporte não tem cartão");
            }

            if (settlementTagId is not null)
            {
                throw Rules.Invalid("recurrence.tag_not_allowed", "tagIds", "Aporte não tem tag de acerto");
            }

            referenceMonthRule = null;
        }
        else if (investmentWalletId is not null)
        {
            throw Rules.Invalid("recurrence.investment_not_allowed", "investmentId", "Só aporte tem investimento");
        }
        else if (isCard)
        {
            if (creditCardId is null)
            {
                throw Rules.Invalid("recurrence.card_required", "creditCardId", "Informe o cartão");
            }

            if (walletId is not null)
            {
                throw Rules.Invalid("recurrence.wallet_not_allowed", "walletId", "Compra no cartão não tem carteira");
            }

            if (referenceMonthRule is not null)
            {
                throw Rules.Invalid("recurrence.reference_rule_not_allowed", "referenceMonthRule", "Compra no cartão não tem regra de mês de referência");
            }
        }
        else
        {
            if (walletId is null)
            {
                throw Rules.Invalid("recurrence.wallet_required", "walletId", "Informe a carteira");
            }

            if (creditCardId is not null)
            {
                throw Rules.Invalid("recurrence.card_not_allowed", "creditCardId", "Entrada ou saída não tem cartão");
            }

            if (referenceMonthRule is null)
            {
                throw Rules.Invalid("recurrence.reference_rule_required", "referenceMonthRule", "Informe o mês de referência");
            }
        }

        var (resolvedEnd, resolvedLimit) = ResolveEnd(endType, endMonth, occurrenceLimit);

        Description = text;
        DescriptionNormalized = TextNormalizer.Normalize(text);
        AmountCents = cents;
        DayOfMonth = day.Day;
        DayRule = day.Rule;
        WalletId = walletId;
        CreditCardId = creditCardId;
        SettlementTagId = settlementTagId;
        EndType = endType;
        EndMonth = resolvedEnd;
        OccurrenceLimit = resolvedLimit;
        ReferenceMonthRule = referenceMonthRule;
        InvestmentWalletId = investmentWalletId;
    }

    private (DateOnly? EndMonth, int? Limit) ResolveEnd(RecurrenceEndType endType, YearMonth? endMonth, int? limit)
    {
        switch (endType)
        {
            case RecurrenceEndType.None:
                return (null, null);

            case RecurrenceEndType.UntilMonth:
                if (endMonth is not { } until)
                {
                    throw Rules.Invalid("recurrence.end_month_required", "endMonth", "Informe o mês final");
                }

                if (until < StartYearMonth)
                {
                    throw Rules.Invalid("recurrence.end_before_start", "endMonth", "O mês final deve ser igual ou depois do mês inicial");
                }

                return (Rules.Date(until.FirstDay, "endMonth"), null);

            case RecurrenceEndType.AfterCount:
                if (limit is null or < 1 or > MaxOccurrenceLimit)
                {
                    throw Rules.Invalid("recurrence.limit_invalid", "occurrenceLimit", $"O número de ocorrências deve ficar entre 1 e {MaxOccurrenceLimit}");
                }

                return (Rules.Date(StartYearMonth.AddMonths(limit.Value - 1).FirstDay, "endMonth"), limit);

            default:
                throw new ArgumentOutOfRangeException(nameof(endType));
        }
    }
}
