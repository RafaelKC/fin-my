using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Wallets;

/// <summary>Benefícios VR/VA (#272): emissores fora da COMPE e carteira fora do saldo total. "Hoje" é 20/03/2026.</summary>
public class WalletBenefitTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 3, 20));

    private static async Task<JsonElement> CreateAsync(HttpClient http, object body)
    {
        var response = await http.PostAsJsonAsync("/api/v1/wallets", body);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<(HttpClient Http, JsonElement Azul, JsonElement Vr)> SeedAsync(ApiFactory factory)
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(factory);
        var azul = await CreateAsync(http, new { name = "Azul", type = "checking", color = "#1E88E5", initialBalance = "1000", initialBalanceDate = "2026-01-01" });
        var vr = await CreateAsync(http, new
        {
            name = "VR",
            type = "meal_voucher",
            color = "#E4002B",
            initialBalance = "600",
            initialBalanceDate = "2026-01-01",
            bank = "ben:alelo",
            excludeFromTotal = true,
        });
        return (http, azul, vr);
    }

    [Fact]
    public async Task Emissor_de_beneficio_e_flag_sao_gravados_e_devolvidos()
    {
        var (_, azul, vr) = await SeedAsync(Factory);

        vr.GetProperty("bank").GetString().ShouldBe("ben:alelo");
        vr.GetProperty("excludeFromTotal").GetBoolean().ShouldBeTrue();
        azul.GetProperty("excludeFromTotal").GetBoolean().ShouldBeFalse();
    }

    [Theory]
    [InlineData("ben:nao_existe")]
    [InlineData("ben:")]
    [InlineData("12")]
    public async Task Emissor_desconhecido_e_recusado(string bank)
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);

        var response = await http.PostAsJsonAsync("/api/v1/wallets", new { name = "X", type = "checking", color = "#1E88E5", initialBalance = "0", initialBalanceDate = "2026-01-01", bank });

        response.IsSuccessStatusCode.ShouldBeFalse();
        (await response.JsonAsync()).GetProperty("code").GetString().ShouldBe("bank.invalid");
    }

    [Fact]
    public async Task Carteira_fora_do_total_nao_entra_no_saldo_total_e_soma_a_parte()
    {
        var (http, _, _) = await SeedAsync(Factory);

        var now = await http.GetFromJsonAsync<JsonElement>("/api/v1/now");

        now.GetProperty("totalBalanceCents").GetInt64().ShouldBe(100000);
        now.GetProperty("excludedBalanceCents").GetInt64().ShouldBe(60000);
        now.GetProperty("wallets").EnumerateArray().Single(w => w.GetProperty("name").GetString() == "VR")
            .GetProperty("excludeFromTotal").GetBoolean().ShouldBeTrue();
    }

    [Fact]
    public async Task Resumo_do_mes_e_painel_sem_filtro_deixam_a_carteira_de_fora_e_com_filtro_ela_entra()
    {
        var (http, _, vr) = await SeedAsync(Factory);
        var vrId = vr.GetProperty("id").GetGuid();
        (await http.PostAsJsonAsync("/api/v1/entries", new { kind = "expense", description = "Almoço", amount = "40", date = "2026-03-10", walletId = vrId, status = "settled" }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);

        var month = await http.GetFromJsonAsync<JsonElement>("/api/v1/months/2026-03");
        month.GetProperty("planned").GetProperty("finalBalanceCents").GetInt64().ShouldBe(100000);
        month.GetProperty("planned").GetProperty("expenseCents").GetInt64().ShouldBe(0);

        var panel = await http.GetFromJsonAsync<JsonElement>("/api/v1/years/2026/panel");
        panel.GetProperty("totals").GetProperty("actual").GetProperty("finalBalanceCents").GetInt64().ShouldBe(100000);

        var onlyVr = await http.GetFromJsonAsync<JsonElement>($"/api/v1/months/2026-03?walletIds={vrId}");
        onlyVr.GetProperty("planned").GetProperty("expenseCents").GetInt64().ShouldBe(4000);
        onlyVr.GetProperty("planned").GetProperty("finalBalanceCents").GetInt64().ShouldBe(56000);
    }

    [Fact]
    public async Task Editar_sem_a_flag_mantem_o_valor_e_com_a_flag_troca()
    {
        var (http, _, vr) = await SeedAsync(Factory);
        var id = vr.GetProperty("id").GetGuid();

        var keep = await http.PutAsJsonAsync($"/api/v1/wallets/{id}", new
        {
            name = "VR Alelo",
            type = "meal_voucher",
            color = "#E4002B",
            initialBalance = "600",
            initialBalanceDate = "2026-01-01",
            version = vr.GetProperty("version").GetInt64(),
            bank = "ben:alelo",
        });
        keep.StatusCode.ShouldBe(HttpStatusCode.OK, await keep.Content.ReadAsStringAsync());
        var kept = await keep.JsonAsync();
        kept.GetProperty("excludeFromTotal").GetBoolean().ShouldBeTrue();

        var change = await http.PutAsJsonAsync($"/api/v1/wallets/{id}", new
        {
            name = "VR Alelo",
            type = "meal_voucher",
            color = "#E4002B",
            initialBalance = "600",
            initialBalanceDate = "2026-01-01",
            version = kept.GetProperty("version").GetInt64(),
            bank = "ben:alelo",
            excludeFromTotal = false,
        });
        (await change.JsonAsync()).GetProperty("excludeFromTotal").GetBoolean().ShouldBeFalse();
        (await http.GetFromJsonAsync<JsonElement>("/api/v1/now")).GetProperty("totalBalanceCents").GetInt64().ShouldBe(160000);
    }
}
