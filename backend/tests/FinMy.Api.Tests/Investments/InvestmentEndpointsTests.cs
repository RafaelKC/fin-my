using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Investments;

/// <summary>Investimentos e reservas (issue #287): item, aporte, saque, atualização de valor, rendimento, recorrência e conversão.</summary>
public class InvestmentEndpointsTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IClock? Clock => new FixedTodayClock(new DateOnly(2026, 4, 30));

    private static async Task<JsonElement> PostOkAsync(HttpClient http, string url, object body, HttpStatusCode expected = HttpStatusCode.OK)
    {
        var response = await http.PostAsJsonAsync(url, body);
        response.StatusCode.ShouldBe(expected, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static async Task<Guid> CreateItemAsync(HttpClient http, string name = "Reserva de emergência", string initial = "1.000,00", string date = "2026-03-31") =>
        (await PostOkAsync(http, "/api/v1/investments", new { name, type = "reserve", color = "#43A047", initialBalance = initial, initialBalanceDate = date }, HttpStatusCode.Created))
            .GetProperty("id").GetGuid();

    private static async Task<JsonElement> DetailAsync(HttpClient http, Guid id, string query = "?from=2026-04-01&to=2026-04-30") =>
        await (await http.GetAsync($"/api/v1/investments/{id}{query}")).JsonAsync();

    private static async Task<long> WalletBalanceAsync(HttpClient http, Guid walletId) =>
        (await (await http.GetAsync($"/api/v1/wallets/{walletId}")).JsonAsync()).GetProperty("currentBalanceCents").GetInt64();

    [Fact]
    public async Task Issue287_exemplo_da_issue_rende_13_reais_e_1_03_por_cento()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CardTestSupport.CreateWalletAsync(http, "Azul");
        var id = await CreateItemAsync(http);

        await PostOkAsync(http, $"/api/v1/investments/{id}/contributions", new { amount = "500", date = "2026-04-10", walletId = azul.Id });
        await PostOkAsync(http, $"/api/v1/investments/{id}/withdrawals", new { amount = "200", date = "2026-04-20", walletId = azul.Id });

        var preview = await (await http.GetAsync($"/api/v1/investments/{id}/valuation-preview?balance=1.313,00&date=2026-04-30")).JsonAsync();
        preview.GetProperty("yieldCents").GetInt64().ShouldBe(1_300);
        preview.GetProperty("since").GetString().ShouldBe("2026-03-31");

        var created = await PostOkAsync(http, $"/api/v1/investments/{id}/valuations", new { balance = "1.313,00", date = "2026-04-30" });
        created.GetProperty("movement").GetProperty("yieldCents").GetInt64().ShouldBe(1_300);

        var period = (await DetailAsync(http, id)).GetProperty("investment").GetProperty("period");
        period.GetProperty("yieldCents").GetInt64().ShouldBe(1_300);
        Math.Round(period.GetProperty("rate").GetDecimal() * 100, 2).ShouldBe(1.03m);
        period.GetProperty("contributionsCents").GetInt64().ShouldBe(50_000);
        period.GetProperty("withdrawalsCents").GetInt64().ShouldBe(20_000);

        // A carteira pagou o aporte e recebeu o saque: −300,00.
        (await WalletBalanceAsync(http, azul.Id)).ShouldBe(-30_000);
    }

    [Fact]
    public async Task Aporte_sozinho_rende_zero_e_nao_e_entrada_nem_saida_nem_entra_no_total()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CardTestSupport.CreateWalletAsync(http, "Azul");
        var id = await CreateItemAsync(http, initial: "0");

        await PostOkAsync(http, $"/api/v1/investments/{id}/contributions", new { amount = "300", date = "2026-04-10", walletId = azul.Id });

        var detail = await DetailAsync(http, id);
        detail.GetProperty("investment").GetProperty("balanceCents").GetInt64().ShouldBe(30_000);
        detail.GetProperty("investment").GetProperty("period").GetProperty("yieldCents").GetInt64().ShouldBe(0);

        // Não aparece entre as carteiras comuns e não entra no saldo total.
        var wallets = await (await http.GetAsync("/api/v1/wallets?archived=all")).JsonAsync();
        wallets.EnumerateArray().Select(w => w.GetProperty("id").GetGuid()).ShouldNotContain(id);
        var now = await (await http.GetAsync("/api/v1/now")).JsonAsync();
        now.GetProperty("totalBalanceCents").GetInt64().ShouldBe(-30_000);
        now.GetProperty("savedCents").GetInt64().ShouldBe(30_000);

        // O mês não ganha Entrada nem Saída: só a transferência para fora do total.
        var month = await (await http.GetAsync("/api/v1/months/2026-04")).JsonAsync();
        month.GetProperty("actual").GetProperty("incomeCents").GetInt64().ShouldBe(0);
        month.GetProperty("actual").GetProperty("expenseCents").GetInt64().ShouldBe(0);
        month.GetProperty("actual").GetProperty("transfersOutCents").GetInt64().ShouldBe(30_000);
        month.GetProperty("actual").GetProperty("finalBalanceCents").GetInt64().ShouldBe(-30_000);
        var transfer = month.GetProperty("transfers")[0];
        transfer.GetProperty("investmentId").GetGuid().ShouldBe(id);
        transfer.GetProperty("investmentName").GetString().ShouldBe("Reserva de emergência");

        // Nem nos gastos por categoria.
        var analysis = await (await http.GetAsync("/api/v1/analysis/categories?from=2026-04&to=2026-04")).JsonAsync();
        analysis.ToString().ShouldNotContain("30000");
    }

    [Fact]
    public async Task Rendimento_negativo_sem_carteira_e_editar_ou_excluir_movimento_antigo_recalcula()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var id = await CreateItemAsync(http);

        var aporte = await PostOkAsync(http, $"/api/v1/investments/{id}/contributions", new { amount = "500", date = "2026-04-10" });
        var valor = await PostOkAsync(http, $"/api/v1/investments/{id}/valuations", new { balance = "1.450", date = "2026-04-30" });
        valor.GetProperty("movement").GetProperty("yieldCents").GetInt64().ShouldBe(-5_000);
        valor.GetProperty("investment").GetProperty("period").GetProperty("yieldCents").GetInt64().ShouldBe(-5_000);

        // O aporte antigo era 400, não 500: o rendimento do trecho passa a ser +50.
        var movement = aporte.GetProperty("movement");
        var update = await http.PutAsJsonAsync($"/api/v1/investments/{id}/movements/{movement.GetProperty("id").GetGuid()}", new
        {
            amount = "400",
            date = "2026-04-10",
            version = movement.GetProperty("version").GetInt64(),
        });
        update.StatusCode.ShouldBe(HttpStatusCode.OK, await update.Content.ReadAsStringAsync());
        (await DetailAsync(http, id)).GetProperty("investment").GetProperty("period").GetProperty("yieldCents").GetInt64().ShouldBe(5_000);

        // Excluído, o rendimento é tudo o que passou de 1.000: +450.
        (await http.DeleteAsync($"/api/v1/investments/{id}/movements/{movement.GetProperty("id").GetGuid()}")).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await DetailAsync(http, id)).GetProperty("investment").GetProperty("period").GetProperty("yieldCents").GetInt64().ShouldBe(45_000);

        // Previsto sem carteira é recusado.
        var planned = await http.PostAsJsonAsync($"/api/v1/investments/{id}/contributions", new { amount = "10", date = "2026-05-10", status = "planned" });
        ((int)planned.StatusCode).ShouldBe(422);
    }

    [Fact]
    public async Task Aporte_recorrente_fica_previsto_e_so_entra_no_saldo_ao_confirmar()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CardTestSupport.CreateWalletAsync(http, "Azul");
        var id = await CreateItemAsync(http, initial: "0");

        var recurrence = await PostOkAsync(http, "/api/v1/recurrences", new
        {
            kind = "investment_contribution",
            description = "Guardar",
            amount = "100",
            dayOfMonth = 10,
            walletId = azul.Id,
            investmentId = id,
            startMonth = "2026-05",
            endType = "none",
        }, HttpStatusCode.Created);
        recurrence.GetProperty("kind").GetString().ShouldBe("investment_contribution");
        recurrence.GetProperty("investmentId").GetGuid().ShouldBe(id);

        var item = (await DetailAsync(http, id, "")).GetProperty("investment");
        item.GetProperty("balanceCents").GetInt64().ShouldBe(0);
        item.GetProperty("plannedBalanceCents").GetInt64().ShouldBeGreaterThan(0);
        (await WalletBalanceAsync(http, azul.Id)).ShouldBe(0);

        // No mês, sai da carteira só no Previsto.
        var may = await (await http.GetAsync("/api/v1/months/2026-05")).JsonAsync();
        may.GetProperty("planned").GetProperty("transfersOutCents").GetInt64().ShouldBe(10_000);
        may.GetProperty("actual").GetProperty("transfersOutCents").GetInt64().ShouldBe(0);
        var occurrence = may.GetProperty("transfers")[0];
        occurrence.GetProperty("status").GetString().ShouldBe("planned");

        var confirm = await http.PatchAsJsonAsync($"/api/v1/investments/{id}/movements/{occurrence.GetProperty("id").GetGuid()}/status", new { status = "settled" });
        confirm.StatusCode.ShouldBe(HttpStatusCode.OK, await confirm.Content.ReadAsStringAsync());
        (await DetailAsync(http, id, "")).GetProperty("investment").GetProperty("balanceCents").GetInt64().ShouldBe(10_000);
        (await WalletBalanceAsync(http, azul.Id)).ShouldBe(-10_000);

        // Encerrar apaga os aportes previstos que faltam, mas não o confirmado.
        var end = await PostOkAsync(http, $"/api/v1/recurrences/{recurrence.GetProperty("id").GetGuid()}/end", new { fromMonth = "2026-06" });
        end.GetProperty("deletedCount").GetInt32().ShouldBeGreaterThan(0);
        var after = (await DetailAsync(http, id, "")).GetProperty("investment");
        after.GetProperty("plannedBalanceCents").GetInt64().ShouldBe(10_000);
    }

    [Fact]
    public async Task Recorrencia_de_saida_vira_aporte_sem_duplicar_lancamentos()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CardTestSupport.CreateWalletAsync(http, "Azul");
        var id = await CreateItemAsync(http, initial: "0");

        var recurrence = await PostOkAsync(http, "/api/v1/recurrences", new
        {
            kind = "expense",
            description = "Reserva",
            amount = "200",
            dayOfMonth = 5,
            walletId = azul.Id,
            startMonth = "2026-03",
            endType = "none",
        }, HttpStatusCode.Created);
        var recurrenceId = recurrence.GetProperty("id").GetGuid();

        // Março já foi pago como Saída.
        var march = await (await http.GetAsync("/api/v1/months/2026-03")).JsonAsync();
        var marchEntry = march.GetProperty("entries")[0];
        (await http.PatchAsJsonAsync($"/api/v1/entries/{marchEntry.GetProperty("id").GetGuid()}/status", new { status = "settled" })).StatusCode.ShouldBe(HttpStatusCode.OK);
        var entriesBefore = (await (await http.GetAsync("/api/v1/recurrences/" + recurrenceId)).JsonAsync()).GetProperty("generatedUntilMonth").GetString();

        var converted = await PostOkAsync(http, $"/api/v1/investments/{id}/convert-recurrence", new { recurrenceId });
        var count = converted.GetProperty("convertedCount").GetInt32();
        count.ShouldBeGreaterThan(1);
        converted.GetProperty("investment").GetProperty("balanceCents").GetInt64().ShouldBe(20_000); // só março estava pago

        // Nenhuma Saída sobrou; cada mês tem uma transferência só.
        var marchAfter = await (await http.GetAsync("/api/v1/months/2026-03")).JsonAsync();
        marchAfter.GetProperty("entries").GetArrayLength().ShouldBe(0);
        marchAfter.GetProperty("transfers").GetArrayLength().ShouldBe(1);
        marchAfter.GetProperty("actual").GetProperty("expenseCents").GetInt64().ShouldBe(0);
        var april = await (await http.GetAsync("/api/v1/months/2026-04")).JsonAsync();
        april.GetProperty("transfers").GetArrayLength().ShouldBe(1);
        april.GetProperty("transfers")[0].GetProperty("status").GetString().ShouldBe("planned");

        var after = await (await http.GetAsync("/api/v1/recurrences/" + recurrenceId)).JsonAsync();
        after.GetProperty("kind").GetString().ShouldBe("investment_contribution");
        after.GetProperty("generatedUntilMonth").GetString().ShouldBe(entriesBefore);
        (await DetailAsync(http, id, "")).GetProperty("movements").GetArrayLength().ShouldBe(count);
    }

    [Fact]
    public async Task Saida_avulsa_vira_aporte_e_item_e_editado_arquivado_e_excluido()
    {
        var (http, _) = await CardTestSupport.NewSpaceAsync(Factory);
        var azul = await CardTestSupport.CreateWalletAsync(http, "Azul");
        var id = await CreateItemAsync(http, "Tesouro Selic", "0");

        var entry = await PostOkAsync(http, "/api/v1/entries", new
        {
            kind = "expense",
            description = "Tesouro",
            amount = "150",
            date = "2026-04-05",
            walletId = azul.Id,
            status = "settled",
        }, HttpStatusCode.Created);
        var converted = await PostOkAsync(http, $"/api/v1/investments/{id}/convert-entry", new { entryId = entry.GetProperty("id").GetGuid() });
        converted.GetProperty("investment").GetProperty("balanceCents").GetInt64().ShouldBe(15_000);
        (await WalletBalanceAsync(http, azul.Id)).ShouldBe(-15_000);
        (await http.GetAsync($"/api/v1/entries/{entry.GetProperty("id").GetGuid()}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        // Lançamento ou transferência comum para o item é recusado: só aporte e saque mexem nele.
        (await http.PostAsJsonAsync("/api/v1/entries", new { kind = "income", description = "x", amount = "1", date = "2026-04-05", walletId = id }))
            .StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await http.PostAsJsonAsync("/api/v1/transfers", new { fromWalletId = azul.Id, toWalletId = id, amount = "1", date = "2026-04-05" }))
            .StatusCode.ShouldBe(HttpStatusCode.NotFound);

        // Editar com meta.
        var current = (await DetailAsync(http, id, "")).GetProperty("investment");
        var put = await http.PutAsJsonAsync($"/api/v1/investments/{id}", new
        {
            name = "Tesouro Selic 2029",
            type = "fixed_income",
            color = "#1E88E5",
            initialBalance = "0",
            initialBalanceDate = "2026-03-31",
            goalAmount = "10.000",
            goalDate = "2027-12-31",
            version = current.GetProperty("version").GetInt64(),
        });
        put.StatusCode.ShouldBe(HttpStatusCode.OK, await put.Content.ReadAsStringAsync());
        var edited = await put.JsonAsync();
        edited.GetProperty("goalCents").GetInt64().ShouldBe(1_000_000);
        edited.GetProperty("type").GetString().ShouldBe("fixed_income");

        // Com movimentos não exclui; arquiva e sai do total guardado.
        (await http.DeleteAsync($"/api/v1/investments/{id}")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await PostOkAsync(http, $"/api/v1/investments/{id}/archive", new { })).GetProperty("archived").GetBoolean().ShouldBeTrue();
        var list = await (await http.GetAsync("/api/v1/investments")).JsonAsync();
        list.GetProperty("items").GetArrayLength().ShouldBe(0);
        list.GetProperty("savedCents").GetInt64().ShouldBe(0);
        ((int)(await http.PostAsJsonAsync($"/api/v1/investments/{id}/contributions", new { amount = "1", date = "2026-04-05" })).StatusCode).ShouldBe(422);

        // Item sem movimento pode ser excluído.
        var empty = await CreateItemAsync(http, "Vazio", "0");
        (await http.DeleteAsync($"/api/v1/investments/{empty}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }
}
