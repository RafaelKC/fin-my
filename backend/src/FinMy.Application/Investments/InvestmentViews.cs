using FinMy.Application.Abstractions;
using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Investments;
using FinMy.Domain.Wallets;

namespace FinMy.Application.Investments;

/// <summary>Um item na lista ou no detalhe (issue #287): saldo, previsto, rendimento do período e meta.</summary>
/// <param name="BalanceCents">Saldo atual: o último valor conhecido mais os aportes e saques efetivados depois dele.</param>
/// <param name="PlannedBalanceCents">Saldo mais os aportes menos os saques ainda Previstos.</param>
/// <param name="InvestedCents">Total aportado líquido: saldo inicial + aportes − saques efetivados.</param>
public sealed record InvestmentItemView(
    Guid Id,
    string Name,
    InvestmentType Type,
    string Color,
    string? Bank,
    long InitialBalanceCents,
    DateOnly InitialBalanceDate,
    long BalanceCents,
    long PlannedBalanceCents,
    long InvestedCents,
    DateOnly? LastValuationDate,
    long? GoalCents,
    DateOnly? GoalDate,
    bool Archived,
    long Version,
    InvestmentPeriodResult Period);

/// <summary>Lista: total guardado (itens ativos), total rendido no período e os itens.</summary>
public sealed record InvestmentListView(DateOnly From, DateOnly To, long SavedCents, long YieldCents, IReadOnlyList<InvestmentItemView> Items);

/// <summary>Linha do extrato do item: aporte, saque ou atualização de valor.</summary>
/// <param name="Source"><c>transfer</c> (passou por carteira) ou <c>movement</c>.</param>
/// <param name="Kind"><c>contribution</c>, <c>withdrawal</c> ou <c>valuation</c>.</param>
/// <param name="AmountCents">Valor do aporte/saque (positivo) ou o saldo informado na atualização.</param>
/// <param name="YieldCents">Só na atualização: quanto rendeu desde o valor anterior.</param>
public sealed record InvestmentStatementItem(
    Guid Id,
    string Source,
    string Kind,
    long AmountCents,
    DateOnly Date,
    EntryStatus Status,
    Guid? WalletId,
    string? Description,
    string? Notes,
    long? YieldCents,
    Guid? RecurrenceId,
    DateTimeOffset CreatedAt,
    Channel CreatedVia,
    long Version);

/// <summary>Detalhe do item: o item com o período, o gráfico e o extrato (mais recente primeiro).</summary>
public sealed record InvestmentDetailView(
    DateOnly From,
    DateOnly To,
    InvestmentItemView Item,
    IReadOnlyList<InvestmentSeriesPoint> Series,
    IReadOnlyList<InvestmentStatementItem> Statement);

/// <summary>Monta as visões dos itens a partir do razão (<see cref="InvestmentLedger"/>) com o <see cref="InvestmentPerformance"/>.</summary>
public sealed class InvestmentViewBuilder(IInvestmentStore store, IClock clock)
{
    public const string TransferSource = "transfer";
    public const string MovementSource = "movement";

    /// <summary>Período pedido; sem datas, do primeiro dia do mês de hoje até hoje.</summary>
    public (DateOnly From, DateOnly To) ResolvePeriod(DateOnly? from, DateOnly? to)
    {
        var today = clock.Today;
        var end = to ?? today;
        var start = from ?? new DateOnly(end.Year, end.Month, 1);
        if (start > end)
        {
            throw new DomainException(InvestmentErrors.InvalidPeriod);
        }

        return (start, end);
    }

    public async Task<InvestmentListView> ListAsync(bool? archived, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        var (start, end) = ResolvePeriod(from, to);
        var items = await store.ListAsync(archived, cancellationToken);
        var ledger = await store.LoadLedgerAsync(items.Select(i => i.Id).ToList(), cancellationToken);
        var views = items.Select(i => Build(i, ledger, start, end)).ToList();

        return new InvestmentListView(
            start,
            end,
            views.Where(v => !v.Archived).Sum(v => v.BalanceCents),
            views.Sum(v => v.Period.YieldCents),
            views);
    }

