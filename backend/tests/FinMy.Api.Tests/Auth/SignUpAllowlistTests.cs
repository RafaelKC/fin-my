using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FinMy.Api.Tests.Support;
using FinMy.Application.Tests.Infrastructure;
using Shouldly;

namespace FinMy.Api.Tests.Auth;

/// <summary>Cadastro restrito por <c>SignUp:AllowedEmails</c>: só os e-mails da lista criam conta (sem diferenciar caixa).</summary>
public class SignUpAllowlistTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    protected override IReadOnlyDictionary<string, string?>? Settings => new Dictionary<string, string?>
    {
        ["SignUp:AllowedEmails:0"] = "lia@exemplo.com",
        ["SignUp:AllowedEmails:1"] = " Leo@Exemplo.com ",
    };

    private Task<HttpResponseMessage> SignUpAsync(string email) =>
        Client.PostAsJsonAsync("/api/v1/auth/signup", new { name = "Pessoa Teste", email, password = "senha-forte-123" });

    [Theory]
    [InlineData("lia@exemplo.com")]
    [InlineData("LEO@exemplo.COM")]
    public async Task Email_da_lista_cria_conta(string email)
    {
        var response = await SignUpAsync(email);
        response.StatusCode.ShouldBe(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Email_fora_da_lista_e_403_signup_not_allowed()
    {
        var response = await SignUpAsync("bruna@exemplo.com");

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        body.GetProperty("code").GetString().ShouldBe("signup_not_allowed");
    }
}
