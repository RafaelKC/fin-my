#pragma warning disable CA1861 // arrays literais como argumentos dos testes

using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Mcp;

/// <summary>
/// Cadastro pelo Claude (<c>create_wallet</c>, <c>create_credit_card</c>, <c>create_tag</c>): montar o Espaço e migrar de outro app.
/// Espaço "Lia" (dados fictícios); "hoje" é 2026-03-20.
/// </summary>
public class McpSetupToolsTests(PostgresFixture postgres) : McpTestBase(postgres)
{
    [Fact]
    public async Task Cria_carteira_com_banco_por_nome_e_saldo_inicial()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var body = await mcp.OkAsync("create_wallet", new { name = "Roxinho", bank = "nubank", initialBalance = "1.250,30", initialBalanceDate = "2026-03-01" });

        var wallet = body.GetProperty("wallet");
        wallet.GetProperty("bank").GetString().ShouldBe("Nubank");
        wallet.GetProperty("color").GetString().ShouldBe("#820AD1");
        wallet.GetProperty("type").GetString().ShouldBe("digital");
        wallet.GetProperty("initialBalanceCents").GetInt64().ShouldBe(125030);

        var catalog = await mcp.OkAsync("list_catalog");
        catalog.GetProperty("wallets").EnumerateArray().Select(w => w.GetProperty("name").GetString()).ShouldContain("Roxinho");
    }

    [Fact]
    public async Task Cria_cartao_pago_pela_carteira_informada_e_aceita_compra_parcelada_em_andamento()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var body = await mcp.OkAsync("create_credit_card", new { name = "Laranja", closingDay = 6, dueDay = 10, paymentWallet = "Caixa", limit = "3.000,00", bank = "077" });

        var card = body.GetProperty("creditCard");
        card.GetProperty("paymentWallet").GetString().ShouldBe("Caixa");
        card.GetProperty("bank").GetString().ShouldBe("Inter");
        card.GetProperty("limitCents").GetInt64().ShouldBe(300000);

        var purchase = await mcp.OkAsync("create_card_purchase", new
        {
            description = "Geladeira",
            amount = "250,00",
            creditCard = "Laranja",
            date = "2025-12-02",
            installments = new { total = 10, mode = "in_progress", nextNumber = 4 },
        });
        purchase.GetProperty("purchases").EnumerateArray().First().GetProperty("installment").GetString().ShouldBe("4/10");
    }

    [Fact]
    public async Task Cria_tag_de_acerto_e_lancamento_com_ela_entra_nos_acertos()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var tag = (await mcp.OkAsync("create_tag", new { name = "Duda", isSettlement = true })).GetProperty("tag");
        tag.GetProperty("isSettlement").GetBoolean().ShouldBeTrue();

        var entry = await mcp.OkAsync("create_entry", new { kind = "expense", description = "Saldo anterior Duda", amount = "80,00", date = "2026-03-01", status = "settled", tags = new[] { "Duda" } });
        entry.GetProperty("entries").EnumerateArray().Single().GetProperty("settlementTag").GetString().ShouldBe("Duda");
    }

    [Fact]
    public async Task Banco_desconhecido_e_nome_repetido_devolvem_erro()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        (await mcp.ErrorAsync("create_wallet", new { name = "Nova", bank = "Banco Imaginário" })).GetProperty("code").GetString().ShouldBe("bank.invalid");
        (await mcp.ErrorAsync("create_tag", new { name = "Bruna", isSettlement = true })).GetProperty("code").GetString().ShouldNotBeNullOrWhiteSpace();
    }
}
