using FinMy.Application.Abstractions;
using FinMy.Application.Entries;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Investments;
using FinMy.Domain.Monetary;
using FinMy.Domain.Transfers;
using FinMy.Domain.Wallets;

namespace FinMy.Application.Investments;

/// <summary>Aporte ou saque (issue #287).</summary>
/// <param name="WalletId">Carteira de onde sai o aporte (ou para onde vai o saque); vazia = dinheiro que já estava fora do app.</param>
/// <param name="Status"><c>planned</c> ou <c>settled</c>; ausente = pela data (futuro = Previsto). Só com carteira pode ficar Previsto.</param>
public sealed record InvestmentFlowInput(string? Amount, DateOnly? Date, Guid? WalletId, string? Status, string? Description, string? Notes);

/// <summary>Atualização de valor: quanto o item tem agora (pode ser menos que antes: rendimento negativo).</summary>
public sealed record InvestmentValuationInput(string? Balance, DateOnly? Date, string? Notes);

/// <summary>Movimento criado ou alterado: a linha do extrato e o item já recalculado.</summary>
public sealed record InvestmentMovementResult(InvestmentStatementItem Movement, InvestmentItemView Investment);

/// <summary>Validações e montagem compartilhadas pelos movimentos.</summary>
public sealed class InvestmentMovementSupport(IInvestmentStore store, IWalletStore wallets, InvestmentViewBuilder views, IClock clock)
{
    public async Task<Wallet> ActiveItemAsync(Guid id, CancellationToken cancellationToken)
    {
        var item = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);
        return item.IsArchived ? throw new DomainException(InvestmentErrors.Archived) : item;
    }

    public async Task<Wallet> ItemAsync(Guid id, CancellationToken cancellationToken) =>
        await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);

    /// <summary>Carteira comum ativa do Espaço (investimento não serve de carteira).</summary>
    public async Task EnsureWalletAsync(Guid walletId, CancellationToken cancellationToken)
    {
        var wallet = await wallets.FindAsync(walletId, cancellationToken) ?? throw new DomainException(InvestmentErrors.WalletNotFound);
        if (wallet.IsArchived)
        {
            throw new DomainException(InvestmentErrors.WalletArchived);
        }
    }

    public static (Money Amount, DateOnly Date) Parse(string? amount, DateOnly? date, string amountField = "amount")
    {
        var parsed = ValueExpressionParser.Parse(amount);
        if (!parsed.IsSuccess)
        {
            throw new DomainException(ValueExpressionErrors.ToDomainError(parsed.Error!, amountField));
        }

        return date is { } d
            ? (parsed.Money, d)
            : throw new DomainException(InvestmentErrors.Field("validation_failed", "date", "Informe a data"));
    }

    public static Money ParseBalance(string? balance)
    {
        var parsed = ValueExpressionParser.Parse(balance, allowNonPositive: true);
        return parsed.IsSuccess ? parsed.Money : throw new DomainException(ValueExpressionErrors.ToDomainError(parsed.Error!, "balance"));
    }

    public EntryStatus Status(string? text, DateOnly date) =>
        string.IsNullOrEmpty(text) ? Entry.DefaultStatus(date, clock.Today) : EntryInput.ParseStatus(text);

    public static string DefaultDescription(bool contribution, string itemName) =>
        contribution ? Truncate($"Aporte em {itemName}") : Truncate($"Saque de {itemName}");

    public async Task<InvestmentMovementResult> ResultAsync(Wallet item, Guid movementId, CancellationToken cancellationToken)
    {
        var detail = await views.DetailAsync(item, null, null, cancellationToken);
        return new InvestmentMovementResult(detail.Statement.Single(s => s.Id == movementId), detail.Item);
    }

    private const int DescriptionMaxLength = 80;

    private static string Truncate(string text) => text.Length <= DescriptionMaxLength ? text : text[..DescriptionMaxLength];
}

