using FinMy.Domain.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace FinMy.Infrastructure.Persistence.Configurations;

internal sealed class UserConfiguration : IEntityTypeConfiguration<User>
{
    public void Configure(EntityTypeBuilder<User> builder)
    {
        builder.ToTable("users");
        builder.HasKey(u => u.Id);
        builder.Property(u => u.Id).ValueGeneratedNever();

        builder.Property(u => u.Name).HasMaxLength(60).IsRequired();
        builder.Property(u => u.Email).HasMaxLength(254).IsRequired();
        builder.Property(u => u.EmailNormalized).HasMaxLength(254).IsRequired();
        builder.Property(u => u.PasswordHash).HasColumnType("text").IsRequired();
        builder.Property(u => u.SecurityStamp).IsRequired();
        builder.Property(u => u.Language).HasMaxLength(5).IsRequired().HasDefaultValue(UserPreferences.Default.Language);
        builder.Property(u => u.DateFormat).HasMaxLength(10).IsRequired().HasDefaultValue(UserPreferences.Default.DateFormat);
        builder.Property(u => u.DecimalSeparator).HasMaxLength(5).IsRequired().HasDefaultValue(UserPreferences.Default.DecimalSeparator);
        builder.Ignore(u => u.Preferences);
        builder.Property(u => u.PixKey).HasMaxLength(PixSettings.KeyMaxLength);
        builder.Property(u => u.PixName).HasMaxLength(PixSettings.NameMaxLength);
        builder.Property(u => u.PixCity).HasMaxLength(PixSettings.CityMaxLength);
        builder.Property(u => u.CreatedAt).IsRequired();
        builder.Property(u => u.UpdatedAt).IsRequired();

        builder.HasIndex(u => u.EmailNormalized).IsUnique();

        builder.ToTable(t =>
        {
            t.HasCheckConstraint("ck_users_language", "language IN ('pt-BR', 'en')");
            t.HasCheckConstraint("ck_users_date_format", "date_format IN ('dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd')");
            t.HasCheckConstraint("ck_users_decimal_separator", "decimal_separator IN ('comma', 'dot')");
        });
    }
}
