using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Settlements;

/// <summary>Link do extrato da Tag de acerto: página só de leitura, sem conta, que some ao revogar ou gerar outro. "Hoje" é 20/03/2026.</summary>
public class StatementLinkTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 3, 20));

    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?> { ["RateLimiting:Auth:PermitLimit"] = "100000" };

    private static async Task<JsonElement> OkAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<Guid> TagAsync(HttpClient http, string name, bool isSettlement)
    {
        var body = await OkAsync(await http.PostAsJsonAsync("/api/v1/tags", new { name, isSettlement }), HttpStatusCode.Created);
        return body.GetProperty("id").GetGuid();
    }

    private static async Task EntryAsync(HttpClient http, Guid walletId, string kind, string description, string amount, string date, string status, Guid tagId) =>
        await OkAsync(
            await http.PostAsJsonAsync("/api/v1/entries", new { kind, description, amount, date, walletId, status, tagIds = new[] { tagId } }),
            HttpStatusCode.Created);

    [Fact]
    public async Task Link_mostra_so_a_tag_sem_conta_com_o_pix_e_some_ao_revogar_ou_gerar_outro()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory, "Lia");
        var wallet = await CreateWalletAsync(http, "Azul");
        var bruna = await TagAsync(http, "Bruna", isSettlement: true);
        var carla = await TagAsync(http, "Carla", isSettlement: true);
        var comum = await TagAsync(http, "Mercado", isSettlement: false);
        (await http.PutAsJsonAsync("/api/v1/me/pix", new { key = "lia@example.com", name = "Lia", city = "Curitiba" })).IsSuccessStatusCode.ShouldBeTrue();

        await EntryAsync(http, wallet.Id, "expense", "Pizza", "80", "2026-02-10", "settled", bruna);
        await EntryAsync(http, wallet.Id, "expense", "Cinema", "40", "2026-03-05", "settled", bruna);
        await EntryAsync(http, wallet.Id, "income", "Pix da Bruna", "50", "2026-03-08", "settled", bruna);
        await EntryAsync(http, wallet.Id, "income", "Cobrança prevista", "70", "2026-03-30", "planned", bruna);
        await EntryAsync(http, wallet.Id, "expense", "Da Carla", "999", "2026-03-05", "settled", carla);

        ((int)(await http.PostAsync($"/api/v1/settlements/tags/{comum}/statement-link", null)).StatusCode).ShouldBe(422);
        var first = (await OkAsync(await http.PostAsync($"/api/v1/settlements/tags/{bruna}/statement-link", null))).GetProperty("token").GetString()!;
        first.Length.ShouldBeGreaterThanOrEqualTo(40);
        (await OkAsync(await http.GetAsync($"/api/v1/settlements/tags/{bruna}/statement-link"))).GetProperty("active").GetBoolean().ShouldBeTrue();

        using var anonymous = Factory.CreateClient();
        var response = await anonymous.GetAsync($"/api/v1/public/statements/{first}");
        var page = await OkAsync(response);
        response.Headers.CacheControl!.NoStore.ShouldBeTrue();
        page.GetProperty("tagName").GetString().ShouldBe("Bruna");
        page.GetProperty("owedCents").GetInt64().ShouldBe(7000); // 80 + 40 − 50
        page.GetProperty("pix").GetProperty("key").GetString().ShouldBe("lia@example.com");
        var months = page.GetProperty("months").EnumerateArray().ToList();
        months.Select(m => m.GetProperty("month").GetString()).ShouldBe(["2026-03", "2026-02", "2026-01"]);
        months[0].GetProperty("items").EnumerateArray().Select(i => (i.GetProperty("kind").GetString(), i.GetProperty("description").GetString()))
            .ShouldBe([("spent", "Cinema"), ("paid", "Pix da Bruna")]); // a cobrança prevista não aparece
        months[1].GetProperty("spentCents").GetInt64().ShouldBe(8000);
        page.GetRawText().ShouldNotContain("Carla");
        page.GetRawText().ShouldNotContain("Azul");

        // Outro Espaço não cria nem revoga link da Bruna.
        var (leo, _) = await CardTestSupport.NewSpaceAsync(Factory, "Léo");
        (await leo.PostAsync($"/api/v1/settlements/tags/{bruna}/statement-link", null)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await leo.DeleteAsync($"/api/v1/settlements/tags/{bruna}/statement-link")).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        // Gerar outro derruba o primeiro; revogar derruba o segundo.
        var second = (await OkAsync(await http.PostAsync($"/api/v1/settlements/tags/{bruna}/statement-link", null))).GetProperty("token").GetString()!;
        (await anonymous.GetAsync($"/api/v1/public/statements/{first}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await anonymous.GetAsync($"/api/v1/public/statements/{second}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await http.DeleteAsync($"/api/v1/settlements/tags/{bruna}/statement-link")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await anonymous.GetAsync($"/api/v1/public/statements/{second}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await OkAsync(await http.GetAsync($"/api/v1/settlements/tags/{bruna}/statement-link"))).GetProperty("active").GetBoolean().ShouldBeFalse();
        (await anonymous.GetAsync("/api/v1/public/statements/qualquer-coisa")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
