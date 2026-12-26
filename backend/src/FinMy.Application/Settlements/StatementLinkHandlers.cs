using System.Security.Cryptography;
using System.Text;
using FinMy.Application.Abstractions;
using FinMy.Application.Tags;
using FinMy.Domain.Common;
using FinMy.Domain.Identity;
using FinMy.Domain.Monetary;
using FinMy.Domain.Settlements;

namespace FinMy.Application.Settlements;

public static class StatementLinkErrors
{
    /// <summary>Link inexistente, vencido ou revogado: sempre o mesmo erro, para não revelar qual.</summary>
    public static readonly DomainError NotFound = new(
        "statement_link.not_found", "Este link não existe mais. Peça um novo para quem te enviou.", DomainErrorKind.NotFound);

    public static readonly DomainError NotSettlement = new(
        "statement_link.not_settlement", "Só tags de acerto têm extrato.", DomainErrorKind.Validation);
}

/// <summary>Link recém-criado: o segredo só aparece aqui.</summary>
public sealed record CreatedStatementLink(string Token, DateTimeOffset ExpiresAt);

/// <summary>Link ativo de uma tag (sem o segredo, que não é guardado).</summary>
public sealed record StatementLinkStatus(DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt);

internal static class StatementTokens
{
    public static string NewToken() => Base64Url(RandomNumberGenerator.GetBytes(32));

