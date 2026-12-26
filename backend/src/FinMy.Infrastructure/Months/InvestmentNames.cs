using FinMy.Application.Months;
using FinMy.Domain.Wallets;
using FinMy.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Months;

/// <summary>Marca as transferências que são aporte ou saque de um investimento (issue #287) com o id e o nome do item.</summary>
internal static class InvestmentNames
{
    public static async Task<List<MonthTransferItem>> AttachAsync(FinMyDbContext db, List<MonthTransferItem> items, CancellationToken cancellationToken)
    {
        if (items.Count == 0)
        {
            return items;
        }

        var ids = items.SelectMany(t => new[] { t.FromWalletId, t.ToWalletId }).Distinct().ToList();
        var investments = await db.Set<Wallet>().AsNoTracking()
            .Where(w => ids.Contains(w.Id) && w.InvestmentType != null)
            .ToDictionaryAsync(w => w.Id, w => w.Name, cancellationToken);
        if (investments.Count == 0)
        {
            return items;
        }

        return items.Select(t =>
            investments.TryGetValue(t.ToWalletId, out var to) ? t with { InvestmentId = t.ToWalletId, InvestmentName = to }
            : investments.TryGetValue(t.FromWalletId, out var from) ? t with { InvestmentId = t.FromWalletId, InvestmentName = from }
            : t).ToList();
    }
}
