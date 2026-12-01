using FinMy.Application.Abstractions;
using FinMy.Application.Cards;
using FinMy.Domain.Cards;
using FinMy.Domain.Categories;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Tags;
using Microsoft.EntityFrameworkCore;

namespace FinMy.Infrastructure.Persistence;

/// <summary>
/// Pagamentos de fatura e leitura da fatura completa. Total, pago, conferido e situação são calculados a cada leitura
/// (Princípio V); <c>version</c> do pagamento é o <c>xmin</c> da linha (research R11).
/// </summary>
public sealed class InvoiceStore(FinMyDbContext db) : IInvoiceStore
{
    private const string VersionColumn = "xmin";

    public async Task<InvoiceDetailView> GetDetailAsync(
        CreditCard card, YearMonth dueMonth, DateOnly today, InvoiceFilter filter, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filter);

        var month = dueMonth.FirstDay;
        var row = await db.Set<Invoice>().AsNoTracking()
            .SingleOrDefaultAsync(i => i.CreditCardId == card.Id && i.DueMonth == month, cancellationToken);

        if (row is null)
        {
            // Fatura sem linha: total 0, datas calculadas, id nulo (research R2).
            var summary = new InvoiceSummaryView(
                card.Id, dueMonth, InvoiceCycle.ClosingDate(dueMonth, card.ClosingDay, card.DueDay), InvoiceCycle.DueDate(dueMonth, card.DueDay),
                null, InvoiceStatus.NoAmountDue, 0, 0, 0);
            return new InvoiceDetailView(summary, 0, false, [], [], dueMonth.Previous(), dueMonth.Next(), filter.IsActive ? 0 : null, []);
        }

        var rows = await db.Set<CardPurchase>().AsNoTracking()
            .Where(p => p.InvoiceId == row.Id)
            .Select(p => new { Purchase = p, Version = EF.Property<uint>(p, VersionColumn) })
            .ToListAsync(cancellationToken);

        // Ordem do app do banco: pela data da compra original (a da parcela 1), depois RT-12.
        var originals = await OriginalDatesAsync(rows.Select(r => r.Purchase).ToList(), card, cancellationToken);
        var purchases = rows
            .Select(r => (r.Purchase, r.Version, Original: originals.GetValueOrDefault(r.Purchase.Id, r.Purchase.PurchaseDate)))
            .OrderBy(p => p.Original).ThenBy(p => p.Purchase.PurchaseDate).ThenBy(p => p.Purchase.CreatedAt).ThenBy(p => p.Purchase.Id)
            .ToList();
        var payments = await db.Set<InvoicePayment>().AsNoTracking()
            .Where(p => p.InvoiceId == row.Id)
            .OrderBy(p => p.PaymentDate).ThenBy(p => p.CreatedAt).ThenBy(p => p.Id)
            .Select(p => new { Payment = p, Version = EF.Property<uint>(p, VersionColumn) })
            .ToListAsync(cancellationToken);

        var links = await TagLinks.ForPurchasesAsync(db, purchases.Select(p => p.Purchase.Id).ToList(), cancellationToken);
        var counts = await SplitCounts.ForPurchasesAsync(db, purchases.Select(p => p.Purchase.SplitGroupId), cancellationToken);
        var categories = filter.CategoryIds.Count > 0 ? await CategoryFilterAsync(filter.CategoryIds, cancellationToken) : null;
        var shown = !filter.IsActive
            ? purchases
            : purchases.Where(p =>
                (filter.TagIds.Count == 0 || TagLinks.All(p.Purchase.SettlementTagId, links, p.Purchase.Id).Any(id => filter.TagIds.Contains(id)))
                && (categories is null || (p.Purchase.CategoryId is { } c ? categories.Value.Ids.Contains(c) : categories.Value.DefaultExpense))
                && (filter.Reconciled is not { } reconciledOnly || p.Purchase.Reconciled == reconciledOnly)
                && (filter.Installment is not { } installmentOnly || IsInstallment(p.Purchase) == installmentOnly)).ToList();

        static long Signed(CardPurchase p) => p.Nature == PurchaseNature.Credit ? -p.AmountCents : p.AmountCents;

        var total = purchases.Sum(p => Signed(p.Purchase));
        var paid = payments.Sum(p => p.Payment.AmountCents);
        var reconciled = purchases.Where(p => p.Purchase.Reconciled).Sum(p => Signed(p.Purchase));
        var status = InvoiceStatusRule.Evaluate(total, paid, today, row.ClosingDate, row.DueDate);
        var remaining = total - paid;

