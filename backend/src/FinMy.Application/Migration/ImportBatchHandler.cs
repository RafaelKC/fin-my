using FinMy.Application.Cards;
using FinMy.Application.Entries;
using FinMy.Application.Transfers;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Migration;

public sealed record ImportEntry(
    string? Kind, string? Description, string? Amount, DateOnly? Date, Guid? WalletId, string? Status, Guid? CategoryId,
    IReadOnlyList<Guid>? TagIds, string? Notes, string? ReferenceMonth);

public sealed record ImportTransfer(Guid? FromWalletId, Guid? ToWalletId, string? Amount, DateOnly? Date, string? Description);

/// <param name="DueMonth">Fatura (mês de vencimento, AAAA-MM) onde a compra deve ficar; ausente = a da regra de fechamento.</param>
public sealed record ImportPurchase(
    Guid? CreditCardId, string? Description, string? Amount, string? Nature, DateOnly? Date, string? DueMonth, Guid? CategoryId,
    IReadOnlyList<Guid>? TagIds, string? Notes);

public sealed record ImportPayment(Guid? CreditCardId, string? DueMonth, string? Amount, DateOnly? Date, Guid? WalletId);

public sealed record ImportBatchCommand(
    IReadOnlyList<ImportEntry>? Entries, IReadOnlyList<ImportTransfer>? Transfers, IReadOnlyList<ImportPurchase>? Purchases,
    IReadOnlyList<ImportPayment>? Payments);

public sealed record ImportItemError(string Type, int Index, string Code, string Message);

public sealed record ImportBatchResult(
    int Entries, int Transfers, int Purchases, int Payments, IReadOnlyList<ImportItemError> Errors, IReadOnlyList<string> Warnings);

/// <summary>
/// Importa um lote (migração de outro app) com as mesmas regras do app: lançamentos, transferências, compras no cartão
/// (colocadas na fatura pedida) e pagamentos de fatura, nessa ordem. Item com erro não para o lote: volta em <c>errors</c>
/// com o índice. Pagamento acima do restante da fatura é limitado ao restante e avisado em <c>warnings</c>.
/// </summary>
public sealed class ImportBatchHandler(
    CreateEntryHandler createEntry,
    CreateTransferHandler createTransfer,
    CreateCardPurchaseHandler createPurchase,
    MoveCardPurchaseHandler movePurchase,
    RegisterInvoicePaymentHandler registerPayment,
    GetInvoiceHandler getInvoice)
{
    public const int MaxItems = 400;

    public async Task<ImportBatchResult> HandleAsync(ImportBatchCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        var total = (command.Entries?.Count ?? 0) + (command.Transfers?.Count ?? 0) + (command.Purchases?.Count ?? 0) + (command.Payments?.Count ?? 0);
        if (total > MaxItems)
        {
            throw new DomainException(new DomainError("import.too_many", $"Envie no máximo {MaxItems} itens por lote.", DomainErrorKind.Validation));
        }

        var errors = new List<ImportItemError>();
        var warnings = new List<string>();
        int entries = 0, transfers = 0, purchases = 0, payments = 0;

        foreach (var (e, i) in (command.Entries ?? []).Select((e, i) => (e, i)))
        {
            if (await TryAsync("entry", i, errors, () => createEntry.HandleAsync(
                new CreateEntryCommand(e.Kind, e.Description, e.Amount, e.Date, e.WalletId, e.Status, e.ReferenceMonth, e.Notes, e.TagIds, e.CategoryId),
                cancellationToken)))
            {
                entries++;
            }
        }

        foreach (var (t, i) in (command.Transfers ?? []).Select((t, i) => (t, i)))
        {
            if (await TryAsync("transfer", i, errors, () => createTransfer.HandleAsync(
                new TransferInput(t.FromWalletId, t.ToWalletId, t.Amount, t.Date, t.Description, null), cancellationToken)))
            {
                transfers++;
            }
        }

        foreach (var (p, i) in (command.Purchases ?? []).Select((p, i) => (p, i)))
        {
            if (await TryAsync("purchase", i, errors, async () =>
            {
                var result = await createPurchase.HandleAsync(
                    new CreateCardPurchaseCommand(p.Description, p.Amount, p.Nature ?? "debit", p.Date, p.CreditCardId, p.Notes, null, true, p.TagIds, p.CategoryId),
                    cancellationToken);
                var created = result.Purchases[0];
                if (!string.IsNullOrWhiteSpace(p.DueMonth))
                {
                    var target = InvoiceInput.ParseMonth(p.DueMonth);
                    var steps = MonthsBetween(created.DueMonth, target);
                    for (var s = 0; s < Math.Abs(steps); s++)
                    {
                        await movePurchase.HandleAsync(new MoveCardPurchaseCommand(created.Id, steps > 0 ? "next" : "previous", "this"), cancellationToken);
                    }
                }

                return result;
            }))
            {
                purchases++;
            }
        }

        foreach (var (p, i) in (command.Payments ?? []).Select((p, i) => (p, i)))
        {
            if (await TryAsync("payment", i, errors, async () =>
            {
                var requested = CardPurchaseInput.ParsePositiveAmount(p.Amount);
                var invoice = await getInvoice.HandleAsync(p.CreditCardId ?? Guid.Empty, p.DueMonth, null, cancellationToken);
                var amount = requested;
                if (requested.Cents > invoice.Summary.RemainingCents)
                {
                    warnings.Add($"payment[{i}]: pagamento de {requested.Cents} centavos limitado ao restante da fatura {p.DueMonth} ({invoice.Summary.RemainingCents}).");
                    amount = Money.FromCents(invoice.Summary.RemainingCents);
                }

                return await registerPayment.HandleAsync(
                    new RegisterInvoicePaymentCommand(p.CreditCardId ?? Guid.Empty, p.DueMonth, MoneyText(amount), p.Date, p.WalletId), cancellationToken);
            }))
            {
                payments++;
            }
        }

        return new ImportBatchResult(entries, transfers, purchases, payments, errors, warnings);
    }

    private static async Task<bool> TryAsync<T>(string type, int index, List<ImportItemError> errors, Func<Task<T>> action)
    {
        try
        {
            await action();
            return true;
        }
        catch (DomainException ex)
        {
            errors.Add(new ImportItemError(type, index, ex.Error.Code, ex.Error.Message));
            return false;
        }
    }

    private static int MonthsBetween(YearMonth from, YearMonth to) => ((to.Year - from.Year) * 12) + (to.Month - from.Month);

    private static string MoneyText(Money amount) =>
        (amount.Cents / 100).ToString(System.Globalization.CultureInfo.InvariantCulture) + "," + (amount.Cents % 100).ToString("00", System.Globalization.CultureInfo.InvariantCulture);
}
