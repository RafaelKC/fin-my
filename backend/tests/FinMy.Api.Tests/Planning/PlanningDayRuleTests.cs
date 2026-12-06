using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Planning;

/// <summary>Regra de dia no "Novo item" do planejamento (#273). "Hoje" é 10/01/2027.</summary>
public class PlanningDayRuleTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Fill = "/api/v1/years/2027/planning/fill";
    private const string Cells = "/api/v1/years/2027/planning/cells";

    private static readonly string[] JanToMar = ["2027-01", "2027-02", "2027-03"];
    private static readonly string[] JanFeb = ["2027-01", "2027-02"];

    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2027, 1, 10));

    private async Task<(HttpClient Http, Guid WalletId)> SpaceAsync()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var wallet = await CreateWalletAsync(http, "Azul");
        return (http, wallet.Id);
    }

    private static async Task<JsonElement> OkAsync(HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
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
    public async Task Novo_item_no_quinto_dia_util_cria_cada_mes_pela_regra_e_a_linha_guarda_a_regra()
    {
        var (http, walletId) = await SpaceAsync();

        var outcome = await OkAsync(await http.PostAsJsonAsync(Fill, new
        {
            kind = "income",
            description = "Salário",
            amount = "5000",
            months = JanToMar,
            walletId,
            day = 5,
            dayRule = "business_day",
        }));

        var row = outcome.GetProperty("row");
        row.GetProperty("latestDayRule").GetString().ShouldBe("business_day");
        row.GetProperty("latestDay").GetInt32().ShouldBe(5);
        (await DatesAsync(http, "2027-01", "2027-02", "2027-03")).ShouldBe(["2027-01-08", "2027-02-05", "2027-03-05"]);

        // Um mês novo na mesma linha segue a regra (não copia o dia do último lançamento).
        await OkAsync(await http.PutAsJsonAsync(Cells, new { kind = "income", description = "Salário", month = "2027-04", value = "5000" }));
        (await DatesAsync(http, "2027-04")).ShouldBe(["2027-04-07"]);
    }

    [Fact]
    public async Task Novo_item_no_ultimo_dia_util()
    {
        var (http, walletId) = await SpaceAsync();

        await OkAsync(await http.PostAsJsonAsync(Fill, new
        {
            kind = "expense",
            description = "Fatura do condomínio",
            amount = "800",
            months = JanFeb,
            walletId,
            dayRule = "last_business_day",
        }));

        (await DatesAsync(http, "2027-01", "2027-02")).ShouldBe(["2027-01-29", "2027-02-26"]);
        var grid = await http.GetFromJsonAsync<JsonElement>("/api/v1/years/2027/planning");
        grid.GetProperty("expenseRows")[0].GetProperty("latestDayRule").GetString().ShouldBe("last_business_day");
    }

    [Fact]
    public async Task Sem_regra_continua_o_dia_fixo()
    {
        var (http, walletId) = await SpaceAsync();

        await OkAsync(await http.PostAsJsonAsync(Fill, new
        {
            kind = "expense",
            description = "Academia",
            amount = "100",
            months = JanFeb,
            walletId,
            day = 31,
        }));

        (await DatesAsync(http, "2027-01", "2027-02")).ShouldBe(["2027-01-31", "2027-02-28"]);
    }
}
