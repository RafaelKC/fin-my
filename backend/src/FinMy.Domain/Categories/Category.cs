using System.Text.RegularExpressions;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Domain.Categories;

/// <summary>Para que tipo de lançamento a Categoria serve.</summary>
public enum CategoryKind
{
    Income,
    Expense,
}

/// <summary>
/// Categoria (<c>categories</c>): uma por lançamento ou compra, com ícone e cor. Todo Espaço tem duas padrão,
/// "Entrada" e "Saída" (<see cref="IsDefault"/>), que não podem ser excluídas nem arquivadas; lançamento sem categoria
/// conta como a padrão do seu tipo. Nome único por tipo no Espaço, sem diferenciar caixa e acento.
/// </summary>
public sealed partial class Category : TenantEntity, IArchivable
{
    public const int NameMaxLength = 30;

    public const int IconMaxLength = 40;

    public const string DefaultIncomeName = "Entrada";

    public const string DefaultExpenseName = "Saída";

    private Category()
    {
    }

    private Category(string name, CategoryKind kind, string icon, string color, bool isDefault)
    {
        SetName(name);
        SetIcon(icon);
        SetColor(color);
        Kind = kind;
        IsDefault = isDefault;
    }

    public string Name { get; private set; } = string.Empty;

    public string NameNormalized { get; private set; } = string.Empty;

    public CategoryKind Kind { get; private set; }

    /// <summary>Nome do ícone (Lucide, em kebab-case), ex.: <c>shopping-cart</c>.</summary>
    public string Icon { get; private set; } = string.Empty;

    /// <summary>Cor no formato <c>#RRGGBB</c>.</summary>
    public string Color { get; private set; } = string.Empty;

    public bool IsDefault { get; private set; }

    public DateTimeOffset? ArchivedAt { get; private set; }

    public bool IsArchived => ArchivedAt is not null;

    /// <summary>Orçamento mensal (só categorias de Saída); <c>null</c> = sem orçamento.</summary>
    public long? MonthlyBudgetCents { get; private set; }

    public void ChangeMonthlyBudget(long? cents)
    {
        if (cents is not null && (Kind != CategoryKind.Expense || cents <= 0))
        {
            throw new DomainException(new DomainError(
                "category.budget.invalid",
                Kind != CategoryKind.Expense ? "Orçamento só vale para categorias de Saída." : "O orçamento deve ser maior que zero.",
                DomainErrorKind.Validation,
                new Dictionary<string, string[]> { ["amount"] = ["Orçamento inválido"] }));
        }

        MonthlyBudgetCents = cents;
    }

    public static Category Create(string name, CategoryKind kind, string icon, string color) => new(name, kind, icon, color, isDefault: false);

    public static Category CreateDefault(CategoryKind kind) => kind == CategoryKind.Income
        ? new(DefaultIncomeName, kind, "trending-up", "#2E7D32", isDefault: true)
        : new(DefaultExpenseName, kind, "trending-down", "#C62828", isDefault: true);

    public void Rename(string name) => SetName(name);

    public void ChangeIcon(string icon) => SetIcon(icon);

    public void ChangeColor(string color) => SetColor(color);

    public void Archive(DateTimeOffset now)
    {
        if (IsDefault)
        {
            throw Rules.Invalid("category.default_locked", "id", "As categorias padrão não podem ser arquivadas.");
        }

        ArchivedAt ??= now;
    }

    public void Unarchive() => ArchivedAt = null;

    private void SetName(string name)
    {
        Name = Rules.RequiredText(name, NameMaxLength, "name", "category.name", "o nome da categoria");
        NameNormalized = TextNormalizer.Normalize(Name);
    }

    private void SetIcon(string icon)
    {
        if (icon is null || !IconPattern().IsMatch(icon))
        {
            throw Rules.Invalid("category.icon_invalid", "icon", "Ícone inválido. Use o nome do ícone em minúsculas, ex.: shopping-cart.");
        }

        Icon = icon;
    }

    private void SetColor(string color)
    {
        if (color is null || !ColorPattern().IsMatch(color))
        {
            throw Rules.Invalid("category.color_invalid", "color", "Cor inválida. Use o formato #RRGGBB");
        }

        Color = color;
    }

    [GeneratedRegex("^[a-z0-9]+(-[a-z0-9]+)*$")]
    private static partial Regex IconPattern();

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex ColorPattern();
}
