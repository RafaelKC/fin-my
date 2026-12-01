using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Mcp;

/// <summary>Acesso completo à API pelo Claude (<c>api_reference</c>, <c>api_request</c>). Espaço "Lia" (dados fictícios).</summary>
public class McpApiToolsTests(PostgresFixture postgres) : McpTestBase(postgres)
{
    [Fact]
    public async Task Referencia_lista_rotas_do_app_com_corpo_e_esconde_rotas_de_conta()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var routes = (await mcp.OkAsync("api_reference", new { area = "tags" })).GetProperty("routes").GetString()!;

        routes.ShouldContain("PUT /api/v1/tags/{id:guid}");
        routes.ShouldContain("isSettlement");
        var all = (await mcp.OkAsync("api_reference")).GetProperty("routes").GetString()!;
        all.ShouldContain("/api/v1/recurrences");
        all.ShouldNotContain("/api/v1/me/password");
        all.ShouldNotContain("/api/v1/auth");
    }

    [Fact]
    public async Task Request_edita_tag_com_as_regras_do_app_e_o_app_ve_a_mudanca()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var get = await mcp.OkAsync("api_request", new { method = "GET", path = "/api/v1/tags" });
        get.GetProperty("status").GetInt32().ShouldBe(200);
        var lazer = get.GetProperty("body").EnumerateArray().Single(t => t.GetProperty("name").GetString() == "Lazer");

        var put = await mcp.OkAsync("api_request", new
        {
            method = "PUT",
            path = $"/api/v1/tags/{space.Lazer}",
            body = new { name = "Diversão", color = lazer.GetProperty("color").GetString(), isSettlement = false, version = lazer.GetProperty("version").GetInt64() },
        });
        put.GetProperty("status").GetInt32().ShouldBe(200, put.ToString());

        var tags = await space.Http.GetFromJsonAsync<JsonElement>("/api/v1/tags");
        tags.EnumerateArray().Select(t => t.GetProperty("name").GetString()).ShouldContain("Diversão");

        var invalid = await mcp.OkAsync("api_request", new { method = "PUT", path = $"/api/v1/tags/{space.Lazer}", body = new { name = "X" } });
        invalid.GetProperty("ok").GetBoolean().ShouldBeFalse();
    }

    [Fact]
    public async Task Request_recusa_rotas_de_conta_e_fora_da_api()
    {
        var (_, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        (await mcp.ErrorAsync("api_request", new { method = "POST", path = "/api/v1/me/password", body = new { } })).GetProperty("code").GetString().ShouldBe("path.invalid");
        (await mcp.ErrorAsync("api_request", new { method = "GET", path = "/health" })).GetProperty("code").GetString().ShouldBe("path.invalid");
        (await mcp.ErrorAsync("api_request", new { method = "GET", path = "/api/v1/../health" })).GetProperty("code").GetString().ShouldBe("path.invalid");
    }
}
