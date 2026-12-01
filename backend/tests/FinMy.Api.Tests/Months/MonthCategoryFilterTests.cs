using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Months;

/// <summary>
/// Filtro por categoria na visão do mês (<c>GET /months/{mes}?categoryIds=</c>): recorta Entradas, Saídas e as compras das
/// faturas do mês como o filtro de tags; sem categoria conta como a padrão do tipo. Dados fictícios; cartão fecha dia 18 e vence dia 25.
/// </summary>
public class MonthCategoryFilterTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?> { ["RateLimiting:Auth:PermitLimit"] = "100000" };

    private sealed record Space(HttpClient Http, Guid WalletId, Guid CardId);

    private async Task<Space> NewSpaceAsync(string name = "Lia")
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory, name);
        var wallet = await CreateWalletAsync(http, "Azul");
        var card = await CreateCardAsync(http, "Azul", wallet.Id);
        return new Space(http, wallet.Id, card.Id);
    }

    private static async Task<JsonElement> OkAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<Guid> CategoryAsync(HttpClient http, string name, string kind) =>
        (await OkAsync(
            await http.PostAsJsonAsync("/api/v1/categories", new { name, kind, icon = "tag", color = "#43A047" }),
            HttpStatusCode.Created)).GetProperty("id").GetGuid();

    private static async Task<Guid> DefaultCategoryAsync(HttpClient http, string kind) =>
        (await http.GetFromJsonAsync<JsonElement>("/api/v1/categories")).EnumerateArray()
            .Single(c => c.GetProperty("isDefault").GetBoolean() && c.GetProperty("kind").GetString() == kind)
            .GetProperty("id").GetGuid();

    private static async Task EntryAsync(Space s, string description, string amount, string date, string kind, Guid? categoryId = null, Guid[]? tagIds = null) =>
        await OkAsync(
            await s.Http.PostAsJsonAsync("/api/v1/entries", new { kind, description, amount, date, walletId = s.WalletId, categoryId, tagIds }),
            HttpStatusCode.Created);

    private static async Task PurchaseAsync(Space s, string description, string amount, string date, Guid? categoryId = null) =>
        await OkAsync(
            await s.Http.PostAsJsonAsync("/api/v1/card-purchases", new { description, amount, date, creditCardId = s.CardId, categoryId }),
            HttpStatusCode.Created);

    private static List<string?> Descriptions(JsonElement view, string list) =>
        view.GetProperty(list).EnumerateArray().Select(e => e.GetProperty("description").GetString()).ToList();

    [Fact]
    public async Task Filtra_entradas_saidas_e_compras_pela_categoria_sem_mudar_o_resumo()
    {
        var s = await NewSpaceAsync();
        var mercado = await CategoryAsync(s.Http, "Mercado", "expense");
        var lazer = await CategoryAsync(s.Http, "Lazer", "expense");
        var saida = await DefaultCategoryAsync(s.Http, "expense");
        var entrada = await DefaultCategoryAsync(s.Http, "income");

        await EntryAsync(s, "Feira", "40,00", "2026-03-10", "expense", mercado);
        await EntryAsync(s, "Cinema", "30,00", "2026-03-11", "expense", lazer);
        await EntryAsync(s, "Padaria", "12,00", "2026-03-12", "expense");
        await EntryAsync(s, "Salário", "1000,00", "2026-03-05", "income");
        await PurchaseAsync(s, "Atacado", "119,90", "2026-03-08", mercado);
        await PurchaseAsync(s, "Show", "80,00", "2026-03-09", lazer);
        await PurchaseAsync(s, "Livro", "50,00", "2026-03-09");

        var semFiltro = await OkAsync(await s.Http.GetAsync("/api/v1/months/2026-03"));
        semFiltro.GetProperty("filterTotals").ValueKind.ShouldBe(JsonValueKind.Null);

        var porMercado = await OkAsync(await s.Http.GetAsync($"/api/v1/months/2026-03?categoryIds={mercado}"));
        Descriptions(porMercado, "entries").ShouldBe(["Feira"]);
        Descriptions(porMercado, "purchases").ShouldBe(["Atacado"]);
        porMercado.GetProperty("transfers").GetArrayLength().ShouldBe(0);
        porMercado.GetProperty("invoices").GetArrayLength().ShouldBe(0);
        porMercado.GetProperty("filterTotals").GetProperty("expenseCents").GetInt64().ShouldBe(4000);
        porMercado.GetProperty("filterTotals").GetProperty("purchasesNetCents").GetInt64().ShouldBe(11990);
        porMercado.GetProperty("planned").ToString().ShouldBe(semFiltro.GetProperty("planned").ToString());
        porMercado.GetProperty("timeline").EnumerateArray()
            .ShouldAllBe(i => i.GetProperty("plannedBalanceCents").ValueKind == JsonValueKind.Null);

        // A padrão de Saída pega quem ficou sem categoria (lançamento e compra), não a padrão de Entrada.
        var padrao = await OkAsync(await s.Http.GetAsync($"/api/v1/months/2026-03?categoryIds={saida}"));
        Descriptions(padrao, "entries").ShouldBe(["Padaria"]);
        Descriptions(padrao, "purchases").ShouldBe(["Livro"]);

        var varias = await OkAsync(await s.Http.GetAsync($"/api/v1/months/2026-03?categoryIds={entrada},{lazer}"));
        Descriptions(varias, "entries").ShouldBe(["Salário", "Cinema"]);
        Descriptions(varias, "purchases").ShouldBe(["Show"]);
    }

    [Fact]
    public async Task Com_tags_e_categorias_o_item_precisa_passar_nos_dois()
    {
        var s = await NewSpaceAsync();
        var mercado = await CategoryAsync(s.Http, "Mercado", "expense");
        var tag = (await OkAsync(await s.Http.PostAsJsonAsync("/api/v1/tags", new { name = "Casa", isSettlement = false }), HttpStatusCode.Created))
            .GetProperty("id").GetGuid();

        await EntryAsync(s, "Feira com tag", "40,00", "2026-03-10", "expense", mercado, [tag]);
        await EntryAsync(s, "Feira sem tag", "20,00", "2026-03-10", "expense", mercado);
        await EntryAsync(s, "Luz com tag", "90,00", "2026-03-10", "expense", null, [tag]);

        var ambos = await OkAsync(await s.Http.GetAsync($"/api/v1/months/2026-03?tagIds={tag}&categoryIds={mercado}"));
        Descriptions(ambos, "entries").ShouldBe(["Feira com tag"]);
    }

    [Fact]
    public async Task Id_invalido_e_422_e_categoria_de_outro_espaco_nao_traz_nada()
    {
        var lia = await NewSpaceAsync();
        var leo = await NewSpaceAsync("Léo");
        var deLeo = await CategoryAsync(leo.Http, "Do Léo", "expense");
        await EntryAsync(lia, "Feira", "40,00", "2026-03-10", "expense");

        var invalido = await lia.Http.GetAsync("/api/v1/months/2026-03?categoryIds=abc");
        invalido.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await invalido.CodeAsync()).ShouldBe("categoryIds.invalid");

        var vazio = await OkAsync(await lia.Http.GetAsync($"/api/v1/months/2026-03?categoryIds={deLeo}"));
        vazio.GetProperty("entries").GetArrayLength().ShouldBe(0);
        vazio.GetProperty("purchases").GetArrayLength().ShouldBe(0);
    }
}
