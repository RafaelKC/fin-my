using System.Net;
using System.Net.Http.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Months;

/// <summary><c>GET /months/{month}/closing</c>: "Fechamento do mês". "Hoje" é 05/04/2026; o cartão Azul fecha dia 18 e vence dia 25.</summary>
public class MonthClosingTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 4, 5));

    private static async Task<Guid> PostAsync(HttpClient http, string url, object body)
    {
        var response = await http.PostAsJsonAsync(url, body);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return (await response.JsonAsync()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Fechamento_traz_resumo_mes_anterior_maiores_gastos_categorias_e_quem_deve()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CreateWalletAsync(http, "Azul");
        var card = await CreateCardAsync(http, "Azul", azul.Id);
        var mercado = await PostAsync(http, "/api/v1/categories", new { name = "Mercado", kind = "expense", icon = "shopping-cart", color = "#2E7D6B" });
        var bruna = (await (await http.PostAsJsonAsync("/api/v1/tags", new { name = "Bruna", isSettlement = true })).JsonAsync()).GetProperty("id").GetGuid();

        await PostAsync(http, "/api/v1/entries", new { kind = "income", description = "Salário", amount = "5000", date = "2026-02-05", walletId = azul.Id, status = "settled" });
        await PostAsync(http, "/api/v1/entries", new { kind = "income", description = "Salário", amount = "5000", date = "2026-03-05", walletId = azul.Id, status = "settled" });
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Aluguel", amount = "1500", date = "2026-03-10", walletId = azul.Id, status = "settled" });
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Feira", amount = "200", date = "2026-03-12", walletId = azul.Id, status = "settled", categoryId = mercado });
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Jantar da Bruna", amount = "90", date = "2026-03-14", walletId = azul.Id, status = "settled", tagIds = new[] { bruna } });
        (await http.PostAsJsonAsync("/api/v1/card-purchases", new { description = "Supermercado", amount = "700", date = "2026-03-02", creditCardId = card.Id, categoryId = mercado }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);

        var response = await http.GetAsync("/api/v1/months/2026-03/closing");
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        var body = await response.JsonAsync();

        body.GetProperty("month").GetString().ShouldBe("2026-03");
        body.GetProperty("actual").GetProperty("incomeCents").GetInt64().ShouldBe(500000);
        body.GetProperty("planned").GetProperty("expenseCents").GetInt64().ShouldBe(249000); // 1500 + 200 + 90 + fatura 700
        body.GetProperty("previousActual").GetProperty("incomeCents").GetInt64().ShouldBe(500000);

        body.GetProperty("topExpenses").EnumerateArray().Select(e => (e.GetProperty("description").GetString(), e.GetProperty("amountCents").GetInt64()))
            .ShouldBe([("Aluguel", 150000L), ("Supermercado", 70000L), ("Feira", 20000L), ("Jantar da Bruna", 9000L)]);

        var categories = body.GetProperty("topCategories").EnumerateArray().ToList();
        categories[0].GetProperty("name").GetString().ShouldBe("Saída"); // 1500 + 90 sem categoria
        categories[1].GetProperty("name").GetString().ShouldBe("Mercado");
        categories[1].GetProperty("cents").GetInt64().ShouldBe(90000);

        var debts = body.GetProperty("debts").EnumerateArray().ToList();
        debts.Single().GetProperty("tagName").GetString().ShouldBe("Bruna");
        debts.Single().GetProperty("accumulatedCents").GetInt64().ShouldBe(9000);

        ((int)(await http.GetAsync("/api/v1/months/2026-13/closing")).StatusCode).ShouldBe(422);
    }
}
