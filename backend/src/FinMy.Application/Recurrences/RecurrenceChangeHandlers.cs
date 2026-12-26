using FinMy.Application.Abstractions;
using FinMy.Application.Calendar;
using FinMy.Application.Cards;
using FinMy.Application.Entries;
using FinMy.Application.Tags;
using FinMy.Domain.Cards;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;
using FinMy.Domain.Recurrences;
using FinMy.Domain.Transfers;

namespace FinMy.Application.Recurrences;

/// <param name="FromMonth"><c>AAAA-MM</c>; ausente = mês de hoje.</param>
/// <param name="Version">Obrigatória; divergente da atual → conflito de concorrência.</param>
public sealed record UpdateRecurrenceCommand(
    Guid Id,
    string? Kind,
    string? Description,
    string? Amount,
    int? DayOfMonth,
    Guid? WalletId,
    Guid? CreditCardId,
    IReadOnlyList<Guid>? TagIds,
    string? EndType,
    string? EndMonth,
    int? OccurrenceLimit,
    string? ReferenceMonthRule,
    string? FromMonth,
    long? Version,
    Guid? CategoryId = null,
    string? DayRule = null,
    Guid? InvestmentId = null);

/// <summary>A recorrência e quantas ocorrências a mudança alcançou (alteradas ou excluídas).</summary>
public sealed record RecurrenceChangeResult(RecurrenceView Recurrence, int AffectedCount);