        return new InvoiceDetailView(
            new InvoiceSummaryView(
                card.Id, dueMonth, row.ClosingDate, row.DueDate, row.Id, status, total, paid, remaining,
                row.EstimateCents, InvoiceForecast.EstimateActive(row.EstimateCents, today, row.ClosingDate)),
            reconciled,
            today >= row.ClosingDate && remaining != 0, // FR-020
            shown.ConvertAll(p => CardPurchaseStore.ToView(
                p.Purchase, dueMonth, p.Version, TagLinks.All(p.Purchase.SettlementTagId, links, p.Purchase.Id), SplitCounts.Of(p.Purchase.SplitGroupId, counts)) with
            {
                OriginalDate = p.Original,
            }),
            payments.ConvertAll(p => ToView(p.Payment, dueMonth, card.Id, p.Version)),
            dueMonth.Previous(),
            dueMonth.Next(),
            filter.IsActive ? shown.Sum(p => Signed(p.Purchase)) : null,
            await SubtotalsAsync(purchases.Select(p => p.Purchase).ToList(), Signed, cancellationToken));
    }

    /// <summary>Parcela de verdade (plano com mais de uma parcela); o resto conta como à vista, como na tela.</summary>
    private static bool IsInstallment(CardPurchase p) => p.InstallmentPlanId is not null && p.InstallmentTotal > 1;

    /// <summary>
    /// Data da compra original das parcelas de planos em andamento (<see cref="InstallmentPlan.OriginalPurchaseDate"/>); as
    /// demais compras não entram (a data delas já é a da compra).
    /// </summary>
    private async Task<Dictionary<Guid, DateOnly>> OriginalDatesAsync(List<CardPurchase> purchases, CreditCard card, CancellationToken cancellationToken)
    {
        var planIds = purchases.Select(p => p.InstallmentPlanId).OfType<Guid>().Distinct().ToList();
        if (planIds.Count == 0)
        {
            return [];
        }

        var plans = await db.Set<InstallmentPlan>().AsNoTracking()
            .Where(p => planIds.Contains(p.Id) && p.Mode == InstallmentMode.InProgress)
            .ToDictionaryAsync(p => p.Id, cancellationToken);
        return purchases
            .Where(p => p.InstallmentPlanId is { } id && plans.ContainsKey(id))
            .ToDictionary(p => p.Id, p => plans[p.InstallmentPlanId!.Value].OriginalPurchaseDate(card.ClosingDay, card.DueDay));
    }

    /// <summary>Categorias do filtro que existem no Espaço e se ele inclui a padrão de Saída (que vale para compra sem categoria).</summary>
    private async Task<(HashSet<Guid> Ids, bool DefaultExpense)?> CategoryFilterAsync(IReadOnlyCollection<Guid> categoryIds, CancellationToken cancellationToken)
    {
        var found = await db.Set<Category>().AsNoTracking()
            .Where(c => categoryIds.Contains(c.Id))
            .Select(c => new { c.Id, c.Kind, c.IsDefault })
            .ToListAsync(cancellationToken);
        return (found.Select(c => c.Id).ToHashSet(), found.Any(c => c.IsDefault && c.Kind == CategoryKind.Expense));
    }

    /// <summary>Débitos − Créditos por Tag de acerto, por nome da tag; "Sem tag de acerto" (<c>null</c>) por último (FR-011).</summary>
    private async Task<IReadOnlyList<SettlementSubtotalView>> SubtotalsAsync(
        List<CardPurchase> purchases, Func<CardPurchase, long> signed, CancellationToken cancellationToken)
    {
        var groups = purchases.GroupBy(p => p.SettlementTagId).Select(g => (TagId: g.Key, Cents: g.Sum(signed))).ToList();
        var ids = groups.Select(g => g.TagId).OfType<Guid>().ToList();
        var names = await db.Set<Tag>().AsNoTracking().Where(t => ids.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => t.NameNormalized, cancellationToken);

        return groups
            .OrderBy(g => g.TagId is null)
            .ThenBy(g => g.TagId is { } id ? names.GetValueOrDefault(id, string.Empty) : string.Empty, StringComparer.Ordinal)
            .Select(g => new SettlementSubtotalView(g.TagId, g.Cents))
            .ToList();
    }

    public async Task LockAsync(Guid invoiceId, CancellationToken cancellationToken)
    {
        var tenantId = db.CurrentContext.TenantIdOrEmpty;
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM invoices WHERE id = {invoiceId} AND tenant_id = {tenantId} FOR UPDATE",
            cancellationToken);
    }

    public Task<InvoicePayment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken) =>
        db.Set<InvoicePayment>().SingleOrDefaultAsync(p => p.Id == id, cancellationToken);

    public async Task<IReadOnlyList<InvoicePayment>> ListPaymentsAsync(Guid invoiceId, CancellationToken cancellationToken) =>
        await db.Set<InvoicePayment>().Where(p => p.InvoiceId == invoiceId).OrderBy(p => p.PaymentDate).ThenBy(p => p.Id).ToListAsync(cancellationToken);

    public async Task<InvoicePaymentView?> GetPaymentViewAsync(Guid id, CancellationToken cancellationToken)
    {
        var row = await db.Set<InvoicePayment>().AsNoTracking()
            .Where(p => p.Id == id)
            .Join(
                db.Set<Invoice>().AsNoTracking(),
                p => p.InvoiceId,
                i => i.Id,
                (p, i) => new { Payment = p, i.CreditCardId, i.DueMonth, Version = EF.Property<uint>(p, VersionColumn) })
            .SingleOrDefaultAsync(cancellationToken);

        return row is null ? null : ToView(row.Payment, YearMonth.From(row.DueMonth), row.CreditCardId, row.Version);
    }

    public long VersionOf(InvoicePayment payment) => db.Entry(payment).Property<uint>(VersionColumn).CurrentValue;

    public void ExpectVersion(InvoicePayment payment, long version) =>
        db.Entry(payment).Property<uint>(VersionColumn).OriginalValue = (uint)version;

    public void Add(InvoicePayment payment) => db.Set<InvoicePayment>().Add(payment);

    public void Remove(InvoicePayment payment) => db.Set<InvoicePayment>().Remove(payment);

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new DomainException(InvoiceErrors.ConcurrencyConflict);
        }
    }

    private static InvoicePaymentView ToView(InvoicePayment p, YearMonth dueMonth, Guid creditCardId, uint version) =>
        new(p.Id, creditCardId, dueMonth, p.WalletId, p.AmountCents, p.PaymentDate, version);
}
