using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Recurrences;

/// <summary>Regra de dia da recorrência (#273): dia fixo, último dia, último dia útil e N-ésimo dia útil. "Hoje" é 01/12/2026.</summary>
public class RecurrenceDayRuleTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Url = "/api/v1/recurrences";

    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 12, 1));

    private async Task<(HttpClient Http, Guid WalletId)> SpaceAsync()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var wallet = await CreateWalletAsync(http, "Azul");
        return (http, wallet.Id);
    }

    private static async Task<JsonElement> CreateAsync(HttpClient http, Guid walletId, string dayRule, int? dayOfMonth, string kind = "income")
    {
        var response = await http.PostAsJsonAsync(Url, new
        {
            kind,
            description = "Salário",
            amount = "5000",
            dayOfMonth,
            dayRule,
            walletId,
            startMonth = "2026-12",
            endType = "after_count",
            occurrenceLimit = 3,
        });
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<List<string>> DatesAsync(HttpClient http, params string[] months)
    {
        var dates = new List<string>();
        foreach (var month in months)
        {
            var view = await http.GetFromJsonAsync<JsonElement>($"/api/v1/months/{month}");
            dates.AddRange(view.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("date").GetString()!));
        }

        return dates;
    }

    [Fact]
    public async Task Quinto_dia_util_gera_as_ocorrencias_pela_regra_e_devolve_a_regra()
    {
        var (http, walletId) = await SpaceAsync();

        var created = await CreateAsync(http, walletId, "business_day", 5);

        created.GetProperty("dayRule").GetString().ShouldBe("business_day");
        created.GetProperty("dayOfMonth").GetInt32().ShouldBe(5);
        (await DatesAsync(http, "2026-12", "2027-01", "2027-02")).ShouldBe(["2026-12-07", "2027-01-08", "2027-02-05"]);
    }

    [Fact]
    public async Task Ultimo_dia_util_e_ultimo_dia_dispensam_o_numero()
    {
        var (http, walletId) = await SpaceAsync();

        var util = await CreateAsync(http, walletId, "last_business_day", null);
        util.GetProperty("dayOfMonth").GetInt32().ShouldBe(31);
        (await DatesAsync(http, "2026-12", "2027-01", "2027-02")).ShouldBe(["2026-12-31", "2027-01-29", "2027-02-26"]);
    }

    [Fact]
    public async Task Sem_regra_continua_dia_fixo()
    {
        var (http, walletId) = await SpaceAsync();

        var response = await http.PostAsJsonAsync(Url, new
        {
            kind = "expense",
            description = "Aluguel",
            amount = "1500",
            dayOfMonth = 31,
            walletId,
            startMonth = "2027-02",
            endType = "after_count",
            occurrenceLimit = 1,
        });

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await response.JsonAsync()).GetProperty("dayRule").GetString().ShouldBe("fixed");
        (await DatesAsync(http, "2027-02")).ShouldBe(["2027-02-28"]);
    }

    [Fact]
    public async Task Regra_invalida_ou_dia_util_fora_da_faixa_sao_recusados()
    {
        var (http, walletId) = await SpaceAsync();

        var regra = await http.PostAsJsonAsync(Url, new { kind = "income", description = "X", amount = "1", dayOfMonth = 5, dayRule = "toda_lua", walletId, startMonth = "2026-12" });
        regra.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await regra.JsonAsync()).GetProperty("code").GetString().ShouldBe("dayRule.invalid");

        var dia = await http.PostAsJsonAsync(Url, new { kind = "income", description = "X", amount = "1", dayOfMonth = 24, dayRule = "business_day", walletId, startMonth = "2026-12" });
        dia.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await dia.JsonAsync()).GetProperty("code").GetString().ShouldBe("recurrence.day_invalid");
    }

    [Fact]
    public async Task Alterar_para_quinto_dia_util_redata_as_ocorrencias_futuras()
    {
        var (http, walletId) = await SpaceAsync();
        var created = await CreateAsync(http, walletId, "fixed", 10);

        var response = await http.PutAsJsonAsync($"{Url}/{created.GetProperty("id").GetGuid()}", new
        {
            kind = "income",
            description = "Salário",
            amount = "5000",
            dayOfMonth = 5,
            dayRule = "business_day",
            walletId,
            endType = "after_count",
            occurrenceLimit = 3,
            fromMonth = "2027-01",
            version = created.GetProperty("version").GetInt64(),
        });

        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        (await DatesAsync(http, "2026-12", "2027-01", "2027-02")).ShouldBe(["2026-12-10", "2027-01-08", "2027-02-05"]);
    }
}