/// <summary>
/// Altera o modelo da recorrência "a partir de um mês" (005 US3, FR-006, research R4): as ocorrências elegíveis daquele mês em
/// diante recebem os valores novos (ou são excluídas se passaram do novo término); as Pagas e as alteradas não mudam.
/// </summary>
public sealed class UpdateRecurrenceHandler(
    IRecurrenceStore store,
    IEntryStore wallets,
    ICreditCardStore cards,
    IInvoiceRepository invoices,
    ICardPurchaseStore purchases,
    ITagStore tags,
    ICurrentContext context,
    RecurrenceOccurrenceLoader loader,
    RecurrenceGenerator generator,
    RecurrenceViewBuilder views,
    IClock clock,
    Categories.CategoryDefaultsHandler? categories = null,
    IInvestmentStore? investments = null)
{
    public async Task<RecurrenceChangeResult> HandleAsync(UpdateRecurrenceCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var recurrence = await store.FindAsync(command.Id, cancellationToken) ?? throw new DomainException(RecurrenceErrors.NotFound);
        var previousCategoryId = recurrence.CategoryId;
        var previousKind = recurrence.Kind;

        // Entrada ↔ Saída muda aqui, das ocorrências elegíveis de fromMonth em diante; carteira ↔ cartão é recusado (convert).
        recurrence.ChangeKind(RecurrenceInput.ParseKind(command.Kind));

        var version = command.Version ?? throw new DomainException(RecurrenceErrors.Field("version.required", "version", "Informe a versão da recorrência"));
        if (store.VersionOf(recurrence) != version)
        {
            throw new DomainException(RecurrenceErrors.ConcurrencyConflict);
        }

        store.ExpectVersion(recurrence, version);

        var amount = EntryInput.ParseAmount(command.Amount);
        var endType = RecurrenceInput.ParseEndType(command.EndType);
        var endMonth = RecurrenceInput.ParseOptionalMonth(command.EndMonth, "endMonth");
        var rule = RecurrenceInput.ParseReferenceMonthRule(command.ReferenceMonthRule);
        if (recurrence.Kind is RecurrenceKind.Income or RecurrenceKind.Expense)
        {
            rule ??= ReferenceMonthRule.SameMonth;
        }

        var fromMonth = RecurrenceInput.ParseOptionalMonth(command.FromMonth, "fromMonth") ?? YearMonth.From(clock.Today);
        if (fromMonth < recurrence.StartYearMonth)
        {
            throw new DomainException(RecurrenceErrors.FromMonthBeforeStart);
        }

        var walletId = command.WalletId is { } w && w != Guid.Empty ? w : (Guid?)null;
        var cardId = command.CreditCardId is { } c && c != Guid.Empty ? c : (Guid?)null;
        var investmentId = command.InvestmentId is { } inv && inv != Guid.Empty ? inv : (recurrence.IsContribution ? recurrence.InvestmentWalletId : null);
        var previousWalletId = recurrence.WalletId;
        var previousCardId = recurrence.CreditCardId;
        var previousInvestmentId = recurrence.InvestmentWalletId;

        var currentTagIds = (await store.GetTagIdsAsync([recurrence], cancellationToken))[recurrence.Id];
        var selection = await TagSelector.ResolveAsync(tags, command.TagIds, currentTagIds, cancellationToken);

        // Valida as regras da recorrência (tipo × carteira/cartão, dia, término) antes de consultar o banco.
        recurrence.ChangeFrom(
            command.Description!, amount, command.DayOfMonth ?? 0, walletId, cardId, selection.SettlementTagId,
            endType, endMonth, command.OccurrenceLimit, rule, DayRuleInput.Parse(command.DayRule), investmentId);
        if (investmentId is { } changedInvestment && changedInvestment != previousInvestmentId)
        {
            await RecurrenceInvestment.RequireActiveAsync(investments, changedInvestment, cancellationToken);
        }

        if (categories is not null && !recurrence.IsContribution)
        {
            var recurrenceCategoryKind = recurrence.Kind == RecurrenceKind.Income ? Domain.Categories.CategoryKind.Income : Domain.Categories.CategoryKind.Expense;

            // Trocou o tipo e a categoria pedida é a de antes (do outro tipo): volta para a padrão do tipo novo.
            var keepCurrent = command.CategoryId is null || (recurrence.Kind != previousKind && command.CategoryId == previousCategoryId);
            recurrence.ChangeCategory(keepCurrent
                ? await categories.KeepAsync(previousCategoryId, recurrenceCategoryKind, cancellationToken)
                : await categories.ValidateAsync(command.CategoryId, recurrenceCategoryKind, cancellationToken));
        }

        // Como nas ocorrências comuns, carteira e cartão só precisam estar ativos quando são trocados.
        if (walletId is { } id && id != previousWalletId)
        {
            var wallet = await wallets.GetWalletAsync(id, cancellationToken) ?? throw new DomainException(EntryErrors.WalletNotFound);
            if (wallet.IsArchived)
            {
                throw new DomainException(EntryErrors.WalletArchived);
            }
        }

        CreditCard? card = null;
        if (cardId is { } cardIdValue)
        {
            card = await CardPurchaseInput.RequireCardAsync(cards, cardIdValue, mustBeActive: cardIdValue != previousCardId, cancellationToken);
        }

        var plan = RecurrenceScheduler.Occurrences(
            recurrence, fromMonth.Previous(), clock.Today, card is null ? null : (card.ClosingDay, card.DueDay))
            .ToDictionary(o => o.Month);

        context.BeginDeletionBatch();
        var affected = 0;
        await using (var transaction = await store.BeginTransactionAsync(cancellationToken))
        {
            await store.ReplaceTagsAsync(recurrence, selection.CommonTagIds, cancellationToken);
            var set = await loader.LoadAsync(recurrence.Id, fromMonth, cancellationToken);

            foreach (var entry in set.EligibleEntries)
            {
                affected++;
                if (plan.TryGetValue(YearMonth.From(entry.RecurrenceMonth!.Value), out var occurrence))
                {
                    await ApplyAsync(entry, recurrence, occurrence, selection, cancellationToken);
                }
                else
                {
                    store.Remove(entry); // passou do novo término
                }
            }

            foreach (var purchase in set.EligiblePurchases)
            {
                affected++;
                if (plan.TryGetValue(YearMonth.From(purchase.RecurrenceMonth!.Value), out var occurrence))
                {
                    await ApplyAsync(purchase, recurrence, card!, occurrence, selection, set.Invoices, cancellationToken);
                }
                else
                {
                    purchases.Remove(purchase);
                }
            }

            foreach (var transfer in set.EligibleTransferList)
            {
                affected++;
                if (plan.TryGetValue(YearMonth.From(transfer.RecurrenceMonth!.Value), out var occurrence))
                {
                    transfer.Update(
                        recurrence.WalletId!.Value, recurrence.InvestmentWalletId!.Value, recurrence.Amount, occurrence.Date, recurrence.Description, transfer.Notes);
                }
                else
                {
                    store.Remove(transfer);
                }
            }

            var allTagIds = selection.SettlementTagId is { } settlement ? [settlement, .. selection.CommonTagIds] : selection.CommonTagIds;
            await generator.StageAsync(recurrence, allTagIds, cancellationToken);
            await store.SaveAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        return new RecurrenceChangeResult((await views.BuildAsync([recurrence], cancellationToken))[0], affected);
    }

    private async Task ApplyAsync(
        Entry entry, Recurrence recurrence, RecurrenceOccurrence occurrence, TagSelection selection, CancellationToken cancellationToken)
    {
        entry.ChangeKind(recurrence.Kind == RecurrenceKind.Income ? EntryKind.Income : EntryKind.Expense);
        entry.ChangeDescription(recurrence.Description);
        entry.ChangeAmount(recurrence.Amount);
        entry.ChangeWallet(recurrence.WalletId!.Value);
        entry.ChangeDate(occurrence.Date);
        entry.ChangeReferenceMonth(occurrence.ReferenceMonth!.Value);
        entry.ChangeSettlementTag(selection.SettlementTagId);
        entry.ChangeCategory(recurrence.CategoryId);
        await store.ReplaceOccurrenceTagsAsync(entry, selection.CommonTagIds, cancellationToken);
    }

    private async Task ApplyAsync(
        CardPurchase purchase,
        Recurrence recurrence,
        CreditCard card,
        RecurrenceOccurrence occurrence,
        TagSelection selection,
        IReadOnlyDictionary<Guid, Invoice> invoiceRows,
        CancellationToken cancellationToken)
    {
        purchase.ChangeDescription(recurrence.Description);
        purchase.ChangeAmount(recurrence.Amount);
        purchase.ChangeDate(occurrence.Date);
        purchase.ChangeSettlementTag(selection.SettlementTagId);
        purchase.ChangeCategory(recurrence.CategoryId);
        await purchases.ReplaceTagsAsync(purchase, selection.CommonTagIds, cancellationToken);

        // Dia novo recalcula a fatura (003 FR-008); compra movida à mão mantém o mês (no cartão novo, se mudou).
        var oldMonth = invoiceRows[purchase.InvoiceId].DueYearMonth;
        var month = purchase.ManuallyMoved ? oldMonth : occurrence.InvoiceDueMonth!.Value;
        if (card.Id != purchase.CreditCardId || month != oldMonth)
        {
            purchase.Reassign(card.Id, (await invoices.GetOrCreateAsync(card.Id, month, cancellationToken)).Id);
        }
    }
}

/// <param name="FromMonth"><c>AAAA-MM</c>; ausente = mês de hoje.</param>
public sealed record EndRecurrenceCommand(Guid Id, string? FromMonth);

/// <param name="DeletionBatchId">Lote das ocorrências excluídas (a interface não oferece "Desfazer": o cliente confirma antes).</param>
public sealed record EndRecurrenceResult(RecurrenceView Recurrence, int DeletedCount, Guid DeletionBatchId);

/// <summary>
/// Encerra a recorrência "a partir de M" (005 FR-007, research R4): o término passa a ser <c>M − 1</c> e as ocorrências
/// elegíveis de M em diante são excluídas, num lote. Pagas e alteradas permanecem como lançamentos comuns ligados à recorrência.
/// </summary>
public sealed class EndRecurrenceHandler(
    IRecurrenceStore store,
    ICardPurchaseStore purchases,
    ICurrentContext context,
    RecurrenceOccurrenceLoader loader,
    RecurrenceViewBuilder views,
    IClock clock)
{
    public async Task<EndRecurrenceResult> HandleAsync(EndRecurrenceCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);

        var recurrence = await store.FindAsync(command.Id, cancellationToken) ?? throw new DomainException(RecurrenceErrors.NotFound);
        var fromMonth = RecurrenceInput.ParseOptionalMonth(command.FromMonth, "fromMonth") ?? YearMonth.From(clock.Today);

        // Já encerrada, ou o término atual já é anterior a M: encerrar de novo estenderia ou repetiria.
        if (RecurrenceViewBuilder.StatusOf(recurrence, clock.Today) == RecurrenceViewBuilder.Ended
            || recurrence.EndYearMonth is { } end && end < fromMonth)
        {
            throw new DomainException(RecurrenceErrors.AlreadyEnded);
        }

        recurrence.End(fromMonth);

        var batchId = context.BeginDeletionBatch();
        var set = await loader.LoadAsync(recurrence.Id, fromMonth, cancellationToken);
        foreach (var entry in set.EligibleEntries)
        {
            store.Remove(entry);
        }

        foreach (var purchase in set.EligiblePurchases)
        {
            purchases.Remove(purchase);
        }

        foreach (var transfer in set.EligibleTransferList)
        {
            store.Remove(transfer);
        }

        await store.SaveAsync(cancellationToken);
        return new EndRecurrenceResult(
            (await views.BuildAsync([recurrence], cancellationToken))[0],
            set.EligibleCount,
            batchId);
    }
}

