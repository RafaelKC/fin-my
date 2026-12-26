using System.Net.Http.Json;
using FinMy.Api.Tests.Entries;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Mcp;

/// <summary>Ferramentas de investimento (issue #287): consultar guardado e rendimento, aportar, sacar e atualizar valor.</summary>
public class McpInvestmentToolsTests(PostgresFixture postgres) : McpTestBase(postgres)
{
    [Fact]
    public async Task Aporta_saca_atualiza_valor_e_consulta_o_rendimento_pelo_nome()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;
        var created = await space.Http.PostAsJsonAsync("/api/v1/investments", new
        {
            name = "Reserva de emergência",
            type = "reserve",
            color = "#43A047",
            initialBalance = "1.000,00",
            initialBalanceDate = "2026-02-28",
        });
        created.EnsureSuccessStatusCode();

        var aporte = await mcp.OkAsync("contribute_investment", new { investment = "reserva de emergencia", amount = "500", wallet = "Azul", date = "2026-03-10" });
        aporte.GetProperty("movement").GetProperty("viaWallet").GetBoolean().ShouldBeTrue();
        aporte.GetProperty("investment").GetProperty("balanceCents").GetInt64().ShouldBe(150_000);

        await mcp.OkAsync("withdraw_investment", new { investment = "Reserva de emergência", amount = "200", date = "2026-03-15" });

        var valor = await mcp.OkAsync("update_investment_value", new { investment = "Reserva de emergência", balance = "1.313,00", date = "2026-03-20" });
        valor.GetProperty("movement").GetProperty("yieldSincePreviousCents").GetInt64().ShouldBe(1_300);

        var list = await mcp.OkAsync("get_investments", new { from = "2026-03-01", to = "2026-03-20" });
        list.GetProperty("savedCents").GetInt64().ShouldBe(131_300);
        list.GetProperty("savedText").GetString().ShouldBe("R$ 1.313,00");
        list.GetProperty("yieldCents").GetInt64().ShouldBe(1_300);
        var item = list.GetProperty("items")[0];
        item.GetProperty("periodYieldText").GetString().ShouldBe("R$ 13,00");
        item.GetProperty("periodRate").GetDecimal().ShouldBeGreaterThan(0m);

        var error = await mcp.ErrorAsync("contribute_investment", new { investment = "Tesouro", amount = "10" });
        error.GetProperty("code").GetString().ShouldBe("ambiguous_or_not_found");
        error.GetProperty("options").EnumerateArray().Select(o => o.GetString()).ShouldBe(["Reserva de emergência"]);
    }
}
