using FinMy.Application.Abstractions;
using FinMy.Application.Investments;
using FinMy.Application.Wallets;
using FinMy.Domain.Common;
using FinMy.Domain.Investments;
using FinMy.Domain.Transfers;
using FinMy.Domain.Wallets;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;

namespace FinMy.Infrastructure.Persistence;

/// <summary>Itens de investimento (linhas de <c>wallets</c> com tipo de investimento, issue #287) e o que mexe no saldo deles.</summary>
public sealed class InvestmentStore(FinMyDbContext db) : IInvestmentStore
{
    private const string VersionColumn = "xmin";

    private IQueryable<Wallet> Items => db.Set<Wallet>().Where(w => w.InvestmentType != null);

    public Task<Wallet?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        Items.SingleOrDefaultAsync(w => w.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Wallet>> ListAsync(bool? archived, CancellationToken cancellationToken)
    {
        var query = Items;
        if (archived is { } wanted)
        {
            query = wanted ? query.Where(w => w.ArchivedAt != null) : query.Where(w => w.ArchivedAt == null);
        }

        return await query.OrderBy(w => w.NameNormalized).ThenBy(w => w.Id).ToListAsync(cancellationToken);
    }

    public async Task<InvestmentLedger> LoadLedgerAsync(IReadOnlyCollection<Guid> investmentIds, CancellationToken cancellationToken)
    {
        if (investmentIds.Count == 0)
        {
            return new InvestmentLedger([], []);
        }

        var ids = investmentIds.ToList();
        var transfers = await db.Set<Transfer>().AsNoTracking()
            .Where(t => ids.Contains(t.ToWalletId) || ids.Contains(t.FromWalletId))
            .Select(t => new { Transfer = t, Version = EF.Property<uint>(t, VersionColumn) })
            .ToListAsync(cancellationToken);
        var movements = await db.Set<InvestmentMovement>().AsNoTracking()
            .Where(m => ids.Contains(m.InvestmentId))
            .Select(m => new { Movement = m, Version = EF.Property<uint>(m, VersionColumn) })
            .ToListAsync(cancellationToken);

        var set = ids.ToHashSet();
        return new InvestmentLedger(
            transfers.Select(r =>
            {
                var t = r.Transfer;
                var contribution = set.Contains(t.ToWalletId);
                return new InvestmentTransferRow(
                    t.Id,
                    contribution ? t.ToWalletId : t.FromWalletId,
                    contribution ? t.FromWalletId : t.ToWalletId,
                    contribution ? t.AmountCents : -t.AmountCents,
                    t.TransferDate,
                    t.Description,
                    t.Notes,
                    t.Status,
                    t.RecurrenceId,
                    ToMicroseconds(t.CreatedAt),
                    t.CreatedVia,
                    r.Version);
            }).ToList(),
            movements.Select(r => new InvestmentMovementRow(
                r.Movement.Id, r.Movement.InvestmentId, r.Movement.Kind, r.Movement.AmountCents, r.Movement.MovementDate, r.Movement.Notes,
                ToMicroseconds(r.Movement.CreatedAt), r.Movement.CreatedVia, r.Version)).ToList());
    }

    public Task<InvestmentMovement?> FindMovementAsync(Guid id, CancellationToken cancellationToken) =>
        db.Set<InvestmentMovement>().SingleOrDefaultAsync(m => m.Id == id, cancellationToken);

    public Task<Transfer?> FindTransferAsync(Guid id, CancellationToken cancellationToken) =>
        db.Set<Transfer>().SingleOrDefaultAsync(t => t.Id == id, cancellationToken);

    public async Task<bool> HasActivityAsync(Guid id, CancellationToken cancellationToken) =>
        await db.Set<Transfer>().IgnoreQueryFilters([ModelBuilderExtensions.SoftDeleteFilter])
            .AnyAsync(t => t.FromWalletId == id || t.ToWalletId == id, cancellationToken)
        || await db.Set<InvestmentMovement>().IgnoreQueryFilters([ModelBuilderExtensions.SoftDeleteFilter])
            .AnyAsync(m => m.InvestmentId == id, cancellationToken)
        || await db.Set<Domain.Recurrences.Recurrence>().IgnoreQueryFilters([ModelBuilderExtensions.SoftDeleteFilter])
            .AnyAsync(r => r.InvestmentWalletId == id, cancellationToken);

    public long VersionOf(object entity) => (uint)db.Entry(entity).Property(VersionColumn).CurrentValue!;

    public void ExpectVersion(object entity, long version) =>
        db.Entry(entity).Property(VersionColumn).OriginalValue = (uint)version;

    public void Add(object entity) => db.Add(entity);

    public void Remove(object entity) => db.Remove(entity);

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            db.ChangeTracker.Clear();
            throw new DomainException(InvestmentErrors.ConcurrencyConflict);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new DomainException(WalletErrors.NameTaken);
        }
    }

    public async Task<IWalletTransaction> BeginTransactionAsync(CancellationToken cancellationToken) =>
        new InvestmentTransaction(await db.Database.BeginTransactionAsync(cancellationToken));

    // O PostgreSQL guarda microssegundos: sem truncar, o POST devolveria mais casas do que um GET depois.
    private static DateTimeOffset ToMicroseconds(DateTimeOffset value) => value.AddTicks(-(value.Ticks % 10));

    private sealed class InvestmentTransaction(IDbContextTransaction transaction) : IWalletTransaction
    {
        public Task CommitAsync(CancellationToken cancellationToken) => transaction.CommitAsync(cancellationToken);

        public ValueTask DisposeAsync() => transaction.DisposeAsync();
    }
}