/// <param name="DeletedCount">Ocorrências excluídas (elegíveis do mês de hoje em diante).</param>
/// <param name="UnlinkedCount">Ocorrências que sobraram e viraram lançamentos comuns.</param>
public sealed record DeleteRecurrenceResult(int DeletedCount, int UnlinkedCount);

/// <summary>
/// Exclui a recorrência = encerrar a partir do mês de hoje; o que sobra das ocorrências perde o vínculo e vira lançamento
/// comum (005 FR-007, research R4).
/// </summary>
public sealed class DeleteRecurrenceHandler(
    IRecurrenceStore store,
    ICardPurchaseStore purchases,
    ICurrentContext context,
    RecurrenceOccurrenceLoader loader,
    IClock clock)
{
    public async Task<DeleteRecurrenceResult> HandleAsync(Guid id, CancellationToken cancellationToken)
    {
        var recurrence = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(RecurrenceErrors.NotFound);

        context.BeginDeletionBatch();
        var set = await loader.LoadAsync(recurrence.Id, YearMonth.From(clock.Today), cancellationToken);
        foreach (var entry in set.EligibleEntries)
        {
            store.Remove(entry);
        }

        foreach (var purchase in set.EligiblePurchases)
        {
            purchases.Remove(purchase);
        }

        foreach (var entry in set.OtherEntries)
        {
            entry.UnlinkFromRecurrence();
        }

        foreach (var purchase in set.OtherPurchases)
        {
            purchase.UnlinkFromRecurrence();
        }

        foreach (var transfer in set.EligibleTransferList)
        {
            store.Remove(transfer);
        }

        foreach (var transfer in set.OtherTransferList)
        {
            transfer.UnlinkFromRecurrence();
        }

        store.Remove(recurrence);
        await store.SaveAsync(cancellationToken);
        return new DeleteRecurrenceResult(set.EligibleCount, set.OtherCount);
    }
}

