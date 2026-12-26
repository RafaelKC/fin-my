using FinMy.Application.Abstractions;
using FinMy.Domain.Cards;
using FinMy.Domain.Categories;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;
using FinMy.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Analysis;

/// <summary>Somas por categoria (painel e visão avançada do mês), agregadas no banco.</summary>
public sealed class AnalysisReader(FinMyDbContext db) : IAnalysisReader
{
    public async Task<IReadOnlyList<CategoryAmountRow>> ReadCategoryAmountsAsync(YearMonth firstMonth, YearMonth lastMonth, CancellationToken cancellationToken)
    {
        var first = firstMonth.FirstDay;
        var last = lastMonth.FirstDay;

        var entries = (await db.Set<Entry>().AsNoTracking()
                .Where(e => e.ReferenceMonth >= first && e.ReferenceMonth <= last)
                .GroupBy(e => new { e.ReferenceMonth, e.Kind, e.CategoryId, e.WalletId })
                .Select(g => new
                {
                    g.Key.ReferenceMonth,
                    g.Key.Kind,
                    g.Key.CategoryId,
                    g.Key.WalletId,
                    Cents = g.Sum(e => e.AmountCents),
                    SettledCents = g.Sum(e => e.Status == EntryStatus.Settled ? e.AmountCents : 0),
                })
                .ToListAsync(cancellationToken))
            .Select(r => new CategoryAmountRow(
                YearMonth.From(r.ReferenceMonth),
                r.Kind == EntryKind.Income ? CategoryKind.Income : CategoryKind.Expense,
                r.CategoryId,
                r.WalletId,
                null,
                r.Cents,
                r.SettledCents));

        // Compras no cartão pela fatura (mês de vencimento); o estorno abate. "Saldo levado" só move saldo entre faturas.
        var purchases = (await db.Set<CardPurchase>().AsNoTracking()
                .Where(p => p.Origin != PurchaseOrigin.CarryOver)
                .Join(
                    db.Set<Invoice>().AsNoTracking().Where(i => i.DueMonth >= first && i.DueMonth <= last),
                    p => p.InvoiceId,
                    i => i.Id,
                    (p, i) => new { p.CategoryId, p.CreditCardId, i.DueMonth, Cents = p.Nature == PurchaseNature.Credit ? -p.AmountCents : p.AmountCents })
                .GroupBy(x => new { x.DueMonth, x.CategoryId, x.CreditCardId })
                .Select(g => new { g.Key.DueMonth, g.Key.CategoryId, g.Key.CreditCardId, Cents = g.Sum(x => x.Cents) })
                .ToListAsync(cancellationToken))
            .Select(r => new CategoryAmountRow(
                YearMonth.From(r.DueMonth), CategoryKind.Expense, r.CategoryId, null, r.CreditCardId, r.Cents, r.Cents));

        return entries.Concat(purchases).ToList();
    }

    public async Task<IReadOnlyList<TopExpenseRow>> ReadTopExpensesAsync(YearMonth month, int limit, CancellationToken cancellationToken)
    {
        var first = month.FirstDay;
        var entries = await db.Set<Entry>().AsNoTracking()
            .Where(e => e.ReferenceMonth == first && e.Kind == EntryKind.Expense)
            .OrderByDescending(e => e.AmountCents).ThenBy(e => e.Id)
            .Take(limit)
            .Select(e => new TopExpenseRow(e.Description, e.AmountCents, e.EntryDate, e.CategoryId, e.WalletId, null))
            .ToListAsync(cancellationToken);

        var purchases = (await db.Set<CardPurchase>().AsNoTracking()
                .Where(p => p.Origin != PurchaseOrigin.CarryOver && p.Nature == PurchaseNature.Debit)
                .Join(db.Set<Invoice>().AsNoTracking().Where(i => i.DueMonth == first), p => p.InvoiceId, i => i.Id, (p, i) => p)
                .OrderByDescending(p => p.AmountCents).ThenBy(p => p.Id)
                .Take(limit)
                .ToListAsync(cancellationToken))
            .Select(p => new TopExpenseRow(p.DisplayDescription, p.AmountCents, p.PurchaseDate, p.CategoryId, null, p.CreditCardId));

        return entries.Concat(purchases).OrderByDescending(r => r.AmountCents).Take(limit).ToList();
    }

}
