using System.Text.RegularExpressions;
using FinMy.Domain.Common;
using FinMy.Domain.Investments;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Wallets;

/// <summary>
/// Carteira (<c>wallets</c>, 002 FR-001..004): onde o dinheiro está. Nome único no Espaço sem diferenciar
/// maiúsculas/minúsculas e acentos (garantido por índice sobre <see cref="NameNormalized"/>).
/// Quem controla "exatamente uma principal" é a aplicação (research R6); aqui só valem as regras da própria linha.
/// </summary>
public sealed partial class Wallet : TenantEntity, IArchivable
{
    public const int NameMaxLength = 40;

    // Construtor para o EF Core.
    private Wallet()
    {
    }

    private Wallet(string name, WalletType type, string color, long initialBalanceCents, DateOnly initialBalanceDate, bool isPrimary)
    {
        SetName(name);
        Type = type;
        SetColor(color);
        SetInitialBalance(initialBalanceCents, initialBalanceDate);
        IsPrimary = isPrimary;
    }

    public string Name { get; private set; } = string.Empty;

    public string NameNormalized { get; private set; } = string.Empty;

    public WalletType Type { get; private set; }

    /// <summary>Cor no formato <c>#RRGGBB</c>.</summary>
    public string Color { get; private set; } = string.Empty;

    /// <summary>Banco da instituição (código COMPE, 3 dígitos) para mostrar o logo; opcional.</summary>
    public string? Bank { get; private set; }

    public void ChangeBank(string? bank) => Bank = BankCode.Normalize(bank);

    /// <summary>
    /// Fora do saldo total (ex.: VR/VA): a carteira mantém saldo e lançamentos, mas não entra no total do painel, do widget e
    /// do resumo do mês sem filtro de carteiras.
    /// </summary>
    public bool ExcludeFromTotal { get; private set; }

    public void ChangeExcludeFromTotal(bool exclude) => ExcludeFromTotal = exclude || IsInvestment;

    /// <summary>
    /// Tipo de investimento (issue #287). Preenchido = a carteira é um item de "Investimentos e reservas": nunca entra no saldo
    /// total, não aparece entre as carteiras comuns e só recebe aporte, saque e atualização de valor.
    /// </summary>
    public InvestmentType? InvestmentType { get; private set; }

    public bool IsInvestment => InvestmentType is not null;

    /// <summary>Meta opcional do item, em centavos.</summary>
    public long? GoalCents { get; private set; }

    /// <summary>Data opcional da meta.</summary>
    public DateOnly? GoalDate { get; private set; }

    /// <summary>Cria um item de investimento ou reserva: fora do total e nunca principal.</summary>
    public static Wallet CreateInvestment(string name, InvestmentType type, string color, Money initialBalance, DateOnly initialBalanceDate)
    {
        if (initialBalance.Cents < 0)
        {
            throw Rules.Invalid("investment.balance_negative", "initialBalance", "O saldo inicial não pode ser negativo");
        }

        var wallet = new Wallet(name, WalletType.Other, color, initialBalance.Cents, initialBalanceDate, isPrimary: false)
        {
            InvestmentType = type,
            ExcludeFromTotal = true,
        };
        return wallet;
    }

    public void ChangeInvestmentType(InvestmentType type)
    {
        if (!IsInvestment)
        {
            throw Rules.Invalid("investment.not_found", "investmentType", "Esta carteira não é um investimento");
        }

        InvestmentType = type;
    }

    /// <summary>Meta: valor maior que zero (ou nenhum) e data opcional; sem valor, a data é apagada.</summary>
    public void ChangeGoal(Money? amount, DateOnly? date)
    {
        if (amount is { } goal)
        {
            GoalCents = Rules.EntryAmount(goal, "goalAmount");
            GoalDate = date is { } d ? Rules.Date(d, "goalDate") : null;
        }
        else
        {
            GoalCents = null;
            GoalDate = null;
        }
    }

    /// <summary>Saldo inicial em centavos, de qualquer sinal (exceção à RT-02), no máximo R$ 9.999.999,99 em módulo.</summary>
    public long InitialBalanceCents { get; private set; }

    public DateOnly InitialBalanceDate { get; private set; }

    public bool IsPrimary { get; private set; }

    public DateTimeOffset? ArchivedAt { get; private set; }

    public bool IsArchived => ArchivedAt is not null;

    public Money InitialBalance => new(InitialBalanceCents);

    public static Wallet Create(
        string name,
        WalletType type,
        string color,
        Money initialBalance,
        DateOnly initialBalanceDate,
        bool isPrimary = false) =>
        new(name, type, color, initialBalance.Cents, initialBalanceDate, isPrimary);

    public void Rename(string name) => SetName(name);

    public void ChangeType(WalletType type) => Type = type;

    public void ChangeColor(string color) => SetColor(color);

    public void ChangeInitialBalance(Money balance, DateOnly date) => SetInitialBalance(balance.Cents, date);

    /// <summary>Arquiva a carteira. A principal não pode ser arquivada: troque a principal antes (research R6).</summary>
    public void Archive(DateTimeOffset now)
    {
        if (IsPrimary)
        {
            throw Rules.Invalid("wallet.new_primary_required", "newPrimaryWalletId", "Escolha outra carteira principal antes de arquivar esta");
        }

        ArchivedAt ??= now;
    }

    public void Unarchive() => ArchivedAt = null;

    /// <summary>Marca como principal; só carteiras ativas podem ser principais.</summary>
    public void MarkPrimary()
    {
        if (IsInvestment)
        {
            throw Rules.Invalid("wallet.investment_not_primary", "walletId", "Um investimento não pode ser a carteira principal");
        }

        if (IsArchived)
        {
            throw Rules.Invalid("wallet.archived", "walletId", "Uma carteira arquivada não pode ser a principal");
        }

        IsPrimary = true;
    }

    public void UnmarkPrimary() => IsPrimary = false;

    private void SetName(string name)
    {
        Name = Rules.RequiredText(name, NameMaxLength, "name", "wallet.name", "o nome da carteira");
        NameNormalized = TextNormalizer.Normalize(Name);
    }

    private void SetColor(string color)
    {
        if (color is null || !ColorPattern().IsMatch(color))
        {
            throw Rules.Invalid("wallet.color_invalid", "color", "Cor inválida. Use o formato #RRGGBB");
        }

        Color = color;
    }

    private void SetInitialBalance(long cents, DateOnly date)
    {
        if (Math.Abs(cents) > Money.MaxCents)
        {
            throw Rules.AmountError(ValueExpressionErrors.TooLarge, "initialBalance");
        }

        InitialBalanceCents = cents;
        InitialBalanceDate = Rules.Date(date, "initialBalanceDate");
    }

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex ColorPattern();
}
