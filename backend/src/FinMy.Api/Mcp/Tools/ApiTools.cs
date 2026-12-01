using System.ComponentModel;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text;
using System.Text.Json;
using FinMy.Application.Abstractions;
using FinMy.Domain.Common;
using FinMy.Infrastructure.Auth;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Routing;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FinMy.Api.Mcp.Tools;

/// <summary>
/// Acesso completo à API do app pelo Claude: <c>api_reference</c> lista as rotas (geradas das rotas reais, sempre em dia)
/// e <c>api_request</c> chama qualquer uma em nome da pessoa conectada, com as mesmas regras e validações do app.
/// A chamada usa um token do app de vida curta, do mesmo usuário e Espaço, com canal Claude. Rotas de conta e sessão ficam fora.
/// </summary>
[McpServerToolType]
public sealed class ApiTools(EndpointDataSource endpoints, ICurrentContext current, ITokenService tokens, IServer server, IHttpContextAccessor accessor)
{
    private const string Prefix = "/api/v1/";

    private static readonly string[] Blocked =
    [
        "/api/v1/auth", "/api/v1/login", "/api/v1/logout", "/api/v1/refresh", "/api/v1/signup",
        "/api/v1/me/password", "/api/v1/me/connected-apps", "/api/v1/oauth",
    ];

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [McpServerTool(Name = "api_reference", Title = "Referência da API do app", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lista as rotas da API do Fin-My (tudo que o app faz: editar e excluir lançamentos, compras, transferências, carteiras, cartões, tags e categorias; arquivar; mesclar tags; recorrências; planejamento anual; painel; faturas, previsão e pagamentos; sugestões; restaurar exclusões). Cada linha traz método, caminho, parâmetros de query e os campos do corpo. Use `area` para filtrar (ex.: \"entries\", \"card-purchases\", \"recurrences\"). Depois chame api_request. Prefira as ferramentas específicas (create_entry etc.) quando existirem.")]
    public Task<CallToolResult> ApiReference(
        [Description("Filtro pelo trecho do caminho, ex.: \"tags\", \"credit-cards\", \"years\". Vazio = todas.")] string? area = null,
        CancellationToken cancellationToken = default) => McpResult.RunAsync(() =>
    {
        var sb = new StringBuilder();
        sb.AppendLine("Valores em reais como texto (\"1.234,56\"), datas AAAA-MM-DD, meses AAAA-MM; ids são UUID. Edições (PUT) pedem `version` do GET. "
            + "Busque o item (GET) antes de editar e mande o objeto completo. Respostas de erro vêm como problem+json com `code` e `errors`.");
        foreach (var line in Describe(area))
        {
            sb.AppendLine(line);
        }

        return Task.FromResult<object>(new McpObject().Set("routes", sb.ToString()));
    });

    [McpServerTool(Name = "api_request", Title = "Chamar a API do app", ReadOnly = false, Destructive = true, Idempotent = false, OpenWorld = false)]
    [Description("Chama uma rota da API do Fin-My (veja api_reference) em nome da pessoa conectada, com as mesmas regras do app. Antes de excluir, arquivar, mesclar ou alterar em lote, confirme com a pessoa. Devolve o status HTTP e o corpo da resposta.")]
    public Task<CallToolResult> ApiRequest(
        [Description("GET, POST, PUT, PATCH ou DELETE.")] string method,
        [Description("Caminho começando em /api/v1/, com a query se houver, ex.: \"/api/v1/entries/search?text=mercado\".")] string path,
        [Description("Corpo JSON (objeto) para POST, PUT e PATCH.")] JsonElement? body = null,
        CancellationToken cancellationToken = default) => McpResult.RunAsync(async () =>
    {
        var verb = new HttpMethod((method ?? string.Empty).Trim().ToUpperInvariant());
        if (verb != HttpMethod.Get && verb != HttpMethod.Post && verb != HttpMethod.Put && verb != HttpMethod.Patch && verb != HttpMethod.Delete)
        {
            throw Invalid("method", "Use GET, POST, PUT, PATCH ou DELETE.");
        }

        var target = (path ?? string.Empty).Trim();
        var routePart = target.Split('?')[0];
        if (!routePart.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase) || routePart.Contains("..", StringComparison.Ordinal)
            || Blocked.Any(b => routePart.StartsWith(b, StringComparison.OrdinalIgnoreCase)))
        {
            throw Invalid("path", "Caminho não permitido. Use uma rota de api_reference (começa em /api/v1/; rotas de conta e sessão ficam fora).");
        }

        if (current.UserId is not { } userId || current.TenantId is not { } tenantId)
        {
            throw new DomainException(new DomainError("unauthorized", "Sessão sem usuário.", DomainErrorKind.Unauthorized));
        }

        // A autorização do conector já foi conferida nesta chamada; o token interno a carrega no lugar de uma sessão do app.
        var authorization = accessor.HttpContext?.User.FindFirst(TokenClaims.OAuthAuthorization)?.Value
            ?? throw new DomainException(new DomainError("unauthorized", "Chamada sem autorização do conector.", DomainErrorKind.Unauthorized));
        var token = tokens.IssueAccessToken(new AccessTokenRequest(userId, tenantId, Guid.Empty, "Claude", Channel.Claude, authorization));
        using var http = CreateClient();
        using var request = new HttpRequestMessage(verb, target);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Token);
        if (body is { ValueKind: not JsonValueKind.Undefined and not JsonValueKind.Null } json && verb != HttpMethod.Get && verb != HttpMethod.Delete)
        {
            request.Content = new StringContent(json.GetRawText(), Encoding.UTF8, "application/json");
        }

        using var response = await http.SendAsync(request, cancellationToken);
        var text = await response.Content.ReadAsStringAsync(cancellationToken);
        object? parsed = null;
        if (!string.IsNullOrWhiteSpace(text))
        {
            try
            {
                parsed = JsonSerializer.Deserialize<JsonElement>(text, Json);
            }
            catch (JsonException)
            {
                parsed = text.Length > 20000 ? text[..20000] : text;
            }
        }

        return new McpObject().Set("status", (int)response.StatusCode).Set("ok", response.IsSuccessStatusCode).Set("body", parsed);
    });

    private HttpClient CreateClient()
    {
        // Em teste (TestServer) não há porta: usa o handler em memória do próprio servidor.
        if (server.GetType().GetMethod("CreateHandler", Type.EmptyTypes) is { } createHandler
            && createHandler.Invoke(server, null) is HttpMessageHandler handler)
        {
            return new HttpClient(handler) { BaseAddress = new Uri("http://localhost") };
        }

        var address = server.Features.Get<IServerAddressesFeature>()?.Addresses.FirstOrDefault(a => a.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            ?? "http://127.0.0.1:8080";
        var uri = new Uri(address.Replace("://+", "://127.0.0.1", StringComparison.Ordinal).Replace("://*", "://127.0.0.1", StringComparison.Ordinal)
            .Replace("://0.0.0.0", "://127.0.0.1", StringComparison.Ordinal).Replace("://[::]", "://127.0.0.1", StringComparison.Ordinal));
        return new HttpClient { BaseAddress = uri, Timeout = TimeSpan.FromSeconds(60) };
    }

    private IEnumerable<string> Describe(string? area)
    {
        var filter = string.IsNullOrWhiteSpace(area) ? null : area.Trim();
        foreach (var endpoint in endpoints.Endpoints.OfType<RouteEndpoint>().OrderBy(e => e.RoutePattern.RawText, StringComparer.Ordinal))
        {
            var route = "/" + (endpoint.RoutePattern.RawText ?? string.Empty).TrimStart('/');
            if (!route.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase) || Blocked.Any(b => route.StartsWith(b, StringComparison.OrdinalIgnoreCase))
                || (filter is not null && !route.Contains(filter, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            var methods = endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? [];
            var handler = endpoint.Metadata.OfType<MethodInfo>().FirstOrDefault();
            var query = handler?.GetParameters().Where(p => p.GetCustomAttribute<FromQueryAttribute>() is not null)
                .Select(p => p.GetCustomAttribute<FromQueryAttribute>()!.Name ?? p.Name).ToList() ?? [];
            var bodyType = endpoint.Metadata.GetMetadata<IAcceptsMetadata>()?.RequestType;

            var line = new StringBuilder($"{string.Join("|", methods)} {route}");
            if (query.Count > 0)
            {
                line.Append(" ?").Append(string.Join("&", query.Select(q => $"{q}=")));
            }

            if (bodyType is not null)
            {
                line.Append(" body ").Append(Shape(bodyType, 0));
            }

            yield return line.ToString();
        }
    }

    private static string Shape(Type type, int depth)
    {
        type = Nullable.GetUnderlyingType(type) ?? type;
        if (type == typeof(string) || type.IsPrimitive || type == typeof(decimal) || type == typeof(Guid) || type == typeof(DateOnly)
            || type == typeof(DateTimeOffset) || type == typeof(DateTime) || type.IsEnum || type == typeof(JsonElement))
        {
            return type.Name switch
            {
                "String" => "string",
                "Int32" or "Int64" => "int",
                "Boolean" => "bool",
                "Guid" => "uuid",
                "DateOnly" => "date",
                _ => type.Name.ToLowerInvariant(),
            };
        }

        if (type.IsArray)
        {
            return Shape(type.GetElementType()!, depth) + "[]";
        }

        if (type.IsGenericType && typeof(System.Collections.IEnumerable).IsAssignableFrom(type))
        {
            return Shape(type.GetGenericArguments()[^1], depth) + "[]";
        }

        if (depth > 2)
        {
            return "object";
        }

        var props = type.GetProperties(BindingFlags.Public | BindingFlags.Instance).Where(p => p.CanRead && p.GetIndexParameters().Length == 0);
        return "{" + string.Join(", ", props.Select(p => $"{JsonNamingPolicy.CamelCase.ConvertName(p.Name)}: {Shape(p.PropertyType, depth + 1)}")) + "}";
    }

    private static DomainException Invalid(string field, string message) =>
        new(new DomainError($"{field}.invalid", message, DomainErrorKind.Validation));
}
