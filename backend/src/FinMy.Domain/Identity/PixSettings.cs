namespace FinMy.Domain.Identity;

/// <summary>
/// Dados do Pix de quem cobra (chave, nome e cidade), usados para montar o "Pix copia e cola" com o valor da cobrança.
/// Os limites são os do BR Code do Banco Central (chave até 77, nome até 25 e cidade até 15 caracteres).
/// </summary>
public sealed record PixSettings(string? Key, string? Name, string? City)
{
    public const int KeyMaxLength = 77;
    public const int NameMaxLength = 25;
    public const int CityMaxLength = 15;

    public static PixSettings Empty { get; } = new(null, null, null);
}
