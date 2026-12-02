using FinMy.Application.Auth;

namespace FinMy.Api.Endpoints.Auth;

/// <summary>Corpo de <c>POST /api/v1/auth/signup</c> (contracts/openapi.yaml <c>SignUpRequest</c>).</summary>
public sealed record SignUpRequest(string? Name, string? Email, string? Password);

/// <summary>Corpo de <c>POST /api/v1/auth/login</c> (<c>LoginRequest</c>).</summary>
public sealed record LoginRequest(string? Email, string? Password);

/// <summary>Usuário com as preferências de exibição (idioma, formato de data e separador decimal).</summary>
public sealed record UserDto(Guid Id, string Name, string Email, PreferencesDto Preferences)
{
    public static UserDto From(UserSummary user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return new(
            user.Id,
            user.Name,
            user.Email,
            new PreferencesDto(user.Preferences.Language, user.Preferences.DateFormat, user.Preferences.DecimalSeparator));
    }
}

/// <summary>Preferências de exibição: <c>language</c> (<c>pt-BR</c>/<c>en</c>), <c>dateFormat</c> e <c>decimalSeparator</c> (<c>comma</c>/<c>dot</c>).</summary>
public sealed record PreferencesDto(string Language, string DateFormat, string DecimalSeparator);

public sealed record TenantDto(Guid Id, string Name, string Role);

/// <summary>Resposta de cadastro/login/refresh (<c>SessionResponse</c>). O refresh token vai só no cookie.</summary>
public sealed record SessionResponse(string AccessToken, DateTimeOffset AccessTokenExpiresAt, UserDto User, TenantDto Tenant);
