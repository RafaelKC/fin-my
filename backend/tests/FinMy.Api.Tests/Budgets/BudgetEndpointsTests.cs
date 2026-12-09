using System.Net;
using System.Net.Http.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Budgets;

/// <summary>Orçamento por categoria: gasto do mês (Saídas + cartão pela fatura) contra o orçamento, com aviso a partir de 80%.</summary>
public class BudgetEndpointsTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 3, 20));

    private static async Task<Guid> PostAsync(HttpClient http, string url, object body)
    {
        var response = await http.PostAsJsonAsync(url, body);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return (await response.JsonAsync()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Orcamento_mostra_o_usado_no_mes_com_aviso_e_estouro_e_pode_ser_tirado()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CreateWalletAsync(http, "Azul");
        var card = await CreateCardAsync(http, "Azul", azul.Id);
        var mercado = await PostAsync(http, "/api/v1/categories", new { name = "Mercado", kind = "expense", icon = "shopping-cart", color = "#2E7D6B" });
        var lazer = await PostAsync(http, "/api/v1/categories", new { name = "Lazer", kind = "expense", icon = "film", color = "#5E35B1" });
        var salario = await PostAsync(http, "/api/v1/categories", new { name = "Salário", kind = "income", icon = "wallet", color = "#2E7D32" });

        (await http.PutAsJsonAsync($"/api/v1/budgets/categories/{mercado}", new { amount = "500,00" })).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await http.PutAsJsonAsync($"/api/v1/budgets/categories/{lazer}", new { amount = "100" })).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        ((int)(await http.PutAsJsonAsync($"/api/v1/budgets/categories/{salario}", new { amount = "100" })).StatusCode).ShouldBe(422);

        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Feira", amount = "150", date = "2026-03-05", walletId = azul.Id, status = "settled", categoryId = mercado });
        (await http.PostAsJsonAsync("/api/v1/card-purchases", new { description = "Supermercado", amount = "260", date = "2026-03-02", creditCardId = card.Id, categoryId = mercado }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);
        await PostAsync(http, "/api/v1/entries", new { kind = "expense", description = "Cinema", amount = "120", date = "2026-03-10", walletId = azul.Id, status = "planned", categoryId = lazer });

        var body = await (await http.GetAsync("/api/v1/budgets/2026-03")).JsonAsync();
        var lines = body.GetProperty("lines").EnumerateArray().ToList();
        lines.Select(l => l.GetProperty("name").GetString()).ShouldBe(["Lazer", "Mercado"]); // mais usado primeiro
        lines[0].GetProperty("spentCents").GetInt64().ShouldBe(12000);
        lines[0].GetProperty("settledCents").GetInt64().ShouldBe(0);
        lines[0].GetProperty("level").GetString().ShouldBe("over");
        lines[1].GetProperty("spentCents").GetInt64().ShouldBe(41000);
        lines[1].GetProperty("percent").GetInt32().ShouldBe(82);
        lines[1].GetProperty("level").GetString().ShouldBe("warning");

        (await http.PutAsJsonAsync($"/api/v1/budgets/categories/{lazer}", new { amount = "" })).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        var after = await (await http.GetAsync("/api/v1/budgets/2026-04")).JsonAsync();
        after.GetProperty("lines").EnumerateArray().Select(l => (l.GetProperty("name").GetString(), l.GetProperty("level").GetString()))
            .ShouldBe([("Mercado", "ok")]);
    }
}
