using FinMy.Domain.Identity;
using FinMy.Domain.Investments;
using FinMy.Domain.Wallets;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class InvestmentMovementConfiguration : IEntityTypeConfiguration<InvestmentMovement>
{
    public void Configure(EntityTypeBuilder<InvestmentMovement> builder)
    {
        builder.ToTable("investment_movements", t =>
        {
            t.HasCheckConstraint("ck_investment_movements_kind", $"kind IN ({SnakeCaseEnumConverter<InvestmentMovementKind>.SqlList})");
            t.HasCheckConstraint(
                "ck_investment_movements_amount_cents",
                "amount_cents <= 999999999 AND (amount_cents > 0 OR (kind = 'valuation' AND amount_cents >= 0))");
            t.HasCheckConstraint(
                "ck_investment_movements_movement_date",
                "movement_date BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'");
        });

        builder.HasKey(m => m.Id);

        builder.Property(m => m.Kind)
            .HasColumnType("text")
            .HasConversion(new SnakeCaseEnumConverter<InvestmentMovementKind>())
            .IsRequired();
        builder.Property(m => m.AmountCents).IsRequired();
        builder.Property(m => m.MovementDate).IsRequired();
        builder.Property(m => m.Notes).HasMaxLength(500);

        builder.HasOne<Tenant>().WithMany().HasForeignKey(m => m.TenantId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Wallet>().WithMany().HasTenantForeignKey(m => m.InvestmentId);

        builder.HasIndex(m => new { m.TenantId, m.InvestmentId, m.MovementDate });
    }
}
