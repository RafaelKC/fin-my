using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Cards;
using FinMy.Api.Tests.OAuth;
using FinMy.Api.Tests.Support;
using FinMy.Application.Tests.Infrastructure;
using FinMy.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shouldly;

namespace FinMy.Api.Tests.Widget;

/// <summary>Sugestões de lançamento lidas das notificações de banco (010): celular envia, app lista, lança ou descarta.</summary>
public class SuggestionTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    private OAuthFlow Flow => field ??= new OAuthFlow(Factory);

    private async Task<HttpResponseMessage> SubmitAsync(string widget, object body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/widget/suggestions") { Content = JsonContent.Create(body) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", widget);
        return await Flow.Raw.SendAsync(request);
    }

    private async Task<HttpResponseMessage> WidgetAsync(HttpMethod method, string token, string path)
    {
        using var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await Flow.Raw.SendAsync(request);
    }

    private async Task<HttpResponseMessage> WidgetJsonAsync(string token, string path, object body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return await Flow.Raw.SendAsync(request);
    }

    private async Task<Guid> SubmittedIdAsync(string widget, object body) =>
        (await (await SubmitAsync(widget, body)).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

    private async Task<string> ViaAsync(string table, Guid id)
    {
        await using var scope = Factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<FinMyDbContext>();
        var rows = table switch
        {
            "entries" => db.Database.SqlQuery<string>($"select created_via as \"Value\" from entries where id = {id}"),
            "card_purchases" => db.Database.SqlQuery<string>($"select created_via as \"Value\" from card_purchases where id = {id}"),
            _ => throw new ArgumentOutOfRangeException(nameof(table)),
        };
        return (await rows.ToListAsync()).Single();
    }

    private static object Notificacao(string key, string bank = "380", string kind = "card_purchase", string occurredAt = "2026-03-20T14:05:00Z") => new
    {
        source = "PicPay",
        bank,
        kind,
        description = "Padaria X",
        amountCents = 4590,
        occurredAt,
        cardLast4 = "1234",
        rawText = "Compra de R$ 45,90 em PADARIA X",
        dedupeKey = key,
    };

    private async Task<(HttpClient App, string Widget, Guid CardId)> SetupAsync()
    {
        var (app, account) = await CardTestSupport.NewSpaceAsync(Factory, "Lia");
        var wallet = await CardTestSupport.CreateWalletAsync(app, "Azul");
        var card = await app.PostAsJsonAsync("/api/v1/credit-cards", new { name = "PicPay", closingDay = 3, dueDay = 10, paymentWalletId = wallet.Id, color = "#11C76F", bank = "380" });
        card.StatusCode.ShouldBe(HttpStatusCode.Created);
        var cardId = (await card.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var widget = (await Flow.ConnectAndroidAsync(account.AccessToken)).AccessToken;
        return (app, widget, cardId);
    }

    [Fact]
    public async Task Celular_envia_e_app_lista_com_o_cartao_do_mesmo_banco_sem_repetir_a_notificacao()
    {
        var (app, widget, cardId) = await SetupAsync();

        var first = await SubmitAsync(widget, Notificacao("k1"));
        first.StatusCode.ShouldBe(HttpStatusCode.Created, await first.Content.ReadAsStringAsync());
        (await SubmitAsync(widget, Notificacao("k1"))).StatusCode.ShouldBe(HttpStatusCode.OK); // mesma notificação

        var list = (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).EnumerateArray().ToList();
        list.Count.ShouldBe(1);
        var s = list[0];
        s.GetProperty("description").GetString().ShouldBe("Padaria X");
        s.GetProperty("amountText").GetString().ShouldBe("R$ 45,90");
        s.GetProperty("kind").GetString().ShouldBe("card_purchase");
        s.GetProperty("cardLast4").GetString().ShouldBe("1234");
        s.GetProperty("suggestedCreditCardId").GetGuid().ShouldBe(cardId);
    }

    [Fact]
    public async Task Lancada_e_descartada_saem_da_lista()
    {
        var (app, widget, _) = await SetupAsync();
        var a = (await (await SubmitAsync(widget, Notificacao("a"))).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var b = (await (await SubmitAsync(widget, Notificacao("b"))).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        (await app.PostAsJsonAsync($"/api/v1/suggestions/{a}/added", new { linkedId = Guid.NewGuid() })).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await app.PostAsync($"/api/v1/suggestions/{b}/dismiss", null)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(0);
    }

    [Fact]
    public async Task Dados_invalidos_sao_422_e_outro_espaco_nao_ve_nem_resolve()
    {
        var (_, widget, _) = await SetupAsync();
        ((int)(await SubmitAsync(widget, new { kind = "x", amountCents = 10, dedupeKey = "z" })).StatusCode).ShouldBe(422);
        ((int)(await SubmitAsync(widget, new { kind = "expense", amountCents = 0, dedupeKey = "z" })).StatusCode).ShouldBe(422);
        var id = (await (await SubmitAsync(widget, Notificacao("c", kind: "expense"))).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        var (bruna, _) = await CardTestSupport.NewSpaceAsync(Factory, "Bruna");
        (await bruna.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(0);
        (await bruna.PostAsync($"/api/v1/suggestions/{id}/dismiss", null)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await bruna.GetAsync($"/api/v1/suggestions/{id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    // ---- "Adicionar" direto na notificação (token do app Android) ----

    [Fact]
    public async Task Adicionar_compra_mostra_o_cartao_do_banco_grava_pelo_canal_do_android_e_nao_duplica()
    {
        var (app, widget, cardId) = await SetupAsync();
        var id = await SubmittedIdAsync(widget, Notificacao("add-1"));

        var preview = await WidgetAsync(HttpMethod.Get, widget, $"/api/v1/widget/suggestions/{id}");
        preview.StatusCode.ShouldBe(HttpStatusCode.OK, await preview.Content.ReadAsStringAsync());
        var plan = await preview.Content.ReadFromJsonAsync<JsonElement>();
        plan.GetProperty("targetKind").GetString().ShouldBe("credit_card");
        plan.GetProperty("targetId").GetGuid().ShouldBe(cardId);
        plan.GetProperty("targetName").GetString().ShouldBe("PicPay");
        plan.GetProperty("amount").GetProperty("text").GetString().ShouldBe("R$ 45,90");
        plan.GetProperty("date").GetString().ShouldBe("2026-03-20");
        plan.GetProperty("status").GetString().ShouldBe("pending");

        var accept = await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/accept");
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        var linked = (await accept.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("linkedId").GetGuid();

        var purchase = await app.GetFromJsonAsync<JsonElement>($"/api/v1/card-purchases/{linked}");
        purchase.GetProperty("creditCardId").GetGuid().ShouldBe(cardId);
        purchase.GetProperty("description").GetString().ShouldBe("Padaria X");
        purchase.GetProperty("amountCents").GetInt64().ShouldBe(4590);
        purchase.GetProperty("date").GetString().ShouldBe("2026-03-20");
        (await ViaAsync("card_purchases", linked)).ShouldBe("android_widget");
        (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(0);

        var again = await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/accept");
        again.StatusCode.ShouldBe(HttpStatusCode.Conflict);
        (await again.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString().ShouldBe("suggestion.already_resolved");
    }

    [Fact]
    public async Task Adicionar_saida_sem_carteira_do_banco_usa_o_padrao_e_o_dia_da_notificacao_no_fuso_do_app()
    {
        var (app, widget, _) = await SetupAsync();
        var cofre = await CardTestSupport.CreateWalletAsync(app, "Cofre");
        (await app.PostAsJsonAsync("/api/v1/entries", new { kind = "expense", description = "Padaria X", amount = "10", date = "2026-03-01", walletId = cofre.Id, status = "settled" }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);
        // 02:00 UTC do dia 20 ainda é dia 19 em São Paulo.
        var id = await SubmittedIdAsync(widget, Notificacao("add-2", bank: "001", kind: "expense", occurredAt: "2026-03-20T02:00:00Z"));

        var plan = await (await WidgetAsync(HttpMethod.Get, widget, $"/api/v1/widget/suggestions/{id}")).Content.ReadFromJsonAsync<JsonElement>();
        plan.GetProperty("targetKind").GetString().ShouldBe("wallet");
        plan.GetProperty("targetName").GetString().ShouldBe("Cofre"); // a do lançamento mais recente com a mesma descrição

        var accept = await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/accept");
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        var linked = (await accept.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("linkedId").GetGuid();

        var entry = await app.GetFromJsonAsync<JsonElement>($"/api/v1/entries/{linked}");
        entry.GetProperty("kind").GetString().ShouldBe("expense");
        entry.GetProperty("walletId").GetGuid().ShouldBe(cofre.Id);
        entry.GetProperty("amountCents").GetInt64().ShouldBe(4590);
        entry.GetProperty("date").GetString().ShouldBe("2026-03-19");
        entry.GetProperty("status").GetString().ShouldBe("settled"); // data passada: regra do app
        (await ViaAsync("entries", linked)).ShouldBe("android_widget");
    }

    [Fact]
    public async Task Adicionar_com_descricao_grava_a_descricao_digitada_na_notificacao()
    {
        var (app, widget, _) = await SetupAsync();
        var id = await SubmittedIdAsync(widget, Notificacao("desc-1"));

        var accept = await WidgetJsonAsync(widget, $"/api/v1/widget/suggestions/{id}/accept", new { description = "  Café da manhã  " });
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        var body = await accept.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("description").GetString().ShouldBe("Café da manhã");

        var purchase = await app.GetFromJsonAsync<JsonElement>($"/api/v1/card-purchases/{body.GetProperty("linkedId").GetGuid()}");
        purchase.GetProperty("description").GetString().ShouldBe("Café da manhã");
    }

    [Fact]
    public async Task Adicionar_com_descricao_vazia_mantem_a_da_notificacao_e_longa_demais_e_422()
    {
        var (app, widget, _) = await SetupAsync();
        var id = await SubmittedIdAsync(widget, Notificacao("desc-2"));
        var tooLong = await WidgetJsonAsync(widget, $"/api/v1/widget/suggestions/{id}/accept", new { description = new string('a', 81) });
        ((int)tooLong.StatusCode).ShouldBe(422, await tooLong.Content.ReadAsStringAsync());
        (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(1); // continua pendente

        var accept = await WidgetJsonAsync(widget, $"/api/v1/widget/suggestions/{id}/accept", new { description = "   " });
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        (await accept.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("description").GetString().ShouldBe("Padaria X");
    }

    [Fact]
    public async Task Descartar_pela_notificacao_e_so_com_o_token_do_android_e_no_proprio_espaco()
    {
        var (app, widget, _) = await SetupAsync();
        var id = await SubmittedIdAsync(widget, Notificacao("add-3"));

        var (_, bruna) = await CardTestSupport.NewSpaceAsync(Factory, "Bruna");
        var brunaWidget = (await Flow.ConnectAndroidAsync(bruna.AccessToken)).AccessToken;
        (await WidgetAsync(HttpMethod.Get, brunaWidget, $"/api/v1/widget/suggestions/{id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await WidgetAsync(HttpMethod.Post, brunaWidget, $"/api/v1/widget/suggestions/{id}/accept")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await WidgetAsync(HttpMethod.Post, brunaWidget, $"/api/v1/widget/suggestions/{id}/dismiss")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await app.PostAsync($"/api/v1/widget/suggestions/{id}/accept", null)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized); // JWT do app

        (await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/dismiss")).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(0);
        (await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/accept")).StatusCode.ShouldBe(HttpStatusCode.Conflict);
    }

    // ---- Baixa pelo Pix recebido: Entrada Prevista de mesmo valor e data perto ----

    private static object Pix(string key, long amountCents, string occurredAt = "2026-03-20T14:05:00Z") => new
    {
        source = "PicPay",
        bank = "380",
        kind = "income",
        description = "Pix recebido de Nicolas",
        amountCents,
        occurredAt,
        rawText = "Você recebeu um Pix",
        dedupeKey = key,
    };

    private static async Task<Guid> PlannedIncomeAsync(HttpClient app, Guid walletId, string description, string amount, string date, Guid? tagId = null)
    {
        var response = await app.PostAsJsonAsync("/api/v1/entries", new
        {
            kind = "income",
            description,
            amount,
            date,
            walletId,
            status = "planned",
            tagIds = tagId is { } t ? new[] { t } : Array.Empty<Guid>(),
        });
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Pix_recebido_acha_a_entrada_prevista_e_adicionar_marca_ela_como_recebida()
    {
        var (app, widget, _) = await SetupAsync();
        var wallet = await CardTestSupport.CreateWalletAsync(app, "Nubank");
        var tag = await app.PostAsJsonAsync("/api/v1/tags", new { name = "Nicolas", isSettlement = true });
        var tagId = (await tag.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        await PlannedIncomeAsync(app, wallet.Id, "Outra entrada", "523,90", "2026-03-25"); // sem tag de acerto: perde
        var cobranca = await PlannedIncomeAsync(app, wallet.Id, "NICOLAS | PC", "523,90", "2026-03-31", tagId);
        await PlannedIncomeAsync(app, wallet.Id, "Longe demais", "523,91", "2026-05-31", tagId);

        var id = await SubmittedIdAsync(widget, Pix("pix-1", 52391));

        var listed = (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions"))[0].GetProperty("matchedEntry");
        listed.GetProperty("id").GetGuid().ShouldBe(cobranca);
        listed.GetProperty("description").GetString().ShouldBe("NICOLAS | PC");

        var plan = await (await WidgetAsync(HttpMethod.Get, widget, $"/api/v1/widget/suggestions/{id}")).Content.ReadFromJsonAsync<JsonElement>();
        plan.GetProperty("targetKind").GetString().ShouldBe("planned_entry");
        plan.GetProperty("targetId").GetGuid().ShouldBe(cobranca);
        plan.GetProperty("targetName").GetString().ShouldBe("NICOLAS | PC");

        var accept = await WidgetAsync(HttpMethod.Post, widget, $"/api/v1/widget/suggestions/{id}/accept");
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        (await accept.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("linkedId").GetGuid().ShouldBe(cobranca);
        (await app.GetFromJsonAsync<JsonElement>($"/api/v1/entries/{cobranca}")).GetProperty("status").GetString().ShouldBe("settled");
        (await app.GetFromJsonAsync<JsonElement>("/api/v1/suggestions")).GetArrayLength().ShouldBe(0);
    }

    [Fact]
    public async Task Pix_sem_entrada_prevista_parecida_lanca_entrada_nova_e_com_descricao_tambem()
    {
        var (app, widget, _) = await SetupAsync();
        var wallet = await CardTestSupport.CreateWalletAsync(app, "Nubank");
        var prevista = await PlannedIncomeAsync(app, wallet.Id, "Aluguel", "100,00", "2026-03-20");

        var semPar = await SubmittedIdAsync(widget, Pix("pix-2", 10500)); // R$ 5,00 a mais: fora da tolerância
        var plan = await (await WidgetAsync(HttpMethod.Get, widget, $"/api/v1/widget/suggestions/{semPar}")).Content.ReadFromJsonAsync<JsonElement>();
        plan.GetProperty("targetKind").GetString().ShouldBe("wallet");

        var comPar = await SubmittedIdAsync(widget, Pix("pix-3", 10000));
        var accept = await WidgetJsonAsync(widget, $"/api/v1/widget/suggestions/{comPar}/accept", new { description = "Outra coisa" });
        accept.StatusCode.ShouldBe(HttpStatusCode.Created, await accept.Content.ReadAsStringAsync());
        var body = await accept.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("targetKind").GetString().ShouldBe("wallet");
        body.GetProperty("linkedId").GetGuid().ShouldNotBe(prevista);
        (await app.GetFromJsonAsync<JsonElement>($"/api/v1/entries/{prevista}")).GetProperty("status").GetString().ShouldBe("planned");
    }
}