/// <summary>
/// Aporte (<paramref name="contribution"/> = true) ou saque. Com carteira vira transferência (muda o saldo da carteira, não é
/// Entrada nem Saída); sem carteira vai para <c>investment_movements</c>.
/// </summary>
public sealed class AddInvestmentFlowHandler(IInvestmentStore store, InvestmentMovementSupport support)
{
    public async Task<InvestmentMovementResult> HandleAsync(Guid investmentId, bool contribution, InvestmentFlowInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        // O item primeiro: id de outro Espaço responde 404, antes de qualquer validação do corpo.
        var item = await support.ActiveItemAsync(investmentId, cancellationToken);
        var (amount, date) = InvestmentMovementSupport.Parse(input.Amount, input.Date);
        Guid id;
        if (input.WalletId is { } walletId && walletId != Guid.Empty)
        {
            await support.EnsureWalletAsync(walletId, cancellationToken);
            var transfer = Transfer.Create(
                contribution ? walletId : item.Id,
                contribution ? item.Id : walletId,
                amount,
                date,
                string.IsNullOrWhiteSpace(input.Description) ? InvestmentMovementSupport.DefaultDescription(contribution, item.Name) : input.Description,
                input.Notes);
            transfer.ChangeStatus(support.Status(input.Status, date));
            store.Add(transfer);
            id = transfer.Id;
        }
        else
        {
            if (input.Status == "planned")
            {
                throw new DomainException(InvestmentErrors.PlannedNeedsWallet);
            }

            var movement = InvestmentMovement.Create(
                item.Id, contribution ? InvestmentMovementKind.Contribution : InvestmentMovementKind.Withdrawal, amount, date, input.Notes);
            store.Add(movement);
            id = movement.Id;
        }

        await store.SaveAsync(cancellationToken);
        return await support.ResultAsync(item, id, cancellationToken);
    }
}

/// <summary>Atualizar valor: grava o saldo informado; a diferença para o saldo calculado é o rendimento (positivo ou negativo).</summary>
public sealed class AddInvestmentValuationHandler(IInvestmentStore store, InvestmentMovementSupport support)
{
    public async Task<InvestmentMovementResult> HandleAsync(Guid investmentId, InvestmentValuationInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var item = await support.ActiveItemAsync(investmentId, cancellationToken);
        var balance = InvestmentMovementSupport.ParseBalance(input.Balance);
        var date = input.Date ?? throw new DomainException(InvestmentErrors.Field("validation_failed", "date", "Informe a data"));
        var movement = InvestmentMovement.Create(item.Id, InvestmentMovementKind.Valuation, balance, date, input.Notes);
        store.Add(movement);
        await store.SaveAsync(cancellationToken);
        return await support.ResultAsync(item, movement.Id, cancellationToken);
    }
}

/// <summary>Prévia de "Atualizar valor" ("Rendeu R$ X desde dd/mm"), sem gravar.</summary>
public sealed class PreviewInvestmentValuationHandler(InvestmentMovementSupport support, InvestmentViewBuilder views)
{
    public async Task<(DateOnly Since, long YieldCents, long BalanceCents)> HandleAsync(
        Guid investmentId, string? balance, DateOnly? date, Guid? excludeMovementId, DateOnly today, CancellationToken cancellationToken)
    {
        var item = await support.ItemAsync(investmentId, cancellationToken);
        var parsed = InvestmentMovementSupport.ParseBalance(balance);
        var (since, yield) = await views.PreviewAsync(item, date ?? today, parsed.Cents, excludeMovementId, cancellationToken);
        return (since, yield, parsed.Cents);
    }
}

/// <summary>Edição de um movimento do item.</summary>
/// <param name="Amount">Valor do aporte/saque, ou o saldo na atualização de valor.</param>
/// <param name="WalletId">Só em aporte/saque com carteira (trocar de carteira); movimento sem carteira não ganha carteira.</param>
public sealed record UpdateInvestmentMovementInput(string? Amount, DateOnly? Date, Guid? WalletId, string? Description, string? Notes, long? Version);

