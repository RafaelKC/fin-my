using FinMy.Application.Abstractions;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;
using FinMy.Domain.Recurrences;
using FinMy.Domain.Transfers;

namespace FinMy.Application.Investments;

/// <summary>Resultado da conversão: quantas Saídas viraram aporte e o item recalculado.</summary>
public sealed record InvestmentConversionResult(int ConvertedCount, InvestmentItemView Investment, Guid? RecurrenceId);

/// <summary>
/// "Converter Saída em aporte" (issue #287), para quem já lançava a reserva como Saída. Cada Saída vira uma transferência da mesma
/// carteira para o item, com a mesma data, valor, descrição e situação, e a Saída é excluída na mesma transação: nada fica
/// duplicado nem conta como gasto. Na recorrência inteira, a própria recorrência passa a ser de aporte (o gerador continua de
/// onde parou, sem recriar meses) e todas as ocorrências viram aportes ligados a ela.
/// </summary>
public sealed class ConvertToContributionHandler(
    IInvestmentStore store,
    IRecurrenceStore recurrences,
    InvestmentMovementSupport support,
    InvestmentViewBuilder views,
    ICurrentContext context)
{
    public async Task<InvestmentConversionResult> ConvertEntryAsync(Guid investmentId, Guid entryId, CancellationToken cancellationToken)
    {
        var item = await support.ActiveItemAsync(investmentId, cancellationToken);
        var entry = await recurrences.FindEntryAsync(entryId, cancellationToken) ?? throw new DomainException(InvestmentErrors.EntryNotFound);
        if (entry.Kind != EntryKind.Expense)
        {
            throw new DomainException(InvestmentErrors.EntryNotExpense);
        }

        context.BeginDeletionBatch();
        await using (var transaction = await store.BeginTransactionAsync(cancellationToken))
        {
            // Uma ocorrência avulsa deixa de ser da recorrência de Saída: vira um aporte comum.
            store.Add(ToTransfer(entry, item.Id, link: false));
            recurrences.Remove(entry);
            await store.SaveAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        return new InvestmentConversionResult(1, (await views.DetailAsync(item, null, null, cancellationToken)).Item, null);
    }

    public async Task<InvestmentConversionResult> ConvertRecurrenceAsync(Guid investmentId, Guid recurrenceId, CancellationToken cancellationToken)
    {
        var item = await support.ActiveItemAsync(investmentId, cancellationToken);
        var recurrence = await recurrences.FindAsync(recurrenceId, cancellationToken) ?? throw new DomainException(InvestmentErrors.RecurrenceNotFound);
        if (recurrence.Kind != RecurrenceKind.Expense)
        {
            throw new DomainException(InvestmentErrors.Field("recurrence.not_expense", "recurrenceId", "Só uma recorrência de Saída pode virar aporte"));
        }

        recurrence.ConvertToContribution(item.Id);

        context.BeginDeletionBatch();
        int converted;
        await using (var transaction = await store.BeginTransactionAsync(cancellationToken))
        {
            await recurrences.ReplaceTagsAsync(recurrence, [], cancellationToken);
            var occurrences = await recurrences.ListEntryOccurrencesAsync(recurrence.Id, cancellationToken);
            foreach (var entry in occurrences)
            {
                store.Add(ToTransfer(entry, item.Id, link: true));
                recurrences.Remove(entry);
            }

            converted = occurrences.Count;
            await store.SaveAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }

        return new InvestmentConversionResult(converted, (await views.DetailAsync(item, null, null, cancellationToken)).Item, recurrence.Id);
    }

    private static Transfer ToTransfer(Entry entry, Guid investmentId, bool link)
    {
        var transfer = Transfer.Create(entry.WalletId, investmentId, entry.Amount, entry.EntryDate, entry.Description, entry.Notes);
        transfer.ChangeStatus(entry.Status);
        if (link && entry.RecurrenceId is { } recurrenceId && entry.RecurrenceMonth is { } month)
        {
            transfer.LinkToRecurrence(recurrenceId, YearMonth.From(month));
            if (entry.RecurrenceModified)
            {
                transfer.MarkRecurrenceModified();
            }
        }

        return transfer;
    }
}
