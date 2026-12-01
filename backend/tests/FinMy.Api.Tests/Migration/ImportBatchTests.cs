using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Mcp;
using FinMy.Application.Tests.Infrastructure;

namespace FinMy.Api.Tests.Migration;

/// <summary>Importação em lote (<c>POST /api/v1/imports/batch</c>). Espaço "Lia" (dados fictícios); hoje é 2026-03-20; cartão Verde fecha 18, vence 25.</summary>
public class ImportBatchTests(PostgresFixture postgres) : McpTestBase(postgres)
{
    [Fact]
    public async Task Importa_lancamento_transferencia_compra_na_fatura_pedida_e_pagamento_e_devolve_erros_por_item()
    {
        var (space, mcp) = await ConnectLiaAsync();
        await using var session = mcp;

        var response = await space.Http.PostAsJsonAsync("/api/v1/imports/batch", new
        {
            entries = new object[]
            {
                new { kind = "expense", description = "Padaria", amount = "12,50", date = "2026-01-15", walletId = space.Azul, status = "settled" },
                new { kind = "expense", description = "Sem carteira", amount = "1,00", date = "2026-01-15", status = "settled" },
            },
            transfers = new[] { new { fromWalletId = space.Azul, toWalletId = space.Caixa, amount = "10,00", date = "2026-01-16", description = "Reserva" } },
            purchases = new[] { new { creditCardId = space.Verde, description = "Livro", amount = "80,00", nature = "debit", date = "2026-01-10", dueMonth = "2026-02" } },
            payments = new[] { new { creditCardId = space.Verde, dueMonth = "2026-02", amount = "500,00", date = "2026-02-20", walletId = space.Azul } },
        });

        response.StatusCode.ShouldBe(HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("entries").GetInt32().ShouldBe(1);
        body.GetProperty("transfers").GetInt32().ShouldBe(1);
        body.GetProperty("purchases").GetInt32().ShouldBe(1);
        body.GetProperty("payments").GetInt32().ShouldBe(1);
        var error = body.GetProperty("errors").EnumerateArray().Single();
        error.GetProperty("type").GetString().ShouldBe("entry");
        error.GetProperty("index").GetInt32().ShouldBe(1);
        body.GetProperty("warnings").EnumerateArray().ShouldHaveSingleItem();

        // 10/01 cairia na fatura de janeiro (fecha 18/01); foi pedida a de fevereiro, que fica paga com o pagamento limitado ao restante.
        var invoice = await space.Http.GetFromJsonAsync<JsonElement>($"/api/v1/credit-cards/{space.Verde}/invoices/2026-02");
        invoice.GetProperty("purchases").EnumerateArray().Select(p => p.GetProperty("description").GetString()).ShouldContain("Livro");
        invoice.GetProperty("status").GetString().ShouldBe("paid");
    }
}
