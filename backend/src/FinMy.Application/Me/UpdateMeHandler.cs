using FinMy.Application.Abstractions;
using FinMy.Application.Auth;
using FinMy.Domain.Common;
using FinMy.Domain.Identity;
using FluentValidation;

namespace FinMy.Application.Profile;

/// <param name="Name">Novo nome da pessoa; <c>null</c> mantém o atual (desde que venha alguma preferência).</param>
/// <param name="Language">Idioma (<c>pt-BR</c> ou <c>en</c>); <c>null</c> mantém o atual.</param>
/// <param name="DateFormat">Formato de data (<c>dd/MM/yyyy</c>, <c>MM/dd/yyyy</c> ou <c>yyyy-MM-dd</c>); <c>null</c> mantém o atual.</param>
/// <param name="DecimalSeparator">Separador decimal (<c>comma</c> ou <c>dot</c>); <c>null</c> mantém o atual.</param>
public sealed record UpdateMeCommand(string? Name, string? Language = null, string? DateFormat = null, string? DecimalSeparator = null)
{
    public bool HasPreferences => Language is not null || DateFormat is not null || DecimalSeparator is not null;
}

/// <summary>Usuário e Espaço depois da alteração, como o cliente os vê (<c>MeResponse</c>).</summary>
public sealed record MeResult(UserSummary User, TenantSummary Tenant);

public sealed class UpdateMeValidator : AbstractValidator<UpdateMeCommand>
{
    public UpdateMeValidator()
    {
        // Sem nenhuma preferência, o pedido é de troca de nome: o nome é obrigatório (comportamento original do PATCH /me).
        RuleFor(c => c.Name).ValidName("Informe seu nome.").When(c => c.Name is not null || !c.HasPreferences);

        RuleFor(c => c.Language)
            .Must(UserPreferences.IsLanguage).When(c => c.Language is not null)
            .WithMessage("Idioma inválido. Use pt-BR ou en.");
        RuleFor(c => c.DateFormat)
            .Must(UserPreferences.IsDateFormat).When(c => c.DateFormat is not null)
            .WithMessage("Formato de data inválido. Use dd/MM/yyyy, MM/dd/yyyy ou yyyy-MM-dd.");
        RuleFor(c => c.DecimalSeparator)
            .Must(UserPreferences.IsDecimalSeparator).When(c => c.DecimalSeparator is not null)
            .WithMessage("Separador decimal inválido. Use comma ou dot.");
    }
}

/// <summary>
/// Altera o nome e/ou as preferências de exibição do usuário do contexto (US5, FR-013). O Espaço mantém o nome que tem; as
/// preferências não informadas continuam como estão.
/// </summary>
public sealed class UpdateMeHandler(IProfileStore profiles, ICurrentContext context, IClock clock)
{
    private static readonly UpdateMeValidator Validator = new();

    public async Task<MeResult> HandleAsync(UpdateMeCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        var userId = context.UserId ?? throw MeErrors.Unauthorized();
        await Validator.ValidateAndThrowAsync(command, cancellationToken);

        return await profiles.UpdateUserAsync(
                userId,
                command.Name,
                current => new UserPreferences(
                    command.Language ?? current.Language,
                    command.DateFormat ?? current.DateFormat,
                    command.DecimalSeparator ?? current.DecimalSeparator),
                clock.UtcNow,
                cancellationToken)
            ?? throw MeErrors.Unauthorized();
    }
}

internal static class MeErrors
{
    public static DomainException Unauthorized() => new(new DomainError("unauthorized", "Entre novamente para continuar.", DomainErrorKind.Unauthorized));
}
