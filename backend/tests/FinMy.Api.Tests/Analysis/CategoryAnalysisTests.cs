using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Analysis;

/// <summary>
/// <c>GET /analysis/categories</c> (#275, #274): gasto = Saídas das carteiras + compras no cartão pela fatura; pagamento de fatura e
/// transferências não entram. "Hoje" é 20/03/2026; cartão Azul fecha dia 18 e vence dia 25.
/// </summary>
public class CategoryAnalysisTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Url = "/api/v1/analysis/categories";

    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 3, 20));

    private static async Task<Guid> PostAsync(HttpClient http, string url, object body)
    {
        var response = await http.PostAsJsonAsync(url, body);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return (await response.JsonAsync()).GetProperty("id").GetGuid();
    }

    private static async Task PurchaseAsync(HttpClient http, object body)
    {
        var response = await http.PostAsJsonAsync("/api/v1/card-purchases", body);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Soma_por_categoria_cartao_e_debito_sem_contar_pagamento_de_fatura_nem_transferencia()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CreateWalletAsync(http, "Azul");
        var verde = await CreateWalletAsync(http, "Verde");
        var card = await CreateCardAsync(http, "Azul", azul.Id);
        var mercado = await PostAsync(http, "/api/v1/categories", new { name = "Mercado", kind = "expense", icon = "shopping-cart", color = "#2E7D6B" });

        // Débito: uma saída paga com categoria e uma prevista sem categoria; uma entrada.
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Feira", amount = "100", date = "2026-03-05", walletId = azul.Id, status = "settled", categoryId = mercado });
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Luz", amount = "80", date = "2026-03-15", walletId = azul.Id, status = "planned" });
        await PostAsync(http, "/api/v1/entries", new { kind = "income", description = "Salário", amount = "5000", date = "2026-03-05", walletId = azul.Id, status = "settled" });

        // Cartão: compra de 02/03 cai na fatura que vence em 25/03; um estorno abate.
        await PurchaseAsync(http, new { description = "Supermercado", amount = "300", date = "2026-03-02", creditCardId = card.Id, categoryId = mercado });
        await PurchaseAsync(http, new { description = "Estorno", amount = "50", date = "2026-03-03", creditCardId = card.Id, nature = "credit", categoryId = mercado });

        // Pagamento da fatura e transferência não são gasto.
        (await http.PostAsJsonAsync($"{CardsUrl}/{card.Id}/invoices/2026-03/payments", new { })).IsSuccessStatusCode.ShouldBeTrue();
        await PostAsync(http, "/api/v1/transfers", new { fromWalletId = azul.Id, toWalletId = verde.Id, amount = "200", date = "2026-03-10" });

        var response = await http.GetAsync($"{Url}?from=2026-03&to=2026-03");
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        var body = await response.JsonAsync();
        var items = body.GetProperty("items").EnumerateArray().ToList();
        var categories = body.GetProperty("categories").EnumerateArray().ToList();
        var saida = categories.Single(c => c.GetProperty("isDefault").GetBoolean() && c.GetProperty("kind").GetString() == "expense").GetProperty("id").GetGuid();

        long Sum(string kind, string source, Guid category, string field = "cents") =>
            items.Where(i => i.GetProperty("kind").GetString() == kind && i.GetProperty("source").GetString() == source
                    && i.GetProperty("categoryId").GetGuid() == category)
                .Sum(i => i.GetProperty(field).GetInt64());

        Sum("expense", "card", mercado).ShouldBe(25000);
        Sum("expense", "wallet", mercado).ShouldBe(10000);
        Sum("expense", "wallet", saida).ShouldBe(8000);
        Sum("expense", "wallet", saida, "settledCents").ShouldBe(0);
        items.Where(i => i.GetProperty("kind").GetString() == "income").Sum(i => i.GetProperty("cents").GetInt64()).ShouldBe(500000);

        // Gasto total = 100 + 80 + 300 − 50 (nada do pagamento de 250 nem da transferência de 200).
        items.Where(i => i.GetProperty("kind").GetString() == "expense").Sum(i => i.GetProperty("cents").GetInt64()).ShouldBe(43000);
        items.Single(i => i.GetProperty("source").GetString() == "card").GetProperty("creditCardId").GetGuid().ShouldBe(card.Id);
    }

    [Theory]
    [InlineData("from=2026-13&to=2026-12", "from.invalid")]
    [InlineData("from=2026-05&to=2026-04", "to.before_from")]
    [InlineData("from=2020-01&to=2026-12", "range.too_long")]
    public async Task Intervalo_invalido_e_recusado(string query, string code)
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);

        var response = await http.GetAsync($"{Url}?{query}");

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.JsonAsync()).GetProperty("code").GetString().ShouldBe(code);
    }
}
