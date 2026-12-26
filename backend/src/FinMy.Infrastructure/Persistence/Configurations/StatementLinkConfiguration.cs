using FinMy.Domain.Identity;
using FinMy.Domain.Settlements;
using FinMy.Domain.Tags;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class StatementLinkConfiguration : IEntityTypeConfiguration<StatementLink>
{
    public void Configure(EntityTypeBuilder<StatementLink> builder)
    {
        builder.ToTable("statement_links");
        builder.HasKey(l => l.Id);
        builder.Property(l => l.TokenHash).HasMaxLength(StatementLink.TokenHashLength).IsRequired();
        builder.HasOne<Tenant>().WithMany().HasForeignKey(l => l.TenantId).OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Tag>().WithMany().HasForeignKey(l => l.TagId).OnDelete(DeleteBehavior.Restrict);
        // Não é TenantEntity (sem filtro de Espaço): o link aberto sem conta é achado só pelo hash.
        builder.HasIndex(l => l.TokenHash).IsUnique();
        builder.HasIndex(l => new { l.TenantId, l.TagId });
    }
}
