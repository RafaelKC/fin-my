using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Cards;

/// <summary>
/// Fatura (<c>GET /credit-cards/{id}/invoices/{mes}</c>): compras na ordem da data da compra original (a da parcela 1), como
/// no app do banco, e filtros por categoria, conferida e parcelada além das tags, com o total filtrado. Dados fictícios;
/// cartão Azul fecha dia 18 e vence dia 25.
/// </summary>
public class InvoiceFilterAndOrderTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?> { ["RateLimiting:Auth:PermitLimit"] = "100000" };

    private sealed record Space(HttpClient Http, Guid CardId);

    private async Task<Space> NewSpaceAsync(string name = "Lia")
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory, name);
        var wallet = await CreateWalletAsync(http, "Azul");
        var card = await CreateCardAsync(http, "Azul", wallet.Id);
        return new Space(http, card.Id);
    }

    private static async Task<JsonElement> OkAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<JsonElement> PurchaseAsync(
        Space s, string description, string amount, string date, object? installments = null, Guid? categoryId = null, Guid[]? tagIds = null, string? nature = null)
    {
        var body = await OkAsync(
            await s.Http.PostAsJsonAsync("/api/v1/card-purchases", new { description, amount, date, creditCardId = s.CardId, installments, categoryId, tagIds, nature }),
            HttpStatusCode.Created);
        return body.GetProperty("purchases")[0];
    }

    private static object Installments(int total, string mode, int? nextNumber = null, string? firstInvoiceMonth = null) =>
        new { total, mode, nextNumber, firstInvoiceMonth };

    private static async Task<Guid> CategoryAsync(HttpClient http, string name) =>
        (await OkAsync(
            await http.PostAsJsonAsync("/api/v1/categories", new { name, kind = "expense", icon = "tag", color = "#43A047" }),
            HttpStatusCode.Created)).GetProperty("id").GetGuid();

    private static async Task<Guid> DefaultExpenseAsync(HttpClient http) =>
        (await http.GetFromJsonAsync<JsonElement>("/api/v1/categories")).EnumerateArray()
            .Single(c => c.GetProperty("isDefault").GetBoolean() && c.GetProperty("kind").GetString() == "expense")
            .GetProperty("id").GetGuid();

    private static async Task<Guid> TagAsync(HttpClient http, string name)
    {
        var response = await http.PostAsJsonAsync("/api/v1/tags", new { name, isSettlement = false });
        return (await OkAsync(response, HttpStatusCode.Created)).GetProperty("id").GetGuid();
    }

    private static List<string?> Descriptions(JsonElement invoice) =>
        invoice.GetProperty("purchases").EnumerateArray().Select(p => p.GetProperty("displayDescription").GetString()).ToList();

    [Fact]
    public async Task Compras_seguem_a_data_da_compra_original_e_a_parcela_em_andamento_volta_ao_mes_da_compra()
    {
        var s = await NewSpaceAsync();

        // Em andamento lançado como os outros apps mostram: o dia da compra no mês da parcela 3 (compra original em 20/02).
        await PurchaseAsync(s, "TV", "150,00", "2026-04-20", Installments(10, "in_progress", 3, "2026-05"));
        // Em andamento com a data da compra de verdade: fica como está.
        await PurchaseAsync(s, "Geladeira", "300,00", "2025-12-20", Installments(12, "in_progress", 5, "2026-05"));
        // Parcelamento comum: a parcela 2 cai em maio e todas guardam a data da compra.
        await PurchaseAsync(s, "Sofá", "400,00", "2026-03-25", Installments(4, "total_amount"));
        await PurchaseAsync(s, "Livro", "50,00", "2026-05-02");
        await PurchaseAsync(s, "Café", "12,00", "2026-04-25");

        var fatura = await OkAsync(await s.Http.GetAsync($"/api/v1/credit-cards/{s.CardId}/invoices/2026-05"));

        Descriptions(fatura).ShouldBe(["Geladeira 5/12", "TV 3/10", "Sofá 2/4", "Café", "Livro"]);
        fatura.GetProperty("purchases").EnumerateArray()
            .Select(p => (p.GetProperty("displayDescription").GetString(), p.GetProperty("date").GetString(), p.GetProperty("originalDate").GetString()))
            .ShouldBe(
            [
                ("Geladeira 5/12", "2025-12-20", "2025-12-20"),
                ("TV 3/10", "2026-04-20", "2026-02-20"),
                ("Sofá 2/4", "2026-03-25", "2026-03-25"),
                ("Café", "2026-04-25", "2026-04-25"),
                ("Livro", "2026-05-02", "2026-05-02"),
            ]);

        // Na fatura seguinte a parcela 4 da TV continua com a compra original de 20/02.
        var junho = await OkAsync(await s.Http.GetAsync($"/api/v1/credit-cards/{s.CardId}/invoices/2026-06"));
        junho.GetProperty("purchases").EnumerateArray()
            .Single(p => p.GetProperty("displayDescription").GetString() == "TV 4/10")
            .GetProperty("originalDate").GetString().ShouldBe("2026-02-20");
    }

    [Fact]
    public async Task Filtra_por_categoria_conferida_e_parcelada_com_total_filtrado_sem_mudar_o_total()
    {
        var s = await NewSpaceAsync();
        var mercado = await CategoryAsync(s.Http, "Mercado");
        var saida = await DefaultExpenseAsync(s.Http);
        var casa = await TagAsync(s.Http, "Casa");

        var atacado = await PurchaseAsync(s, "Atacado", "100,00", "2026-03-05", categoryId: mercado, tagIds: [casa]);
        await PurchaseAsync(s, "Feira", "40,00", "2026-03-06", categoryId: mercado);
        await PurchaseAsync(s, "Estorno feira", "10,00", "2026-03-07", categoryId: mercado, nature: "credit");
        await PurchaseAsync(s, "Livro", "50,00", "2026-03-08");
        await PurchaseAsync(s, "Sofá", "300,00", "2026-03-09", Installments(3, "total_amount"), tagIds: [casa]);
        var reconcile = await s.Http.PatchAsJsonAsync($"/api/v1/card-purchases/{atacado.GetProperty("id").GetGuid()}/reconciled", new { reconciled = true });
        reconcile.StatusCode.ShouldBe(HttpStatusCode.OK);

        var url = $"/api/v1/credit-cards/{s.CardId}/invoices/2026-03";

        var porMercado = await OkAsync(await s.Http.GetAsync($"{url}?categoryIds={mercado}"));
        Descriptions(porMercado).ShouldBe(["Atacado", "Feira", "Estorno feira"]);
        porMercado.GetProperty("filteredTotalCents").GetInt64().ShouldBe(13000);
        porMercado.GetProperty("totalCents").GetInt64().ShouldBe(28000, "o total da fatura não muda com o filtro");

        // Sem categoria conta como a padrão de Saída.
        Descriptions(await OkAsync(await s.Http.GetAsync($"{url}?categoryIds={saida}"))).ShouldBe(["Livro", "Sofá 1/3"]);

        var conferidas = await OkAsync(await s.Http.GetAsync($"{url}?reconciled=true"));
        Descriptions(conferidas).ShouldBe(["Atacado"]);
        conferidas.GetProperty("filteredTotalCents").GetInt64().ShouldBe(10000);
        Descriptions(await OkAsync(await s.Http.GetAsync($"{url}?reconciled=false")))
            .ShouldBe(["Feira", "Estorno feira", "Livro", "Sofá 1/3"]);

        Descriptions(await OkAsync(await s.Http.GetAsync($"{url}?installment=true"))).ShouldBe(["Sofá 1/3"]);
        Descriptions(await OkAsync(await s.Http.GetAsync($"{url}?installment=false")))
            .ShouldBe(["Atacado", "Feira", "Estorno feira", "Livro"]);

        // Filtros combinados valem juntos (E entre grupos, OU dentro de cada grupo).
        var combinado = await OkAsync(await s.Http.GetAsync($"{url}?tagIds={casa}&categoryIds={mercado},{saida}&installment=false"));
        Descriptions(combinado).ShouldBe(["Atacado"]);
        combinado.GetProperty("filteredTotalCents").GetInt64().ShouldBe(10000);
        combinado.GetProperty("settlementSubtotals").EnumerateArray().Sum(t => t.GetProperty("cents").GetInt64()).ShouldBe(28000);

        var semFiltro = await OkAsync(await s.Http.GetAsync(url));
        semFiltro.GetProperty("filteredTotalCents").ValueKind.ShouldBe(JsonValueKind.Null);

        var semFatura = await OkAsync(await s.Http.GetAsync($"/api/v1/credit-cards/{s.CardId}/invoices/2027-09?reconciled=true"));
        semFatura.GetProperty("filteredTotalCents").GetInt64().ShouldBe(0);
    }

    [Theory]
    [InlineData("categoryIds=abc", "categoryIds.invalid")]
    [InlineData("reconciled=sim", "reconciled.invalid")]
    [InlineData("installment=1", "installment.invalid")]
    public async Task Filtro_invalido_e_422(string query, string code)
    {
        var s = await NewSpaceAsync();

        var response = await s.Http.GetAsync($"/api/v1/credit-cards/{s.CardId}/invoices/2026-03?{query}");

        response.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await response.CodeAsync()).ShouldBe(code);
    }
}
