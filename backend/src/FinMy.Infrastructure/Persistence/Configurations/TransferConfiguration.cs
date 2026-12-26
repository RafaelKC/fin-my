using FinMy.Domain.Entries;
using FinMy.Domain.Identity;
using FinMy.Domain.Recurrences;
using FinMy.Domain.Transfers;
using FinMy.Domain.Wallets;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class TransferConfiguration : IEntityTypeConfiguration<Transfer>
{
    public void Configure(EntityTypeBuilder<Transfer> builder)
    {
        builder.ToTable("transfers", t =>
        {
            t.HasCheckConstraint("ck_transfers_different_wallets", "from_wallet_id <> to_wallet_id");
            t.HasCheckConstraint("ck_transfers_amount_cents", "amount_cents > 0 AND amount_cents <= 999999999");
            t.HasCheckConstraint(
                "ck_transfers_transfer_date",
                "transfer_date BETWEEN DATE '2000-01-01' AND DATE '2100-12-31'");
            t.HasCheckConstraint("ck_transfers_status", $"status IN ({SnakeCaseEnumConverter<EntryStatus>.SqlList})");
            t.HasCheckConstraint("ck_transfers_recurrence", "(recurrence_id IS NULL) = (recurrence_month IS NULL)");
        });

        builder.HasKey(t => t.Id);

        builder.Property(t => t.FromWalletId).IsRequired();
        builder.Property(t => t.ToWalletId).IsRequired();
        builder.Property(t => t.AmountCents).IsRequired();
        builder.Property(t => t.TransferDate).IsRequired();
        builder.Property(t => t.Description).HasMaxLength(80).IsRequired();
        builder.Property(t => t.DescriptionNormalized).HasMaxLength(80).IsRequired();
        builder.Property(t => t.Notes).HasMaxLength(500);
        builder.Ignore(t => t.Amount);

        // Situação (issue #287): só aportes nascem Previstos; as transferências existentes são efetivadas.
        builder.Property(t => t.Status)
            .HasColumnType("text")
            .HasConversion(new SnakeCaseEnumConverter<EntryStatus>())
            .HasDefaultValue(EntryStatus.Settled)
            .HasSentinel((EntryStatus)(-1))
            .IsRequired();
        builder.Property(t => t.RecurrenceModified).HasDefaultValue(false).IsRequired();
        builder.HasOne<Recurrence>().WithMany()
            .HasForeignKey(nameof(Transfer.TenantId), nameof(Transfer.RecurrenceId))
            .HasPrincipalKey(nameof(Recurrence.TenantId), nameof(Recurrence.Id))
            .OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(t => new { t.TenantId, t.RecurrenceId, t.RecurrenceMonth })
            .IsUnique()
            .HasFilter("deleted_at IS NULL AND recurrence_id IS NOT NULL");

        builder.HasOne<Tenant>().WithMany().HasForeignKey(t => t.TenantId).OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<Wallet>().WithMany().HasTenantForeignKey(t => t.FromWalletId);
        builder.HasOne<Wallet>().WithMany().HasTenantForeignKey(t => t.ToWalletId);

        builder.HasIndex(t => new { t.TenantId, t.TransferDate });
        builder.HasIndex(t => new { t.TenantId, t.FromWalletId });
        builder.HasIndex(t => new { t.TenantId, t.ToWalletId });
    }
}