    public async Task<InvestmentDetailView> DetailAsync(Wallet item, DateOnly? from, DateOnly? to, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(item);

        var (start, end) = ResolvePeriod(from, to);
        var ledger = await store.LoadLedgerAsync([item.Id], cancellationToken);
        var view = Build(item, ledger, start, end);
        var (initial, flows, valuations) = Inputs(item, ledger);

        var valuationRows = ledger.Movements.Where(m => m.InvestmentId == item.Id && m.Kind == InvestmentMovementKind.Valuation).ToList();
        var yields = InvestmentPerformance.ValuationYields(initial, flows, valuationRows.Select(m => new InvestmentMark(m.Date, m.AmountCents)).ToList());
        var yieldById = valuationRows.Select((m, i) => (m.Id, yields[i])).ToDictionary(x => x.Id, x => x.Item2);

        var statement = ledger.Transfers.Where(t => t.InvestmentId == item.Id)
            .Select(t => new InvestmentStatementItem(
                t.Id, TransferSource, t.Cents > 0 ? "contribution" : "withdrawal", Math.Abs(t.Cents), t.Date, t.Status, t.WalletId,
                t.Description, t.Notes, null, t.RecurrenceId, t.CreatedAt, t.CreatedVia, t.Version))
            .Concat(ledger.Movements.Where(m => m.InvestmentId == item.Id)
                .Select(m => new InvestmentStatementItem(
                    m.Id, MovementSource, KindText(m.Kind), m.AmountCents, m.Date, EntryStatus.Settled, null, null, m.Notes,
                    m.Kind == InvestmentMovementKind.Valuation ? yieldById[m.Id] : null, null, m.CreatedAt, m.CreatedVia, m.Version)))
            .OrderByDescending(s => s.Date).ThenByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id)
            .ToList();

        return new InvestmentDetailView(start, end, view, InvestmentPerformance.Series(initial, flows, valuations), statement);
    }

    /// <summary>Prévia de "Atualizar valor" (sem gravar), ignorando a atualização <paramref name="excludeMovementId"/> (edição).</summary>
    public async Task<(DateOnly Since, long YieldCents)> PreviewAsync(
        Wallet item, DateOnly date, long balanceCents, Guid? excludeMovementId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(item);

        var ledger = await store.LoadLedgerAsync([item.Id], cancellationToken);
        if (excludeMovementId is { } excluded)
        {
            ledger = ledger with { Movements = ledger.Movements.Where(m => m.Id != excluded).ToList() };
        }

        var (initial, flows, valuations) = Inputs(item, ledger);
        return InvestmentPerformance.Preview(initial, flows, valuations, date, balanceCents);
    }

    public static string KindText(InvestmentMovementKind kind) => kind switch
    {
        InvestmentMovementKind.Contribution => "contribution",
        InvestmentMovementKind.Withdrawal => "withdrawal",
        _ => "valuation",
    };

    public static string TypeText(InvestmentType type) => type switch
    {
        InvestmentType.Reserve => "reserve",
        InvestmentType.FixedIncome => "fixed_income",
        InvestmentType.StocksFunds => "stocks_funds",
        _ => "other",
    };

    public static InvestmentType ParseType(string? text) => text switch
    {
        "reserve" => InvestmentType.Reserve,
        "fixed_income" => InvestmentType.FixedIncome,
        "stocks_funds" => InvestmentType.StocksFunds,
        "other" => InvestmentType.Other,
        _ => throw new DomainException(InvestmentErrors.Field(
            "investment.type_invalid", "type", "Escolha reserva, renda fixa, ações/fundos ou outro")),
    };

    private InvestmentItemView Build(Wallet item, InvestmentLedger ledger, DateOnly from, DateOnly to)
    {
        var (initial, flows, valuations) = Inputs(item, ledger);
        var planned = ledger.Transfers.Where(t => t.InvestmentId == item.Id && t.Status == EntryStatus.Planned).Sum(t => t.Cents);
        var balance = InvestmentPerformance.CurrentBalance(initial, flows, valuations);

        return new InvestmentItemView(
            item.Id,
            item.Name,
            item.InvestmentType!.Value,
            item.Color,
            item.Bank,
            item.InitialBalanceCents,
            item.InitialBalanceDate,
            balance,
            balance + planned,
            item.InitialBalanceCents + flows.Sum(f => f.Cents),
            valuations.Count == 0 ? null : valuations.Max(v => v.Date),
            item.GoalCents,
            item.GoalDate,
            item.IsArchived,
            store.VersionOf(item),
            InvestmentPerformance.Period(initial, flows, valuations, from, to));
    }

    private static (InvestmentMark Initial, List<InvestmentFlow> Flows, List<InvestmentMark> Valuations) Inputs(Wallet item, InvestmentLedger ledger)
    {
        var flows = ledger.Transfers
            .Where(t => t.InvestmentId == item.Id && t.Status == EntryStatus.Settled)
            .Select(t => new InvestmentFlow(t.Date, t.Cents))
            .Concat(ledger.Movements
                .Where(m => m.InvestmentId == item.Id && m.Kind != InvestmentMovementKind.Valuation)
                .Select(m => new InvestmentFlow(m.Date, m.Kind == InvestmentMovementKind.Contribution ? m.AmountCents : -m.AmountCents)))
            .ToList();
        var valuations = ledger.Movements
            .Where(m => m.InvestmentId == item.Id && m.Kind == InvestmentMovementKind.Valuation)
            .OrderBy(m => m.Date).ThenBy(m => m.CreatedAt)
            .Select(m => new InvestmentMark(m.Date, m.AmountCents))
            .ToList();
        return (new InvestmentMark(item.InitialBalanceDate, item.InitialBalanceCents), flows, valuations);
    }
}