    public static string Hash(string token) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static string Base64Url(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}

/// <summary>
/// <c>POST /settlements/tags/{tagId}/statement-link</c>: cria o link do extrato da Tag de acerto (vale 90 dias) e revoga o
/// anterior. O Pix mostrado é o de quem criou.
/// </summary>
public sealed class CreateStatementLinkHandler(IStatementLinkStore store, ITagStore tags, ICurrentContext context, IClock clock)
{
    public async Task<CreatedStatementLink> HandleAsync(Guid tagId, CancellationToken cancellationToken)
    {
        var tag = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        if (!tag.IsSettlement)
        {
            throw new DomainException(StatementLinkErrors.NotSettlement);
        }

        var now = clock.UtcNow;
        var tenantId = context.TenantId ?? throw new MissingTenantContextException();
        foreach (var old in await store.ListUnrevokedAsync(tenantId, tagId, cancellationToken))
        {
            old.Revoke(now);
        }

        var token = StatementTokens.NewToken();
        var link = StatementLink.Create(
            tenantId, tagId, context.UserId ?? throw new MissingTenantContextException(), StatementTokens.Hash(token), now);
        store.Add(link);
        await store.SaveAsync(cancellationToken);
        return new CreatedStatementLink(token, link.ExpiresAt);
    }
}

/// <summary><c>GET /settlements/tags/{tagId}/statement-link</c>: o link ativo da tag, ou <c>null</c>.</summary>
public sealed class GetStatementLinkHandler(IStatementLinkStore store, ITagStore tags, ICurrentContext context, IClock clock)
{
    public async Task<StatementLinkStatus?> HandleAsync(Guid tagId, CancellationToken cancellationToken)
    {
        _ = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        var now = clock.UtcNow;
        var tenantId = context.TenantId ?? throw new MissingTenantContextException();
        var active = (await store.ListUnrevokedAsync(tenantId, tagId, cancellationToken))
            .Where(l => l.IsActive(now))
            .MaxBy(l => l.CreatedAt);
        return active is null ? null : new StatementLinkStatus(active.CreatedAt, active.ExpiresAt);
    }
}

/// <summary><c>DELETE /settlements/tags/{tagId}/statement-link</c>: revoga o link; quem tiver o endereço não vê mais nada.</summary>
public sealed class RevokeStatementLinkHandler(IStatementLinkStore store, ITagStore tags, ICurrentContext context, IClock clock)
{
    public async Task HandleAsync(Guid tagId, CancellationToken cancellationToken)
    {
        _ = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        var tenantId = context.TenantId ?? throw new MissingTenantContextException();
        foreach (var link in await store.ListUnrevokedAsync(tenantId, tagId, cancellationToken))
        {
            link.Revoke(clock.UtcNow);
        }

        await store.SaveAsync(cancellationToken);
    }
}

/// <summary>Um lançamento no extrato público: gasto feito para a pessoa ou pagamento recebido dela.</summary>
/// <param name="Kind"><c>spent</c> ou <c>paid</c>.</param>
public sealed record PublicStatementItem(string Kind, string Description, DateOnly Date, long Cents);

public sealed record PublicStatementMonth(YearMonth Month, long SpentCents, long PaidCents, IReadOnlyList<PublicStatementItem> Items);

/// <summary>
/// Extrato aberto pelo link, sem conta. Só o que a pessoa precisa: nome da tag, quanto deve hoje (acumulado), os gastos e
/// pagamentos dos últimos meses e o Pix de quem cobra. Nada de carteiras, cartões ou outros lançamentos.
/// </summary>
public sealed record PublicStatement(
    string TagName, DateOnly Today, long OwedCents, PixSettings? Pix, DateTimeOffset ExpiresAt, IReadOnlyList<PublicStatementMonth> Months);

/// <summary><c>GET /public/statements/{token}</c>: lê o extrato no Espaço do link, só leitura.</summary>
public sealed class GetPublicStatementHandler(
    IStatementLinkStore links, ITagStore tags, ISettlementReader reader, IProfileStore profiles, ICurrentContext context, IClock clock)
{
    public const int Months = 3;

    public async Task<PublicStatement> HandleAsync(string? token, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(token) || token.Length > 128)
        {
            throw new DomainException(StatementLinkErrors.NotFound);
        }

        var link = await links.FindByHashAsync(StatementTokens.Hash(token.Trim()), cancellationToken);
        if (link is null || !link.IsActive(clock.UtcNow))
        {
            throw new DomainException(StatementLinkErrors.NotFound);
        }

        using var scope = context.BeginSystemScope(link.TenantId);
        var tag = await tags.FindAsync(link.TagId, cancellationToken) ?? throw new DomainException(StatementLinkErrors.NotFound);
        var current = YearMonth.From(clock.Today);
        var row = (await reader.ReadAsync(current, cancellationToken)).FirstOrDefault(t => t.TagId == tag.Id);
        var owed = row is null ? 0 : SettlementCalculator.Calculate(current, row.Months).AccumulatedToReceiveCents;

        var months = new List<PublicStatementMonth>();
        for (var i = 0; i < Months; i++)
        {
            var month = current.AddMonths(-i);
            var items = (await reader.ReadItemsAsync(tag.Id, month, cancellationToken))
                .Select(ToPublic)
                .OfType<PublicStatementItem>()
                .OrderBy(x => x.Date).ThenBy(x => x.Description, StringComparer.CurrentCulture)
                .ToList();
            months.Add(new PublicStatementMonth(
                month, items.Where(x => x.Kind == "spent").Sum(x => x.Cents), items.Where(x => x.Kind == "paid").Sum(x => x.Cents), items));
        }

        var pix = await profiles.GetPixAsync(link.OwnerUserId, cancellationToken);
        return new PublicStatement(tag.Name, clock.Today, owed, pix?.Key is null ? null : pix, link.ExpiresAt, months);
    }

    /// <summary>Gasto vira <c>spent</c>; Entrada recebida vira <c>paid</c>. Cobrança ainda prevista não aparece (é interna).</summary>
    private static PublicStatementItem? ToPublic(SettlementItem item) => item.Group switch
    {
        SettlementGroup.Spent => new PublicStatementItem("spent", item.Description, item.Date, item.SignedCents),
        SettlementGroup.Charged when item.Received == true => new PublicStatementItem("paid", item.Description, item.Date, item.SignedCents),
        _ => null,
    };
}
