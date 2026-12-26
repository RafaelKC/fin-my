using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Investments;
using FinMy.Domain.Transfers;
using FinMy.Domain.Wallets;

namespace FinMy.Application.Abstractions;

/// <summary>
/// Aporte ou saque que passou por uma carteira: uma transferência entre a carteira e o item (issue #287).
/// <see cref="Cents"/> é positivo no aporte (entra no item) e negativo no saque.
/// </summary>
public sealed record InvestmentTransferRow(
    Guid Id,
    Guid InvestmentId,
    Guid WalletId,
    long Cents,
    DateOnly Date,
    string Description,
    string? Notes,
    EntryStatus Status,
    Guid? RecurrenceId,
    DateTimeOffset CreatedAt,
    Channel CreatedVia,
    long Version);

/// <summary>Movimento sem carteira ou atualização de valor (<c>investment_movements</c>).</summary>
public sealed record InvestmentMovementRow(
    Guid Id,
    Guid InvestmentId,
    InvestmentMovementKind Kind,
    long AmountCents,
    DateOnly Date,
    string? Notes,
    DateTimeOffset CreatedAt,
    Channel CreatedVia,
    long Version);

/// <summary>Tudo o que mexe no saldo dos itens pedidos.</summary>
public sealed record InvestmentLedger(IReadOnlyList<InvestmentTransferRow> Transfers, IReadOnlyList<InvestmentMovementRow> Movements);

/// <summary>Persistência dos itens de investimento e reservas (issue #287) do Espaço do contexto.</summary>
public interface IInvestmentStore
{
    /// <summary>Item rastreado (inclusive arquivado), ou <c>null</c> se não existe no Espaço ou não é investimento.</summary>
    Task<Wallet?> FindAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Itens do Espaço, por nome; <paramref name="archived"/> nulo = todos.</summary>
    Task<IReadOnlyList<Wallet>> ListAsync(bool? archived, CancellationToken cancellationToken);

    /// <summary>Transferências (não excluídas) e movimentos dos itens.</summary>
    Task<InvestmentLedger> LoadLedgerAsync(IReadOnlyCollection<Guid> investmentIds, CancellationToken cancellationToken);

    /// <summary>Movimento sem carteira ou atualização de valor, rastreado.</summary>
    Task<InvestmentMovement?> FindMovementAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Transferência rastreada.</summary>
    Task<Transfer?> FindTransferAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Alguma linha (mesmo excluída e ainda não expurgada) usa o item?</summary>
    Task<bool> HasActivityAsync(Guid id, CancellationToken cancellationToken);

    long VersionOf(object entity);

    void ExpectVersion(object entity, long version);

    void Add(object entity);

    void Remove(object entity);

    /// <summary>Grava; nome repetido vira <c>wallet.name_taken</c> (409) e versão vencida <c>concurrency_conflict</c>.</summary>
    Task SaveAsync(CancellationToken cancellationToken);

    Task<IWalletTransaction> BeginTransactionAsync(CancellationToken cancellationToken);
}
