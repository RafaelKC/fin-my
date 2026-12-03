using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.Entries;
using FinMy.Api.Tests.Support;
using FinMy.Application.Abstractions;
using FinMy.Application.Tests.Infrastructure;
using FinMy.Domain.Cards;
using FinMy.Domain.Entries;
using Microsoft.EntityFrameworkCore;
using static FinMy.Api.Tests.Cards.CardTestSupport;

namespace FinMy.Api.Tests.Planning;

/// <summary>
/// Itens de crédito do planejamento (<c>kind = card</c>): gasto previsto num cartão, na fatura que vence no mês da coluna. Conta
/// só no Previsto da fatura (somado ao total, até o fechamento), nunca como Saída direta da carteira. "Hoje" é 10/01/2027;
/// dados fictícios (carteira Azul com R$ 2.000,00, cartão Azul fecha dia 18 e vence dia 25).
/// </summary>
public class PlannedCardItemTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private const string Cells = "/api/v1/years/2027/planning/cells";
    private const string Fill = "/api/v1/years/2027/planning/fill";

    private readonly FakeClock _clock = new(At(2027, 1, 10));

    protected override IClock? Clock => _clock;

    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?> { ["RateLimiting:Auth:PermitLimit"] = "100000" };

    private static DateTimeOffset At(int year, int month, int day) => new(year, month, day, 15, 0, 0, TimeSpan.Zero);

    private sealed record Space(HttpClient Http, TestAccount Account, WalletRefDto Azul, CreditCardDto Card);

    private async Task<Space> SpaceAsync()
    {
        _clock.UtcNow = DateTimeOffset.UtcNow;
        var (http, account) = await NewSpaceAsync(Factory);
        var response = await http.PostAsJsonAsync(
            "/api/v1/wallets",
            new { name = "Azul", type = "checking", color = "#1E88E5", initialBalance = "2000", initialBalanceDate = "2027-01-01" });
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var azul = (await response.Content.ReadFromJsonAsync<WalletRefDto>(JsonDefaults.Options))!;
        var card = await CreateCardAsync(http, "Azul", azul.Id);
        _clock.UtcNow = At(2027, 1, 10);
        return new Space(http, account, azul, card);
    }

    private static Task<HttpResponseMessage> PutCard(Space s, string month, string? value, string description = "Streaming Lia", Guid? cardId = null) =>
        s.Http.PutAsJsonAsync(Cells, new { kind = "card", creditCardId = cardId ?? s.Card.Id, description, month, value });

    private static async Task<JsonElement> OkAsync(HttpResponseMessage response)
    {
        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        return await response.JsonAsync();
    }

    private static Task<JsonElement> GridAsync(Space s) => s.Http.GetFromJsonAsync<JsonElement>("/api/v1/years/2027/planning");

    private static Task<JsonElement> MonthAsync(Space s, string month) => s.Http.GetFromJsonAsync<JsonElement>($"/api/v1/months/{month}");

    private static JsonElement Cell(JsonElement row, int month) => row.GetProperty("cells").EnumerateArray().ElementAt(month - 1);

    private static JsonElement Totals(JsonElement body, int month) => body.GetProperty("totals").GetProperty("months").EnumerateArray().ElementAt(month - 1);

    private static long Cents(JsonElement element, string column, string field) => element.GetProperty(column).GetProperty(field).GetInt64();

    private static async Task PurchaseAsync(Space s, string amount, string date)
    {
        var response = await s.Http.PostAsJsonAsync("/api/v1/card-purchases", new { description = "Mercado Lia", amount, date, creditCardId = s.Card.Id });
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
    }

    private async Task<List<PlannedCardItem>> ItemsAsync(Space s) =>
        await WithDbAsync(Factory, s.Account, (db, _) => db.Set<PlannedCardItem>().AsNoTracking().ToListAsync());

    [Fact]
    public async Task Criar_item_de_credito_conta_na_fatura_do_mes_e_nao_como_Saida_direta()
    {
        var space = await SpaceAsync();

        var body = await OkAsync(await PutCard(space, "2027-03", "49,90"));

        var row = body.GetProperty("row");
        row.GetProperty("kind").GetString().ShouldBe("card");
        row.GetProperty("key").GetString().ShouldBe($"card:{space.Card.Id}:streaming lia");
        row.GetProperty("creditCardId").GetGuid().ShouldBe(space.Card.Id);
        row.GetProperty("creditCardName").GetString().ShouldBe("Azul");
        row.GetProperty("description").GetString().ShouldBe("Streaming Lia");
        Cell(row, 3).GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        Cell(row, 3).GetProperty("itemCount").GetInt32().ShouldBe(1);
        Cell(row, 3).GetProperty("active").GetBoolean().ShouldBeTrue();

        // A fatura que vence em março leva o item no Previsto; o resultado do mês o conta uma vez só.
        var invoice = Cell(body.GetProperty("invoiceRow"), 3);
        invoice.GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        invoice.GetProperty("plannedItemsCents").GetInt64().ShouldBe(4990);
        invoice.GetProperty("totalCents").GetInt64().ShouldBe(0, "item planejado não é compra");
        Totals(body, 3).GetProperty("expenseCents").GetInt64().ShouldBe(4990);
        Totals(body, 2).GetProperty("expenseCents").GetInt64().ShouldBe(0);

        var grid = await GridAsync(space);
        grid.GetProperty("cardRows").GetArrayLength().ShouldBe(1);
        grid.GetProperty("expenseRows").GetArrayLength().ShouldBe(0, "não vira Saída da carteira");
        Totals(grid, 3).GetRawText().ShouldBe(Totals(body, 3).GetRawText());

        var march = await MonthAsync(space, "2027-03");
        Cents(march, "planned", "expenseCents").ShouldBe(4990);
        Cents(march, "planned", "finalBalanceCents").ShouldBe(200000 - 4990);
        Cents(march, "actual", "expenseCents").ShouldBe(0);
        march.GetProperty("entries").GetArrayLength().ShouldBe(0);
        var line = march.GetProperty("invoices").EnumerateArray().Single();
        line.GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        line.GetProperty("totalCents").GetInt64().ShouldBe(0);

        var detail = await space.Http.GetFromJsonAsync<JsonElement>($"{CardsUrl}/{space.Card.Id}/invoices/2027-03");
        detail.GetProperty("totalCents").GetInt64().ShouldBe(0, "Total, Restante e limite não mudam");
        detail.GetProperty("purchases").GetArrayLength().ShouldBe(0);
        (await WithDbAsync(Factory, space.Account, (db, _) => db.Set<Entry>().AsNoTracking().CountAsync())).ShouldBe(0);
    }

    [Fact]
    public async Task Item_soma_ao_total_lancado_e_compete_com_a_estimativa()
    {
        var space = await SpaceAsync();
        await PurchaseAsync(space, "200", "2027-04-20"); // fatura de maio (fecha 18/05)

        var body = await OkAsync(await PutCard(space, "2027-05", "50"));
        Cell(body.GetProperty("invoiceRow"), 5).GetProperty("plannedCents").GetInt64().ShouldBe(25000);
        Totals(body, 5).GetProperty("expenseCents").GetInt64().ShouldBe(25000);

        var estimate = await space.Http.PutAsJsonAsync($"{CardsUrl}/{space.Card.Id}/invoices/2027-05/estimate", new { amount = "300" });
        estimate.StatusCode.ShouldBe(HttpStatusCode.OK);
        var grid = await GridAsync(space);
        Cell(grid.GetProperty("invoiceRows").EnumerateArray().Single(), 5).GetProperty("plannedCents").GetInt64().ShouldBe(30000);

        var lower = await space.Http.PutAsJsonAsync($"{CardsUrl}/{space.Card.Id}/invoices/2027-05/estimate", new { amount = "220" });
        lower.StatusCode.ShouldBe(HttpStatusCode.OK);
        var may = await MonthAsync(space, "2027-05");
        Cents(may, "planned", "expenseCents").ShouldBe(25000, "estimativa abaixo de total + itens não baixa o previsto");
    }

    [Fact]
    public async Task Depois_do_fechamento_o_item_deixa_de_contar()
    {
        var space = await SpaceAsync();
        await PurchaseAsync(space, "80", "2027-01-05"); // fatura de janeiro (fecha 18/01)
        await OkAsync(await PutCard(space, "2027-01", "50"));
        Cents(await MonthAsync(space, "2027-01"), "planned", "expenseCents").ShouldBe(13000);

        _clock.UtcNow = At(2027, 1, 18);

        var grid = await GridAsync(space);
        var row = grid.GetProperty("cardRows").EnumerateArray().Single();
        Cell(row, 1).GetProperty("active").GetBoolean().ShouldBeFalse();
        Cell(row, 1).GetProperty("plannedCents").GetInt64().ShouldBe(5000, "o item continua visível");
        var invoice = Cell(grid.GetProperty("invoiceRows").EnumerateArray().Single(), 1);
        invoice.GetProperty("plannedCents").GetInt64().ShouldBe(8000);
        invoice.GetProperty("plannedItemsCents").GetInt64().ShouldBe(0);
        Cents(await MonthAsync(space, "2027-01"), "planned", "expenseCents").ShouldBe(8000);
    }

    [Fact]
    public async Task Alterar_e_limpar_o_valor_altera_e_exclui_com_desfazer()
    {
        var space = await SpaceAsync();
        await OkAsync(await PutCard(space, "2027-03", "49,90"));

        var changed = await OkAsync(await PutCard(space, "2027-03", "=40+15"));
        Cell(changed.GetProperty("row"), 3).GetProperty("plannedCents").GetInt64().ShouldBe(5500);
        (await ItemsAsync(space)).Count.ShouldBe(1);

        var cleared = await OkAsync(await PutCard(space, "2027-03", ""));
        Cell(cleared.GetProperty("row"), 3).GetProperty("itemCount").GetInt32().ShouldBe(0);
        Totals(cleared, 3).GetProperty("expenseCents").GetInt64().ShouldBe(0);
        var batchId = cleared.GetProperty("deletionBatchId").GetGuid();
        (await GridAsync(space)).GetProperty("cardRows").GetArrayLength().ShouldBe(0);

        var restore = await space.Http.PostAsync($"/api/v1/deletions/{batchId}/restore", null);
        restore.IsSuccessStatusCode.ShouldBeTrue(await restore.Content.ReadAsStringAsync());
        var grid = await GridAsync(space);
        Cell(grid.GetProperty("cardRows").EnumerateArray().Single(), 3).GetProperty("plannedCents").GetInt64().ShouldBe(5500);
    }

    [Fact]
    public async Task Preencher_cria_nos_meses_vazios_e_pula_os_que_ja_tem_item()
    {
        var space = await SpaceAsync();
        await OkAsync(await PutCard(space, "2027-03", "10"));
        string[] months = ["2027-02", "2027-03", "2027-04"];

        var response = await space.Http.PostAsJsonAsync(
            Fill, new { kind = "card", creditCardId = space.Card.Id, description = "streaming lia", amount = "49,90", months });
        var body = await OkAsync(response);

        body.GetProperty("created").GetInt32().ShouldBe(2);
        body.GetProperty("skipped").GetInt32().ShouldBe(1);
        var row = body.GetProperty("row");
        row.GetProperty("description").GetString().ShouldBe("Streaming Lia", "a linha já existia: mantém a descrição dela");
        Cell(row, 2).GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        Cell(row, 3).GetProperty("plannedCents").GetInt64().ShouldBe(1000);
        Cell(row, 4).GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        Cell(body.GetProperty("invoiceRow"), 4).GetProperty("plannedCents").GetInt64().ShouldBe(4990);
        Totals(body, 4).GetProperty("expenseCents").GetInt64().ShouldBe(4990);
    }

    [Fact]
    public async Task Validacoes_cartao_obrigatorio_existente_e_ativo_e_descricao()
    {
        var space = await SpaceAsync();

        var noCard = await space.Http.PutAsJsonAsync(Cells, new { kind = "card", description = "Streaming", month = "2027-03", value = "10" });
        noCard.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await noCard.JsonAsync()).GetProperty("code").GetString().ShouldBe("creditCardId.required");

        var unknown = await PutCard(space, "2027-03", "10", cardId: Guid.CreateVersion7());
        unknown.StatusCode.ShouldBe(HttpStatusCode.NotFound);

        var noDescription = await PutCard(space, "2027-03", "10", description: "  ");
        noDescription.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await noDescription.JsonAsync()).GetProperty("code").GetString().ShouldBe("description.required");

        await OkAsync(await PutCard(space, "2027-03", "10"));
        (await space.Http.PostAsync($"{CardsUrl}/{space.Card.Id}/archive", null)).IsSuccessStatusCode.ShouldBeTrue();

        var archived = await PutCard(space, "2027-04", "10");
        archived.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await archived.JsonAsync()).GetProperty("code").GetString().ShouldBe("credit_card.archived");
        string[] months = ["2027-05"];
        var fill = await space.Http.PostAsJsonAsync(Fill, new { kind = "card", creditCardId = space.Card.Id, description = "Streaming Lia", amount = "10", months });
        fill.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);

        // Arquivado: a linha continua no ano e ainda dá para apagar o item.
        var grid = await GridAsync(space);
        grid.GetProperty("cardRows").EnumerateArray().Single().GetProperty("archived").GetBoolean().ShouldBeTrue();
        await OkAsync(await PutCard(space, "2027-03", ""));
        (await ItemsAsync(space)).Count.ShouldBe(0);
    }
}
