using FinMy.Domain.Categories;
using FinMy.Domain.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class CategoryConfiguration : IEntityTypeConfiguration<Category>
{
    public void Configure(EntityTypeBuilder<Category> builder)
    {
        builder.ToTable("categories", t =>
        {
            t.HasCheckConstraint("ck_categories_color", "color ~ '^#[0-9A-Fa-f]{6}$'");
            t.HasCheckConstraint("ck_categories_kind", "kind IN ('income', 'expense')");
        });

        builder.HasKey(c => c.Id);

        builder.Property(c => c.Name).HasMaxLength(Category.NameMaxLength).IsRequired();
        builder.Property(c => c.MonthlyBudgetCents);
        builder.Property(c => c.NameNormalized).HasMaxLength(Category.NameMaxLength).IsRequired();
        builder.Property(c => c.Kind).HasConversion(k => k == CategoryKind.Income ? "income" : "expense", t => t == "income" ? CategoryKind.Income : CategoryKind.Expense)
            .HasMaxLength(10).IsRequired();
        builder.Property(c => c.Icon).HasMaxLength(Category.IconMaxLength).IsRequired();
        builder.Property(c => c.Color).HasMaxLength(7).IsRequired();
        builder.Property(c => c.IsDefault).HasDefaultValue(false).IsRequired();
        builder.Property(c => c.ArchivedAt);
        builder.Ignore(c => c.IsArchived);

        builder.HasOne<Tenant>().WithMany().HasForeignKey(c => c.TenantId).OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(c => new { c.TenantId, c.Kind, c.NameNormalized }).IsUnique().HasFilter("deleted_at IS NULL");
        builder.HasIndex(c => new { c.TenantId, c.Kind }).IsUnique().HasFilter("is_default AND deleted_at IS NULL")
            .HasDatabaseName("ux_categories_default_per_kind");
    }
}
