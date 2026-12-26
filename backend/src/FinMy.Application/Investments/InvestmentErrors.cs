using FinMy.Domain.Common;

namespace FinMy.Application.Investments;

/// <summary>Erros estáveis de <c>/investments</c> (issue #287).</summary>
public static class InvestmentErrors
{
    public static readonly DomainError NotFound = new("not_found", "Não encontramos o investimento.", DomainErrorKind.NotFound);

    public static readonly DomainError MovementNotFound = new("not_found", "Não encontramos o movimento.", DomainErrorKind.NotFound);

    public static readonly DomainError WalletNotFound = new("not_found", "Não encontramos a carteira.", DomainErrorKind.NotFound);

    public static readonly DomainError ConcurrencyConflict = new(
        "concurrency_conflict", "Este item foi alterado em outro aparelho. Recarregue.", DomainErrorKind.Conflict);

    public static readonly DomainError HasActivityArchiveInstead = new(
        "investment.has_movements_archive_instead", "Este investimento tem movimentos. Você pode arquivá-lo.", DomainErrorKind.Conflict);

    public static readonly DomainError Archived = Field(
        "investment.archived", "investmentId", "Este investimento está arquivado. Desarquive-o antes de movimentar.");

    public static readonly DomainError WalletArchived = Field("wallet.archived", "walletId", "Esta carteira está arquivada. Escolha outra.");

    public static readonly DomainError PlannedNeedsWallet = Field(
        "investment.planned_needs_wallet", "status", "Aporte ou saque previsto precisa de uma carteira");

    public static readonly DomainError StatusOnlyForTransfers = Field(
        "investment.status_needs_wallet", "status", "Só aporte ou saque com carteira pode ficar previsto");

    public static readonly DomainError WalletChangeNotAllowed = Field(
        "investment.wallet_change_not_allowed", "walletId", "Um movimento sem carteira não passa a ter carteira (nem o contrário): exclua e lance de novo");

    public static readonly DomainError InvalidPeriod = Field("investment.period_invalid", "from", "A data inicial deve ser igual ou antes da final");

    public static readonly DomainError EntryNotExpense = Field("investment.entry_not_expense", "entryId", "Só uma Saída pode virar aporte");

    public static readonly DomainError EntryNotFound = new("not_found", "Não encontramos o lançamento.", DomainErrorKind.NotFound);

    public static readonly DomainError RecurrenceNotFound = new("not_found", "Não encontramos a recorrência.", DomainErrorKind.NotFound);

    public static DomainError Field(string code, string field, string message) =>
        new(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] });
}
