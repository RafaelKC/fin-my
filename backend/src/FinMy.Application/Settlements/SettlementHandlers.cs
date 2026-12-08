using FinMy.Application.Abstractions;
using FinMy.Application.Tags;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Settlements;

namespace FinMy.Application.Settlements;

/// <summary>Linha de <c>GET /settlements/{month}</c>: números de uma Tag de acerto no mês (FR-006..FR-009).</summary>
public sealed record SettlementRow(Guid TagId, string TagName, string TagColor, bool Archived, SettlementResult Figures);

internal static class SettlementMonth
{
    private static readonly YearMonth First = YearMonth.Of(2000, 1);
    private static readonly YearMonth Last = YearMonth.Of(2100, 12);

    public static YearMonth Parse(string? month)
    {
        if (!YearMonth.TryParse(month, out var parsed) || parsed < First || parsed > Last)
        {
            const string message = "Use um mês entre 01/2000 e 12/2100, no formato AAAA-MM";
            throw new DomainException(new DomainError(
                "month.invalid", message, DomainErrorKind.Validation, new Dictionary<string, string[]> { ["month"] = [message] }));
        }

        return parsed;
    }
}

/// <summary>
/// <c>GET /settlements/{month}</c>: uma linha por Tag de acerto ativa mais as arquivadas com algum valor ≠ 0 no mês
/// (FR-009, research R3), em ordem alfabética.
/// </summary>
public sealed class GetSettlementsHandler(ISettlementReader reader)
{
    public async Task<IReadOnlyList<SettlementRow>> HandleAsync(string? month, CancellationToken cancellationToken)
    {
        var parsed = SettlementMonth.Parse(month);
        var tags = await reader.ReadAsync(parsed, cancellationToken);

        return tags
            .Select(t => new SettlementRow(t.TagId, t.Name, t.Color, t.Archived, SettlementCalculator.Calculate(parsed, t.Months)))
            .Where(r => !r.Archived || r.Figures.SpentCents != 0 || r.Figures.ChargedCents != 0 || r.Figures.ReceivedCents != 0)
            .OrderBy(r => r.TagName, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(r => r.TagId)
            .ToList();
    }
}

/// <summary><c>GET /settlements/{month}/tags/{tagId}/items</c>: os lançamentos que compõem Gasto e Cobrado da tag no mês.</summary>
public sealed class GetSettlementItemsHandler(ISettlementReader reader, ITagStore tags)
{
    public async Task<IReadOnlyList<SettlementItem>> HandleAsync(string? month, Guid tagId, CancellationToken cancellationToken)
    {
        // A tag vem antes do mês: id de outro Espaço na rota é sempre 404, mesmo com o mês inválido.
        _ = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        var parsed = SettlementMonth.Parse(month);
        return await reader.ReadItemsAsync(tagId, parsed, cancellationToken);
    }
}

/// <summary>
/// <c>GET /settlements/{month}/tags/{tagId}/pending</c>: o que o "Gerar cobrança" oferece. São os gastos da tag que nenhuma
/// cobrança cobre, nos meses ≤ o pedido que ainda têm A cobrar &gt; 0. Meses já cobrados por inteiro (inclusive com cobranças
/// de antes do vínculo, que não dizem quais gastos cobriram) ficam de fora.
/// </summary>
public sealed class GetPendingChargeItemsHandler(ISettlementReader reader, ITagStore tags)
{
    public async Task<IReadOnlyList<PendingChargeItem>> HandleAsync(string? month, Guid tagId, CancellationToken cancellationToken)
    {
        _ = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        var parsed = SettlementMonth.Parse(month);

        var data = (await reader.ReadAsync(parsed, cancellationToken)).FirstOrDefault(t => t.TagId == tagId);
        if (data is null)
        {
            return [];
        }

        var months = data.Months
            .Where(kv => kv.Key <= parsed && SettlementCalculator.ForMonth(kv.Value).ToChargeCents > 0)
            .Select(kv => kv.Key)
            .ToList();
        return await reader.ReadUnchargedAsync(tagId, months, cancellationToken);
    }
}

/// <param name="Settled"><c>true</c> marca como "já acertado"; <c>false</c> desfaz.</param>
public sealed record MarkSettledItemsCommand(IReadOnlyList<ChargedItemRef>? Items, bool Settled = true);

/// <summary>
/// <c>POST /settlements/tags/{tagId}/settled-items</c>: "Já acertado". Gastos que a pessoa já pagou por fora (sem cobrança
/// lançada, como os de antes de usar o app) saem dos pendentes do "Gerar cobrança". Nenhum número dos acertos muda.
/// </summary>
public sealed class MarkSettledItemsHandler(IChargeLinkStore store, ITagStore tags)
{
    public const int MaxItems = 500;

    public async Task<int> HandleAsync(Guid tagId, MarkSettledItemsCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        _ = await tags.FindAsync(tagId, cancellationToken) ?? throw new DomainException(TagErrors.NotFound);
        if (command.Items is not { Count: > 0 and <= MaxItems } items)
        {
            const string message = "Escolha de 1 a 500 gastos";
            throw new DomainException(new DomainError(
                "validation_failed", message, DomainErrorKind.Validation, new Dictionary<string, string[]> { ["items"] = [message] }));
        }

        return await store.MarkSettledAsync(tagId, items, command.Settled, cancellationToken)
            ? items.Count
            : throw new DomainException(ChargeErrors.ItemNotFound);
    }
}

/// <summary>Erros estáveis do vínculo entre a cobrança e os gastos que ela cobra.</summary>
public static class ChargeErrors
{
    public static readonly DomainError NeedsSettlementIncome = Invalid(
        "charge.needs_settlement_income", "chargedItems", "Só uma Entrada com tag de acerto pode cobrar gastos.");

    public static readonly DomainError ItemNotFound = new(
        "charge.item_not_found", "Algum gasto escolhido não existe mais ou não é desta tag. Recarregue.", DomainErrorKind.NotFound);

    public static readonly DomainError AlreadyCharged = new(
        "charge.already_charged", "Algum gasto escolhido já está em outra cobrança. Recarregue.", DomainErrorKind.Conflict);

    private static DomainError Invalid(string code, string field, string message) =>
        new(code, message, DomainErrorKind.Validation, new Dictionary<string, string[]> { [field] = [message] });
}
