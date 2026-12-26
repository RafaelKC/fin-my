using System.ComponentModel;
using FinMy.Application.Abstractions;
using FinMy.Application.Catalog;
using FinMy.Application.Entries;
using FinMy.Application.Investments;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FinMy.Api.Mcp.Tools;

/// <summary>
/// Investimentos e reservas (issue #287): <c>get_investments</c>, <c>contribute_investment</c>, <c>withdraw_investment</c> e
/// <c>update_investment_value</c>. Os mesmos handlers das rotas <c>/investments</c>; o item é achado pelo nome.
/// </summary>
[McpServerToolType]
public sealed class InvestmentTools(
    ListInvestmentsHandler list,
    AddInvestmentFlowHandler flows,
    AddInvestmentValuationHandler valuations,
    CatalogResolver catalog,
    McpIdempotency idempotency,
    IClock clock)
{
    [McpServerTool(Name = "get_investments", Title = "Investimentos e reservas", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("Lista os investimentos e reservas ativos: total guardado (nunca entra no saldo total), saldo de cada item, quanto rendeu no período em R$ e % (rate é fração: 0.0103 = 1,03%; null = sem base), última atualização de valor e meta. Padrão do período: do dia 1 do mês de hoje até hoje.")]
    public Task<CallToolResult> GetInvestments(
        [Description("Início do período, AAAA-MM-DD.")] string? from = null,
        [Description("Fim do período, AAAA-MM-DD.")] string? to = null,
        CancellationToken cancellationToken = default) => McpResult.RunAsync(async () =>
    {
        var view = await list.HandleAsync(null, McpArgs.Date(from, "from"), McpArgs.Date(to, "to"), cancellationToken);
        return new McpObject()
            .Set("today", clock.Today)
            .Set("from", view.From)
            .Set("to", view.To)
            .Money("saved", view.SavedCents)
            .Money("yield", view.YieldCents)
            .Set("items", view.Items.Select(Item).ToList());
    });

    [McpServerTool(Name = "contribute_investment", Title = "Aportar", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Registra um aporte num investimento ou reserva. Com `wallet`, o dinheiro sai da carteira (como transferência: não é Saída nem gasto); sem carteira, é dinheiro que já estava fora do app. Data futura fica Prevista (só entra no saldo ao ser confirmada).")]
    public Task<CallToolResult> Contribute(
        [Description("Nome do investimento (veja get_investments).")] string investment,
        [Description("Valor em reais como texto, ex.: \"100,00\".")] string amount,
        [Description("Nome da carteira de onde sai o dinheiro. Vazio = sem carteira.")] string? wallet = null,
        [Description("Data AAAA-MM-DD. Padrão: hoje.")] string? date = null,
        [Description("`planned` ou `settled`. Padrão: pela data. Previsto só com carteira.")] string? status = null,
        [Description("Observação.")] string? notes = null,
        [Description("UUID opcional; repetir o mesmo requestId com os mesmos dados não registra de novo.")] string? requestId = null,
        CancellationToken cancellationToken = default) =>
        FlowAsync(true, investment, amount, wallet, date, status, notes, requestId, cancellationToken);

    [McpServerTool(Name = "withdraw_investment", Title = "Sacar", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Registra um saque de um investimento ou reserva. Com `wallet`, o dinheiro volta para a carteira (como transferência: não é Entrada nem receita); sem carteira, sai do app.")]
    public Task<CallToolResult> Withdraw(
        [Description("Nome do investimento (veja get_investments).")] string investment,
        [Description("Valor em reais como texto, ex.: \"100,00\".")] string amount,
        [Description("Nome da carteira que recebe o dinheiro. Vazio = sem carteira.")] string? wallet = null,
        [Description("Data AAAA-MM-DD. Padrão: hoje.")] string? date = null,
        [Description("`planned` ou `settled`. Padrão: pela data. Previsto só com carteira.")] string? status = null,
        [Description("Observação.")] string? notes = null,
        [Description("UUID opcional; repetir o mesmo requestId com os mesmos dados não registra de novo.")] string? requestId = null,
        CancellationToken cancellationToken = default) =>
        FlowAsync(false, investment, amount, wallet, date, status, notes, requestId, cancellationToken);

    [McpServerTool(Name = "update_investment_value", Title = "Atualizar valor", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Informa quanto o investimento vale agora: o saldo passa a ser esse e a diferença é o rendimento (pode ser negativo). A resposta traz o rendimento desde a atualização anterior.")]
    public Task<CallToolResult> UpdateValue(
        [Description("Nome do investimento (veja get_investments).")] string investment,
        [Description("Quanto o item tem agora, em reais como texto, ex.: \"1.313,00\".")] string balance,
        [Description("Data AAAA-MM-DD. Padrão: hoje.")] string? date = null,
        [Description("Observação.")] string? notes = null,
        [Description("UUID opcional; repetir o mesmo requestId com os mesmos dados não registra de novo.")] string? requestId = null,
        CancellationToken cancellationToken = default) =>
        idempotency.RunAsync(requestId, "update_investment_value", new { investment, balance, date, notes }, async () =>
        {
            var id = await ResolveAsync(investment, cancellationToken);
            var result = await valuations.HandleAsync(
                id, new InvestmentValuationInput(balance, McpArgs.Date(date, "date") ?? clock.Today, McpArgs.NullIfBlank(notes)), cancellationToken);
            return Result(result);
        }, cancellationToken);

    private Task<CallToolResult> FlowAsync(
        bool contribution, string investment, string amount, string? wallet, string? date, string? status, string? notes, string? requestId,
        CancellationToken cancellationToken) =>
        idempotency.RunAsync(requestId, contribution ? "contribute_investment" : "withdraw_investment", new { investment, amount, wallet, date, status, notes }, async () =>
        {
            var id = await ResolveAsync(investment, cancellationToken);
            Guid? walletId = McpArgs.NullIfBlank(wallet) is { } name ? await catalog.ResolveWalletAsync(name, "wallet", cancellationToken) : null;
            var result = await flows.HandleAsync(
                id,
                contribution,
                new InvestmentFlowInput(amount, McpArgs.Date(date, "date") ?? clock.Today, walletId, McpArgs.NullIfBlank(status), null, McpArgs.NullIfBlank(notes)),
                cancellationToken);
            return Result(result);
        }, cancellationToken);

    private async Task<Guid> ResolveAsync(string name, CancellationToken cancellationToken)
    {
        var items = (await list.HandleAsync("false", null, null, cancellationToken)).Items;
        return CatalogResolver.PickInvestment(items.Select(i => (i.Id, i.Name)), name, "investment");
    }

    private static McpObject Result(InvestmentMovementResult r) => new McpObject()
        .Set("movement", new McpObject()
            .Set("id", r.Movement.Id)
            .Set("kind", r.Movement.Kind)
            .Set("date", r.Movement.Date)
            .Set("status", EntryInput.ToText(r.Movement.Status))
            .Set("viaWallet", r.Movement.WalletId is not null)
            .Money("amount", r.Movement.AmountCents)
            .Set("yieldSincePreviousCents", r.Movement.YieldCents))
        .Set("investment", Item(r.Investment));

    private static McpObject Item(InvestmentItemView i) => new McpObject()
        .Set("id", i.Id)
        .Set("name", i.Name)
        .Set("type", InvestmentViewBuilder.TypeText(i.Type))
        .Money("balance", i.BalanceCents)
        .Money("plannedBalance", i.PlannedBalanceCents)
        .Money("invested", i.InvestedCents)
        .Money("periodYield", i.Period.YieldCents)
        .Set("periodRate", i.Period.Rate)
        .Set("periodStartValueDate", i.Period.StartDate)
        .Set("periodEndValueDate", i.Period.EndDate)
        .Set("lastValuationDate", i.LastValuationDate)
        .Set("goalCents", i.GoalCents)
        .Set("goalDate", i.GoalDate);
}