/// <param name="Recurrence">O modelo da recorrência nova (o <c>StartMonth</c> é ignorado: vale <paramref name="FromMonth"/>).</param>
/// <param name="FromMonth"><c>AAAA-MM</c>; ausente = mês de hoje.</param>
/// <param name="Version">Versão da recorrência atual; obrigatória.</param>
public sealed record ConvertRecurrenceCommand(Guid Id, CreateRecurrenceCommand Recurrence, string? FromMonth, long? Version);

/// <param name="Previous">A recorrência encerrada; nula quando <c>fromMonth</c> era o mês inicial e ela foi excluída.</param>
/// <param name="DeletedCount">Ocorrências elegíveis da atual que foram excluídas (de <c>fromMonth</c> em diante).</param>
public sealed record ConvertRecurrenceResult(RecurrenceView Recurrence, RecurrenceView? Previous, int DeletedCount);

/// <summary>
/// Troca Entrada/Saída ↔ compra no cartão, que geram ocorrências de espécies diferentes e por isso não mudam no lugar: encerra a
/// recorrência a partir de <c>fromMonth</c> (como <see cref="EndRecurrenceHandler"/>) e cria a nova começando em
/// <c>fromMonth</c>, tudo numa transação. Se <c>fromMonth</c> é o mês inicial, a atual é excluída (como
/// <see cref="DeleteRecurrenceHandler"/>, mas a partir de <c>fromMonth</c>): pagas e alteradas viram lançamentos comuns.
/// </summary>
public sealed class ConvertRecurrenceHandler(
    IRecurrenceStore store,
    ICardPurchaseStore purchases,
    ICurrentContext context,
    RecurrenceOccurrenceLoader loader,
    CreateRecurrenceHandler create,
    RecurrenceViewBuilder views,
    IClock clock)
{
    public async Task<ConvertRecurrenceResult> HandleAsync(ConvertRecurrenceCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        ArgumentNullException.ThrowIfNull(command.Recurrence);

        var recurrence = await store.FindAsync(command.Id, cancellationToken) ?? throw new DomainException(RecurrenceErrors.NotFound);
        var version = command.Version ?? throw new DomainException(RecurrenceErrors.Field("version.required", "version", "Informe a versão da recorrência"));
        if (store.VersionOf(recurrence) != version)
        {
            throw new DomainException(RecurrenceErrors.ConcurrencyConflict);
        }

        store.ExpectVersion(recurrence, version);

        var fromMonth = RecurrenceInput.ParseOptionalMonth(command.FromMonth, "fromMonth") ?? YearMonth.From(clock.Today);
        if (fromMonth < recurrence.StartYearMonth)
        {
            throw new DomainException(RecurrenceErrors.FromMonthBeforeStart);
        }

        if (RecurrenceViewBuilder.StatusOf(recurrence, clock.Today) == RecurrenceViewBuilder.Ended
            || recurrence.EndYearMonth is { } end && end < fromMonth)
        {
            throw new DomainException(RecurrenceErrors.AlreadyEnded);
        }

        var (created, selection) = await create.PrepareAsync(command.Recurrence, fromMonth, cancellationToken);
        if (created.IsContribution || recurrence.IsContribution)
        {
            throw new DomainException(RecurrenceErrors.Field(
                "recurrence.convert_contribution", "kind", "Para virar aporte, use \"Converter em aporte\" no investimento"));
        }

        if ((created.Kind == RecurrenceKind.CardPurchase) == (recurrence.Kind == RecurrenceKind.CardPurchase))
        {
            throw new DomainException(RecurrenceErrors.Field(
                "recurrence.convert_same_family", "kind", "Entrada ↔ Saída muda na própria recorrência; converter é só entre carteira e cartão"));
        }

        var removed = fromMonth == recurrence.StartYearMonth;
        context.BeginDeletionBatch();
        int deleted;
        await using (var transaction = await store.BeginTransactionAsync(cancellationToken))
        {
            var set = await loader.LoadAsync(recurrence.Id, fromMonth, cancellationToken);
            foreach (var entry in set.EligibleEntries)
            {
                store.Remove(entry);
            }

            foreach (var purchase in set.EligiblePurchases)
            {
                purchases.Remove(purchase);
            }

            deleted = set.EligibleEntries.Count + set.EligiblePurchases.Count;
            if (removed)
            {
                foreach (var entry in set.OtherEntries)
                {
                    entry.UnlinkFromRecurrence();
                }

                foreach (var purchase in set.OtherPurchases)
                {
                    purchase.UnlinkFromRecurrence();
                }

                store.Remove(recurrence);
            }
            else
            {
                recurrence.End(fromMonth);
            }

            await create.StageAsync(created, selection, cancellationToken);
            await store.SaveAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        var built = await views.BuildAsync(removed ? [created] : [created, recurrence], cancellationToken);
        return new ConvertRecurrenceResult(built[0], removed ? null : built[1], deleted);
    }
}
