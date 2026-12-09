using FinMy.Application.Abstractions;
using FinMy.Application.Cards;
using FinMy.Domain.Common;
using FinMy.Domain.Suggestions;

namespace FinMy.Application.Suggestions;

public static class SuggestionErrors
{
    public static readonly DomainError NotFound = new("suggestion.not_found", "Sugestão não encontrada.", DomainErrorKind.NotFound);
}

/// <summary>Sugestão com o cartão/carteira provável (pelo banco da notificação) para pré-preencher o formulário.</summary>
public sealed record SuggestionView(
    Guid Id,
    string Source,
    string? Bank,
    string Kind,
    string Description,
    long AmountCents,
    DateTimeOffset OccurredAt,
    string? CardLast4,
    string Status,
    Guid? SuggestedCreditCardId,
    Guid? SuggestedWalletId,
    PlannedIncomeCandidate? MatchedEntry = null);

/// <summary>Dados enviados pelo celular ao ler uma notificação de banco.</summary>
public sealed record SubmitSuggestionInput(
    string? Source, string? Bank, string? Kind, string? Description, long AmountCents, DateTimeOffset? OccurredAt,
    string? CardLast4, string? RawText, string? DedupeKey);

/// <summary>Resolve cartão/carteira prováveis: cartão ativo do mesmo banco (compras) ou carteira ativa do mesmo banco.</summary>
public sealed class SuggestionTargets(ICreditCardStore cards, IWalletStore wallets, IClock clock)
{
    public async Task<Func<Suggestion, SuggestionView>> LoadAsync(CancellationToken cancellationToken)
    {
        var activeCards = (await cards.ListOverviewsAsync(CreditCardArchivedFilter.ActiveOnly, clock.Today, cancellationToken)).Select(o => o.Card).ToList();
        var activeWallets = (await wallets.ListAsync(WalletArchivedFilter.ActiveOnly, cancellationToken)).ToList();
        return s =>
        {
            Guid? card = s.Kind == "card_purchase" ? activeCards.FirstOrDefault(c => c.Bank is not null && c.Bank == s.Bank)?.Id : null;
            Guid? wallet = s.Kind != "card_purchase" ? activeWallets.FirstOrDefault(w => w.Bank is not null && w.Bank == s.Bank)?.Id : null;
            return new SuggestionView(
                s.Id, s.Source, s.Bank, s.Kind, s.Description, s.AmountCents, s.OccurredAt, s.CardLast4,
                s.Status.ToString().ToLowerInvariant(), card, wallet);
        };
    }
}

/// <summary>
/// "Baixa pelo Pix recebido": a Entrada Prevista que um Pix recebido provavelmente paga. Mesma data (até 20 dias antes ou
/// depois do dia da notificação, no fuso do app) e mesmo valor (até R$ 1,00 ou 2% de diferença, o menor). Entre várias,
/// vence a com tag de acerto (cobrança de alguém), depois a de valor mais perto e a de data mais perto.
/// </summary>
public sealed class PlannedIncomeMatcher(IEntryStore entries)
{
    public const int WindowDays = 20;
    public const long MaxToleranceCents = 100;
    private static readonly TimeZoneInfo SaoPaulo = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");

    public static long ToleranceCents(long amountCents) => Math.Min(MaxToleranceCents, amountCents * 2 / 100);

    public async Task<PlannedIncomeCandidate?> FindAsync(Suggestion suggestion, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(suggestion);
        if (suggestion.Kind != "income" || suggestion.Status != SuggestionStatus.Pending)
        {
            return null;
        }

        var day = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(suggestion.OccurredAt, SaoPaulo).DateTime);
        var tolerance = ToleranceCents(suggestion.AmountCents);
        var candidates = await entries.ListPlannedIncomesAsync(
            day.AddDays(-WindowDays), day.AddDays(WindowDays), suggestion.AmountCents - tolerance, suggestion.AmountCents + tolerance,
            cancellationToken);
        return candidates
            .OrderBy(c => c.SettlementTagId is null)
            .ThenBy(c => Math.Abs(c.AmountCents - suggestion.AmountCents))
            .ThenBy(c => Math.Abs(c.Date.DayNumber - day.DayNumber))
            .ThenBy(c => c.Id)
            .FirstOrDefault();
    }

    /// <summary>A visão com a Entrada Prevista que o Pix provavelmente paga, se houver.</summary>
    public async Task<SuggestionView> EnrichAsync(Suggestion suggestion, SuggestionView view, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(view);
        var match = await FindAsync(suggestion, cancellationToken);
        return match is null ? view : view with { MatchedEntry = match };
    }
}

/// <summary>Celular envia uma notificação lida (token do app Android); a mesma chave devolve a sugestão já existente.</summary>
public sealed class SubmitSuggestionHandler(ISuggestionStore store, SuggestionTargets targets, PlannedIncomeMatcher matcher, IClock clock)
{
    public async Task<(SuggestionView View, bool Created)> HandleAsync(SubmitSuggestionInput input, CancellationToken cancellationToken)
    {
        var key = input.DedupeKey?.Trim() ?? string.Empty;
        var existing = key.Length == 0 ? null : await store.FindByDedupeKeyAsync(key, cancellationToken);
        var created = existing is null;
        var suggestion = existing ?? Suggestion.Create(
            input.Source ?? string.Empty, input.Bank, input.Kind ?? string.Empty, input.Description ?? string.Empty,
            input.AmountCents, input.OccurredAt ?? new DateTimeOffset(clock.Today.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero),
            input.CardLast4, input.RawText ?? string.Empty, key);
        if (created)
        {
            store.Add(suggestion);
            await store.SaveAsync(cancellationToken);
        }

        var view = (await targets.LoadAsync(cancellationToken))(suggestion);
        return (await matcher.EnrichAsync(suggestion, view, cancellationToken), created);
    }
}

public sealed class ListSuggestionsHandler(ISuggestionStore store, SuggestionTargets targets, PlannedIncomeMatcher matcher)
{
    public async Task<IReadOnlyList<SuggestionView>> HandleAsync(CancellationToken cancellationToken)
    {
        var map = await targets.LoadAsync(cancellationToken);
        var views = new List<SuggestionView>();
        foreach (var suggestion in await store.ListPendingAsync(cancellationToken))
        {
            views.Add(await matcher.EnrichAsync(suggestion, map(suggestion), cancellationToken));
        }

        return views;
    }
}

public sealed class GetSuggestionHandler(ISuggestionStore store, SuggestionTargets targets, PlannedIncomeMatcher matcher)
{
    public async Task<SuggestionView> HandleAsync(Guid id, CancellationToken cancellationToken)
    {
        var suggestion = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(SuggestionErrors.NotFound);
        return await matcher.EnrichAsync(suggestion, (await targets.LoadAsync(cancellationToken))(suggestion), cancellationToken);
    }
}

/// <summary>Descartar (<c>added = false</c>) ou marcar como lançada, guardando o lançamento criado.</summary>
public sealed class ResolveSuggestionHandler(ISuggestionStore store)
{
    public async Task HandleAsync(Guid id, bool added, Guid? linkedId, CancellationToken cancellationToken)
    {
        var suggestion = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(SuggestionErrors.NotFound);
        if (added)
        {
            suggestion.MarkAdded(linkedId);
        }
        else
        {
            suggestion.Dismiss();
        }

        await store.SaveAsync(cancellationToken);
    }
}
