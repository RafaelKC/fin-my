using FinMy.Application.Abstractions;
using FinMy.Application.Cards;
using FinMy.Application.Catalog;
using FinMy.Application.Entries;
using FinMy.Application.Suggestions;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Suggestions;

namespace FinMy.Application.Widget;

/// <summary>
/// O que "Adicionar" na notificação vai gravar (010): tipo, descrição, valor, data (dia da notificação no fuso do app) e
/// onde (cartão para compras, carteira para entradas e saídas), com o nome para a pergunta "Confirmar R$ 45,90 em PicPay?".
/// </summary>
public sealed record WidgetSuggestionPlan(
    Guid Id, string Kind, string Description, long AmountCents, DateOnly Date, string Status, string TargetKind, Guid TargetId, string TargetName);

/// <summary>Resultado do "Adicionar": o plano gravado e o id do lançamento (ou da compra) criado.</summary>
public sealed record WidgetAcceptedSuggestion(WidgetSuggestionPlan Plan, Guid LinkedId);

public static class WidgetSuggestionErrors
{
    public static readonly DomainError AlreadyResolved = new(
        "suggestion.already_resolved", "Essa sugestão já foi lançada ou descartada.", DomainErrorKind.Conflict);
}

/// <summary>
/// Resolve o plano com os mesmos padrões do formulário pré-preenchido do app: cartão/carteira do mesmo banco da notificação
/// e, sem eles, os padrões de criação do Claude e do relógio (<see cref="CreationDefaults"/>).
/// </summary>
/// <remarks>
/// Pix recebido que paga uma Entrada Prevista (<see cref="PlannedIncomeMatcher"/>): o plano é <c>planned_entry</c>, com a
/// Entrada como alvo, e "Adicionar" a marca como recebida em vez de lançar outra.
/// </remarks>
public sealed class WidgetSuggestionPlanner(
    ISuggestionStore store, SuggestionTargets targets, CreationDefaults defaults, CatalogResolver catalog, PlannedIncomeMatcher matcher)
{
    private static readonly TimeZoneInfo SaoPaulo = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");

    /// <summary>Dia da notificação no fuso do app.</summary>
    public static DateOnly DayOf(Suggestion suggestion) =>
        DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(suggestion.OccurredAt, SaoPaulo).DateTime);

    public async Task<(Suggestion Suggestion, WidgetSuggestionPlan Plan)> PlanAsync(Guid id, CancellationToken cancellationToken)
    {
        var suggestion = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(SuggestionErrors.NotFound);
        var view = (await targets.LoadAsync(cancellationToken))(suggestion);
        var date = DayOf(suggestion);
        var names = await catalog.LoadNamesAsync(cancellationToken);

        WidgetSuggestionPlan Plan(string targetKind, Guid targetId, string targetName) => new(
            suggestion.Id, suggestion.Kind, suggestion.Description, suggestion.AmountCents, date, view.Status, targetKind, targetId, targetName);

        if (suggestion.Kind == "card_purchase")
        {
            var card = view.SuggestedCreditCardId ?? (await defaults.CreditCardAsync(suggestion.Description, cancellationToken)).Id;
            return (suggestion, Plan("credit_card", card, names.CreditCard(card)));
        }

        if (await matcher.FindAsync(suggestion, cancellationToken) is { } match)
        {
            return (suggestion, Plan("planned_entry", match.Id, match.Description) with
            {
                Description = match.Description,
                AmountCents = match.AmountCents,
                Date = match.Date,
            });
        }

        var kind = suggestion.Kind == "income" ? EntryKind.Income : EntryKind.Expense;
        var wallet = view.SuggestedWalletId ?? (await defaults.WalletAsync(kind, suggestion.Description, cancellationToken)).Id;
        return (suggestion, Plan("wallet", wallet, names.Wallet(wallet)));
    }
}

