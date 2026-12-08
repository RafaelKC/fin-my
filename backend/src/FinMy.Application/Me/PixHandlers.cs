using FinMy.Application.Abstractions;
using FinMy.Domain.Common;
using FinMy.Domain.Identity;

namespace FinMy.Application.Profile;

/// <summary>Dados do Pix (chave, nome e cidade) que entram no QR Code das cobranças dos acertos.</summary>
public sealed record UpdatePixCommand(string? Key, string? Name, string? City);

/// <summary><c>GET /me/pix</c>: o Pix de quem está usando o app (tudo nulo se ainda não foi definido).</summary>
public sealed class GetPixHandler(IProfileStore profiles, ICurrentContext context)
{
    public async Task<PixSettings> HandleAsync(CancellationToken cancellationToken)
    {
        var userId = context.UserId ?? throw MeErrors.Unauthorized();
        return await profiles.GetPixAsync(userId, cancellationToken) ?? throw MeErrors.Unauthorized();
    }
}

/// <summary>
/// <c>PUT /me/pix</c>: grava chave, nome e cidade. Chave vazia apaga o Pix; com chave, nome e cidade são obrigatórios (o
/// BR Code exige os dois). Os limites são os do BR Code.
/// </summary>
public sealed class UpdatePixHandler(IProfileStore profiles, ICurrentContext context, IClock clock)
{
    public async Task<PixSettings> HandleAsync(UpdatePixCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        var userId = context.UserId ?? throw MeErrors.Unauthorized();

        var key = Clean(command.Key);
        var pix = key is null
            ? PixSettings.Empty
            : new PixSettings(
                Check(key, PixSettings.KeyMaxLength, "key", "a chave Pix"),
                Check(Required(Clean(command.Name), "name", "Informe o nome de quem recebe"), PixSettings.NameMaxLength, "name", "o nome"),
                Check(Required(Clean(command.City), "city", "Informe a cidade de quem recebe"), PixSettings.CityMaxLength, "city", "a cidade"));

        return await profiles.UpdatePixAsync(userId, pix, clock.UtcNow, cancellationToken) ?? throw MeErrors.Unauthorized();
    }

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string Required(string? value, string field, string message) =>
        value ?? throw Invalid($"pix.{field}.required", field, message);

    private static string Check(string value, int max, string field, string what) =>
        value.Length <= max ? value : throw Invalid($"pix.{field}.too_long", field, $"Use até {max} caracteres para {what}");

    private static DomainException Invalid(string code, string field, string message) =>
        new(new DomainError(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] }));
}
