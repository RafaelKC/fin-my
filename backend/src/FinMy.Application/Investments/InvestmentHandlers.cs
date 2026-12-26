using FinMy.Application.Abstractions;
using FinMy.Domain.Common;
using FinMy.Domain.Monetary;
using FinMy.Domain.Wallets;

namespace FinMy.Application.Investments;

/// <summary>Campos editáveis do item (issue #287); valores são expressões (RT-05).</summary>
/// <param name="Type"><c>reserve</c>, <c>fixed_income</c>, <c>stocks_funds</c> ou <c>other</c>.</param>
/// <param name="GoalAmount">Meta opcional (vazio = sem meta).</param>
public sealed record InvestmentInput(
    string? Name,
    string? Type,
    string? Color,
    string? Bank,
    string? InitialBalance,
    DateOnly? InitialBalanceDate,
    string? GoalAmount,
    DateOnly? GoalDate);

internal static class InvestmentInputParser
{
    public static (string Name, Domain.Investments.InvestmentType Type, string Color, Money Initial, DateOnly Date, Money? Goal) Parse(InvestmentInput input)
    {
        ArgumentNullException.ThrowIfNull(input);

        var type = InvestmentViewBuilder.ParseType(input.Type);
        var initial = ValueExpressionParser.Parse(string.IsNullOrWhiteSpace(input.InitialBalance) ? "0" : input.InitialBalance, allowNonPositive: true);
        if (!initial.IsSuccess)
        {
            throw new DomainException(ValueExpressionErrors.ToDomainError(initial.Error!, "initialBalance"));
        }

        if (input.InitialBalanceDate is null)
        {
            throw new DomainException(InvestmentErrors.Field("validation_failed", "initialBalanceDate", "Informe a data do saldo inicial"));
        }

        Money? goal = null;
        if (!string.IsNullOrWhiteSpace(input.GoalAmount))
        {
            var parsed = ValueExpressionParser.Parse(input.GoalAmount);
            goal = parsed.IsSuccess ? parsed.Money : throw new DomainException(ValueExpressionErrors.ToDomainError(parsed.Error!, "goalAmount"));
        }

        return (input.Name ?? string.Empty, type, input.Color ?? string.Empty, initial.Money, input.InitialBalanceDate.Value, goal);
    }
}

/// <summary>Cria um item de investimento ou reserva: fora do saldo total, nunca principal.</summary>
public sealed class CreateInvestmentHandler(IInvestmentStore store, InvestmentViewBuilder views)
{
    public async Task<InvestmentItemView> HandleAsync(InvestmentInput input, CancellationToken cancellationToken)
    {
        var (name, type, color, initial, date, goal) = InvestmentInputParser.Parse(input);
        var item = Wallet.CreateInvestment(name, type, color, initial, date);
        item.ChangeBank(input.Bank);
        item.ChangeGoal(goal, input.GoalDate);
        store.Add(item);
        await store.SaveAsync(cancellationToken);

        return (await views.DetailAsync(item, null, null, cancellationToken)).Item;
    }
}

/// <summary>Edita o item com <c>version</c>; mudar o saldo inicial recalcula o rendimento do primeiro trecho.</summary>
public sealed class UpdateInvestmentHandler(IInvestmentStore store, InvestmentViewBuilder views)
{
    public async Task<InvestmentItemView> HandleAsync(Guid id, InvestmentInput input, long? version, CancellationToken cancellationToken)
    {
        var item = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);
        var (name, type, color, initial, date, goal) = InvestmentInputParser.Parse(input);
        if (version is null)
        {
            throw new DomainException(InvestmentErrors.Field("validation_failed", "version", "Informe a versão do investimento"));
        }

        if (store.VersionOf(item) != version)
        {
            throw new DomainException(InvestmentErrors.ConcurrencyConflict);
        }

        if (initial.Cents < 0)
        {
            throw new DomainException(InvestmentErrors.Field("investment.balance_negative", "initialBalance", "O saldo inicial não pode ser negativo"));
        }

        store.ExpectVersion(item, version.Value);
        item.Rename(name);
        item.ChangeInvestmentType(type);
        item.ChangeColor(color);
        item.ChangeBank(input.Bank);
        item.ChangeInitialBalance(initial, date);
        item.ChangeGoal(goal, input.GoalDate);
        await store.SaveAsync(cancellationToken);

        return (await views.DetailAsync(item, null, null, cancellationToken)).Item;
    }
}

/// <summary>Arquiva ou desarquiva o item. Arquivado continua no histórico, mas sai do total guardado e não recebe movimentos.</summary>
public sealed class ArchiveInvestmentHandler(IInvestmentStore store, InvestmentViewBuilder views, IClock clock)
{
    public async Task<InvestmentItemView> HandleAsync(Guid id, bool archive, CancellationToken cancellationToken)
    {
        var item = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);
        if (archive)
        {
            item.Archive(clock.UtcNow);
        }
        else
        {
            item.Unarchive();
        }

        await store.SaveAsync(cancellationToken);
        return (await views.DetailAsync(item, null, null, cancellationToken)).Item;
    }
}

/// <summary>Exclui um item sem nenhum movimento; com movimentos, só arquivando.</summary>
public sealed class DeleteInvestmentHandler(IInvestmentStore store)
{
    public async Task HandleAsync(Guid id, CancellationToken cancellationToken)
    {
        var item = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);
        if (await store.HasActivityAsync(id, cancellationToken))
        {
            throw new DomainException(InvestmentErrors.HasActivityArchiveInstead);
        }

        store.Remove(item);
        await store.SaveAsync(cancellationToken);
    }
}

/// <summary>Lista os itens com o rendimento do período (padrão: o mês de hoje até hoje).</summary>
public sealed class ListInvestmentsHandler(InvestmentViewBuilder views)
{
    public Task<InvestmentListView> HandleAsync(string? archived, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        bool? filter = archived switch
        {
            null or "" or "false" => false,
            "true" => true,
            "all" => null,
            _ => throw new DomainException(InvestmentErrors.Field("validation_failed", "archived", "Use false, true ou all.")),
        };

        return views.ListAsync(filter, from, to, cancellationToken);
    }
}

/// <summary>Detalhe do item: período, gráfico e extrato.</summary>
public sealed class GetInvestmentHandler(IInvestmentStore store, InvestmentViewBuilder views)
{
    public async Task<InvestmentDetailView> HandleAsync(Guid id, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        var item = await store.FindAsync(id, cancellationToken) ?? throw new DomainException(InvestmentErrors.NotFound);
        return await views.DetailAsync(item, from, to, cancellationToken);
    }
}