/// <summary>Plano do "Adicionar" para a pergunta de confirmação na notificação (token do app Android).</summary>
public sealed class GetWidgetSuggestionHandler(WidgetSuggestionPlanner planner)
{
    public async Task<WidgetSuggestionPlan> HandleAsync(Guid id, CancellationToken cancellationToken) =>
        (await planner.PlanAsync(id, cancellationToken)).Plan;
}

/// <summary>
/// "Adicionar" confirmado na notificação (010): grava o lançamento ou a compra no cartão pelo plano, sem abrir o app, e marca a
/// sugestão como lançada. Só sugestões pendentes: um segundo toque não duplica. Gravado com o canal do app Android.
/// "Adicionar com descrição" (resposta na própria notificação) manda a <paramref name="description"/> digitada; vazia mantém
/// a da notificação. Ela passa pelas mesmas regras do lançamento (obrigatória, até 80 caracteres → 422).
/// </summary>
/// <remarks>
/// Plano <c>planned_entry</c> (Pix que paga uma Entrada Prevista): marca a Entrada como recebida e liga a sugestão a ela.
/// Com descrição digitada, a pessoa quer outro lançamento: lança uma Entrada nova, como sem a previsão.
/// </remarks>
public sealed class AcceptWidgetSuggestionHandler(
    WidgetSuggestionPlanner planner, ISuggestionStore store, CreateEntryHandler createEntry, CreateCardPurchaseHandler createPurchase,
    ChangeEntryStatusHandler changeStatus, CreationDefaults defaults, CatalogResolver catalog)
{
    public async Task<WidgetAcceptedSuggestion> HandleAsync(Guid id, string? description, CancellationToken cancellationToken)
    {
        var (suggestion, plan) = await planner.PlanAsync(id, cancellationToken);
        if (suggestion.Status != SuggestionStatus.Pending)
        {
            throw new DomainException(WidgetSuggestionErrors.AlreadyResolved);
        }

        if (plan.TargetKind == "planned_entry" && string.IsNullOrWhiteSpace(description))
        {
            await changeStatus.HandleAsync(plan.TargetId, "settled", cancellationToken);
            suggestion.MarkAdded(plan.TargetId);
            await store.SaveAsync(cancellationToken);
            return new WidgetAcceptedSuggestion(plan with { Status = "added" }, plan.TargetId);
        }

        if (plan.TargetKind == "planned_entry")
        {
            var wallet = (await defaults.WalletAsync(EntryKind.Income, suggestion.Description, cancellationToken)).Id;
            var names = await catalog.LoadNamesAsync(cancellationToken);
            plan = plan with
            {
                AmountCents = suggestion.AmountCents,
                Date = WidgetSuggestionPlanner.DayOf(suggestion),
                TargetKind = "wallet",
                TargetId = wallet,
                TargetName = names.Wallet(wallet),
            };
        }

        if (!string.IsNullOrWhiteSpace(description))
        {
            plan = plan with { Description = description.Trim() };
        }

        var amount = $"{plan.AmountCents / 100},{plan.AmountCents % 100:00}";
        Guid linkedId;
        if (plan.TargetKind == "credit_card")
        {
            var created = await createPurchase.HandleAsync(
                new CreateCardPurchaseCommand(plan.Description, amount, null, plan.Date, plan.TargetId, null, null, ConfirmPaidInvoice: false),
                cancellationToken);
            linkedId = created.Purchases[0].Id;
        }
        else
        {
            var entry = await createEntry.HandleAsync(
                new CreateEntryCommand(plan.Kind, plan.Description, amount, plan.Date, plan.TargetId, null, null, null), cancellationToken);
            linkedId = entry.Id;
        }

        suggestion.MarkAdded(linkedId);
        await store.SaveAsync(cancellationToken);
        return new WidgetAcceptedSuggestion(plan with { Status = "added" }, linkedId);
    }
}

/// <summary>"Descartar" na notificação (token do app Android).</summary>
public sealed class DismissWidgetSuggestionHandler(ResolveSuggestionHandler resolve)
{
    public async Task HandleAsync(Guid id, CancellationToken cancellationToken) =>
        await resolve.HandleAsync(id, added: false, null, cancellationToken);
}