/// <summary>Edita aporte, saque ou atualização de valor; o rendimento dos períodos seguintes muda junto (é sempre calculado).</summary>
public sealed class UpdateInvestmentMovementHandler(IInvestmentStore store, InvestmentMovementSupport support)
{
    public async Task<InvestmentMovementResult> HandleAsync(
        Guid investmentId, Guid movementId, UpdateInvestmentMovementInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var item = await support.ItemAsync(investmentId, cancellationToken);
        var version = input.Version ?? throw new DomainException(InvestmentErrors.Field("validation_failed", "version", "Informe a versão do movimento"));

        if (await store.FindTransferAsync(movementId, cancellationToken) is { } transfer
            && (transfer.FromWalletId == item.Id || transfer.ToWalletId == item.Id))
        {
            var (amount, date) = InvestmentMovementSupport.Parse(input.Amount, input.Date);
            CheckVersion(transfer, version);
            var contribution = transfer.ToWalletId == item.Id;
            var current = contribution ? transfer.FromWalletId : transfer.ToWalletId;
            var walletId = input.WalletId is { } w && w != Guid.Empty ? w : current;
            if (walletId != current)
            {
                await support.EnsureWalletAsync(walletId, cancellationToken);
            }

            var description = string.IsNullOrWhiteSpace(input.Description) ? transfer.Description : input.Description;
            var changed = transfer.AmountCents != amount.Cents || transfer.TransferDate != date || walletId != current
                || description.Trim() != transfer.Description;
            transfer.Update(contribution ? walletId : item.Id, contribution ? item.Id : walletId, amount, date, description, input.Notes);
            if (changed)
            {
                transfer.MarkRecurrenceModified();
            }
        }
        else if (await store.FindMovementAsync(movementId, cancellationToken) is { } movement && movement.InvestmentId == item.Id)
        {
            if (input.WalletId is { } w && w != Guid.Empty)
            {
                throw new DomainException(InvestmentErrors.WalletChangeNotAllowed);
            }

            CheckVersion(movement, version);
            if (movement.Kind == InvestmentMovementKind.Valuation)
            {
                var balance = InvestmentMovementSupport.ParseBalance(input.Amount);
                movement.Update(balance, input.Date ?? throw new DomainException(InvestmentErrors.Field("validation_failed", "date", "Informe a data")), input.Notes);
            }
            else
            {
                var (amount, date) = InvestmentMovementSupport.Parse(input.Amount, input.Date);
                movement.Update(amount, date, input.Notes);
            }
        }
        else
        {
            throw new DomainException(InvestmentErrors.MovementNotFound);
        }

        await store.SaveAsync(cancellationToken);
        return await support.ResultAsync(item, movementId, cancellationToken);
    }

    private void CheckVersion(object entity, long version)
    {
        if (store.VersionOf(entity) != version)
        {
            throw new DomainException(InvestmentErrors.ConcurrencyConflict);
        }

        store.ExpectVersion(entity, version);
    }
}

/// <summary>Exclui (lógico, com Desfazer) um movimento do item.</summary>
public sealed class DeleteInvestmentMovementHandler(IInvestmentStore store, InvestmentMovementSupport support, ICurrentContext context)
{
    public async Task<Guid> HandleAsync(Guid investmentId, Guid movementId, CancellationToken cancellationToken)
    {
        var item = await support.ItemAsync(investmentId, cancellationToken);
        object target = await store.FindTransferAsync(movementId, cancellationToken) is { } t && (t.FromWalletId == item.Id || t.ToWalletId == item.Id)
            ? t
            : await store.FindMovementAsync(movementId, cancellationToken) is { } m && m.InvestmentId == item.Id
                ? m
                : throw new DomainException(InvestmentErrors.MovementNotFound);

        var batchId = context.BeginDeletionBatch();
        store.Remove(target);
        await store.SaveAsync(cancellationToken);
        return batchId;
    }
}

/// <summary>Confirma (ou volta a Previsto) um aporte/saque com carteira: só o efetivado entra no saldo do item e da carteira.</summary>
public sealed class SetInvestmentMovementStatusHandler(IInvestmentStore store, InvestmentMovementSupport support)
{
    public async Task<InvestmentMovementResult> HandleAsync(
        Guid investmentId, Guid movementId, string? status, long? version, CancellationToken cancellationToken)
    {
        var item = await support.ItemAsync(investmentId, cancellationToken);
        var parsed = EntryInput.ParseStatus(status);
        if (await store.FindTransferAsync(movementId, cancellationToken) is not { } transfer
            || (transfer.FromWalletId != item.Id && transfer.ToWalletId != item.Id))
        {
            throw await store.FindMovementAsync(movementId, cancellationToken) is { } m && m.InvestmentId == item.Id
                ? new DomainException(InvestmentErrors.StatusOnlyForTransfers)
                : new DomainException(InvestmentErrors.MovementNotFound);
        }

        if (version is { } v)
        {
            if (store.VersionOf(transfer) != v)
            {
                throw new DomainException(InvestmentErrors.ConcurrencyConflict);
            }

            store.ExpectVersion(transfer, v);
        }

        transfer.ChangeStatus(parsed);
        await store.SaveAsync(cancellationToken);
        return await support.ResultAsync(item, movementId, cancellationToken);
    }
}
