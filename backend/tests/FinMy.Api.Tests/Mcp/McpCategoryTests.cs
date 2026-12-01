#pragma warning disable CA1861 // arrays literais como argumentos dos testes

using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Mcp;

/// <summary>Categorias: padrão "Entrada"/"Saída", CRUD pela API e uso nos lançamentos e no MCP. Espaço "Lia" (dados fictícios).</summary>
public class McpCategoryTests(PostgresFixture postgres) : McpTestBase(postgres)
{
    private static async Task<List<JsonElement>> CategoriesAsync(HttpClient http) =>
        (await http.GetFromJsonAsync<JsonElement>("/api/v1/categories")).EnumerateArray().ToList();

    [Fact]
    public async Task Espaco_tem_as_categorias_padrao_que_nao_podem_ser_excluidas()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var all = await CategoriesAsync(space.Http);
        var saida = all.Single(c => c.GetProperty("isDefault").GetBoolean() && c.GetProperty("kind").GetString() == "expense");
        saida.GetProperty("name").GetString().ShouldBe("Saída");
        all.Count(c => c.GetProperty("isDefault").GetBoolean()).ShouldBe(2);

        var delete = await space.Http.DeleteAsync($"/api/v1/categories/{saida.GetProperty("id").GetGuid()}");
        delete.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
    }

    [Fact]
    public async Task Cria_pela_mcp_e_lanca_com_ela_e_o_app_ve_a_categoria()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var created = (await mcp.OkAsync("create_category", new { name = "Mercado", kind = "expense", icon = "shopping-cart", color = "#1E88E5" })).GetProperty("category");
        var id = created.GetProperty("id").GetGuid();

        var catalog = await mcp.OkAsync("list_catalog");
        catalog.GetProperty("categories").EnumerateArray().Select(c => c.GetProperty("name").GetString()).ShouldContain("Mercado");

        var entry = (await mcp.OkAsync("create_entry", new { kind = "expense", description = "Feira", amount = "45,00", wallet = "Azul", category = "mercado" }))
            .GetProperty("entries").EnumerateArray().Single();
        entry.GetProperty("categoryId").GetGuid().ShouldBe(id);

        var purchase = (await mcp.OkAsync("create_card_purchase", new { description = "Atacado", amount = "120,00", creditCard = "Verde", category = "Mercado" }))
            .GetProperty("purchases").EnumerateArray().Single();
        purchase.GetProperty("categoryId").GetGuid().ShouldBe(id);

        var fromApp = await space.Http.GetFromJsonAsync<JsonElement>($"/api/v1/entries/{entry.GetProperty("id").GetGuid()}");
        fromApp.GetProperty("categoryId").GetGuid().ShouldBe(id);

        var wrongKind = await mcp.ErrorAsync("create_entry", new { kind = "income", description = "Pix", amount = "10,00", wallet = "Azul", category = "Mercado" });
        wrongKind.GetProperty("code").GetString().ShouldBe("ambiguous_or_not_found");
    }

    [Fact]
    public async Task Excluir_categoria_devolve_os_lancamentos_para_a_padrao()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var created = await space.Http.PostAsJsonAsync("/api/v1/categories", new { name = "Salário extra", kind = "income", icon = "briefcase", color = "#43A047" });
        created.StatusCode.ShouldBe(HttpStatusCode.Created);
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        var entryResponse = await space.Http.PostAsJsonAsync("/api/v1/entries", new
        {
            kind = "income",
            description = "Bônus",
            amount = "300,00",
            date = "2026-03-15",
            walletId = space.Azul,
            status = "settled",
            categoryId = id,
        });
        entryResponse.StatusCode.ShouldBe(HttpStatusCode.Created, await entryResponse.Content.ReadAsStringAsync());
        var entryId = (await entryResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        (await space.Http.DeleteAsync($"/api/v1/categories/{id}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        var entry = await space.Http.GetFromJsonAsync<JsonElement>($"/api/v1/entries/{entryId}");
        entry.GetProperty("categoryId").ValueKind.ShouldBe(JsonValueKind.Null);
    }

    [Fact]
    public async Task Alterar_o_parcelamento_mantem_a_categoria_das_parcelas()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var category = (await mcp.OkAsync("create_category", new { name = "Casa", kind = "expense", icon = "house" })).GetProperty("category").GetProperty("id").GetGuid();
        var created = await space.Http.PostAsJsonAsync("/api/v1/card-purchases", new
        {
            description = "Sofá",
            amount = "900,00",
            date = "2026-03-10",
            creditCardId = space.Verde,
            categoryId = category,
            installments = new { total = 3, mode = "total_amount" },
        });
        created.StatusCode.ShouldBe(HttpStatusCode.Created, await created.Content.ReadAsStringAsync());
        var plan = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("purchases")[0].GetProperty("installmentPlanId").GetGuid();

        var updated = await space.Http.PutAsJsonAsync($"/api/v1/installment-plans/{plan}", new { installmentTotal = 2, amount = "450,00", amountMode = "installment_amount" });
        updated.StatusCode.ShouldBe(HttpStatusCode.OK, await updated.Content.ReadAsStringAsync());

        var parcels = (await updated.Content.ReadFromJsonAsync<JsonElement>()).EnumerateArray().ToList();
        parcels.Count.ShouldBe(2);
        parcels.ShouldAllBe(p => p.GetProperty("categoryId").GetGuid() == category);
    }
}
