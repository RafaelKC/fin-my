using FinMy.Application.Abstractions;
using FinMy.Domain.Cards;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Persistence;

/// <summary>Itens de crédito do planejamento do Espaço do contexto.</summary>
public sealed class PlannedCardItemStore(FinMyDbContext db) : IPlannedCardItemStore
{
    public async Task<IReadOnlyList<PlannedCardItem>> ListAsync(
        Guid creditCardId, string descriptionNormalized, Guid invoiceId, CancellationToken cancellationToken) =>
        await db.Set<PlannedCardItem>()
            .Where(p => p.CreditCardId == creditCardId && p.InvoiceId == invoiceId && p.DescriptionNormalized == descriptionNormalized)
            .OrderBy(p => p.CreatedAt).ThenBy(p => p.Id)
            .ToListAsync(cancellationToken);

    public void Add(PlannedCardItem item) => db.Add(item);

    public void Remove(PlannedCardItem item) => db.Remove(item);

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);
}
