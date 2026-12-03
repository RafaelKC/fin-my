using FinMy.Domain.Cards;
using FinMy.Domain.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class PlannedCardItemConfiguration : IEntityTypeConfiguration<PlannedCardItem>
{
    public void Configure(EntityTypeBuilder<PlannedCardItem> builder)
    {
        builder.ToTable("planned_card_items", t =>
            t.HasCheckConstraint("ck_planned_card_items_amount_cents", "amount_cents > 0 AND amount_cents <= 999999999"));

        builder.HasKey(p => p.Id);

        builder.Property(p => p.CreditCardId).IsRequired();
        builder.Property(p => p.InvoiceId).IsRequired();
        builder.Property(p => p.Description).HasMaxLength(80).IsRequired();
        builder.Property(p => p.DescriptionNormalized).HasMaxLength(80).IsRequired();
        builder.Property(p => p.AmountCents).IsRequired();

        builder.HasOne<Tenant>().WithMany().HasForeignKey(p => p.TenantId).OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<CreditCard>().WithMany().HasTenantForeignKey(p => p.CreditCardId);

        // FK tripla: a fatura tem de ser do mesmo cartão do item (e do mesmo Espaço).
        builder.HasOne<Invoice>().WithMany()
            .HasForeignKey(nameof(PlannedCardItem.TenantId), nameof(PlannedCardItem.InvoiceId), nameof(PlannedCardItem.CreditCardId))
            .HasPrincipalKey(nameof(Invoice.TenantId), nameof(Invoice.Id), nameof(Invoice.CreditCardId))
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(p => new { p.TenantId, p.InvoiceId });
        builder.HasIndex(p => new { p.TenantId, p.CreditCardId, p.DescriptionNormalized });
    }
}
