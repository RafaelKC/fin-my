using FinMy.Application.Abstractions;
using FinMy.Domain.Cards;
using FinMy.Domain.Entries;
using FinMy.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Settlements;

/// <summary>
/// Liga os gastos (Saídas e compras no cartão com a Tag de acerto) à cobrança que os cobra. As entidades ficam rastreadas
/// no contexto: a gravação da cobrança grava o vínculo junto, numa única transação.
/// </summary>
public sealed class ChargeLinkStore(FinMyDbContext db) : IChargeLinkStore
{
    public async Task<ChargeLinkOutcome> LinkAsync(
        Guid chargeEntryId, Guid tagId, IReadOnlyList<ChargedItemRef> items, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(items);

        if (await LoadAsync(tagId, items, cancellationToken) is not var (expenses, purchases))
        {
            return ChargeLinkOutcome.NotFound;
        }

        var previous = expenses.Select(e => e.ChargedByEntryId).Concat(purchases.Select(p => p.ChargedByEntryId))
            .OfType<Guid>()
            .Distinct()
            .ToList();
        if (previous.Count > 0
            && await db.Set<Entry>().AnyAsync(c => previous.Contains(c.Id) && c.Kind == EntryKind.Income, cancellationToken))
        {
            return ChargeLinkOutcome.AlreadyCharged;
        }

        expenses.ForEach(e => e.MarkCharged(chargeEntryId));
        purchases.ForEach(p => p.MarkCharged(chargeEntryId));
        return ChargeLinkOutcome.Linked;
    }

    public async Task<bool> MarkSettledAsync(Guid tagId, IReadOnlyList<ChargedItemRef> items, bool settled, CancellationToken cancellationToken)
    {
        var loaded = await LoadAsync(tagId, items, cancellationToken);
        if (loaded is not var (expenses, purchases))
        {
            return false;
        }

        expenses.ForEach(e => e.ChangeSettledWithoutCharge(settled));
        purchases.ForEach(p => p.ChangeSettledWithoutCharge(settled));
        await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    /// <summary>Os gastos pedidos (rastreados), ou <c>null</c> se algum faltar, repetir, for de outro tipo ou de outra tag.</summary>
    private async Task<(List<Entry> Expenses, List<CardPurchase> Purchases)?> LoadAsync(
        Guid tagId, IReadOnlyList<ChargedItemRef> items, CancellationToken cancellationToken)
    {
        var expenseIds = items.Where(i => i.Type == "expense").Select(i => i.Id).Distinct().ToList();
        var purchaseIds = items.Where(i => i.Type == "card_purchase").Select(i => i.Id).Distinct().ToList();
        if (expenseIds.Count + purchaseIds.Count != items.Count)
        {
            return null;
        }

        var expenses = await db.Set<Entry>()
            .Where(e => expenseIds.Contains(e.Id) && e.Kind == EntryKind.Expense && e.SettlementTagId == tagId)
            .ToListAsync(cancellationToken);
        var purchases = await db.Set<CardPurchase>()
            .Where(p => purchaseIds.Contains(p.Id) && p.SettlementTagId == tagId)
            .ToListAsync(cancellationToken);
        return expenses.Count == expenseIds.Count && purchases.Count == purchaseIds.Count ? (expenses, purchases) : null;
    }
}
