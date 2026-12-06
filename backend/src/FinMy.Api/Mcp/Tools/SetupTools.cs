using System.ComponentModel;
using System.Globalization;
using System.Text;
using FinMy.Application.Abstractions;
using FinMy.Application.Cards;
using FinMy.Application.Catalog;
using FinMy.Application.Tags;
using FinMy.Application.Wallets;
using FinMy.Domain.Common;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FinMy.Api.Mcp.Tools;

/// <summary>
/// Cadastro pelo Claude: <c>create_wallet</c>, <c>create_credit_card</c> e <c>create_tag</c>, para montar o Espaço do zero
/// ou migrar de outro app. Chamam os mesmos handlers do app; banco por nome ou código COMPE dá logo e cor.
/// </summary>
[McpServerToolType]
public sealed class SetupTools(
    CatalogResolver catalog,
    CreateWalletHandler createWallet,
    CreateCreditCardHandler createCard,
    CreateTagHandler createTag,
    FinMy.Application.Categories.CreateCategoryHandler createCategory,
    McpIdempotency idempotency,
    IClock clock)
{
    private static readonly (string Code, string Name, string Color)[] Banks =
    [
        ("077", "Inter", "#FF7A00"), ("380", "PicPay", "#11C76F"), ("748", "Sicredi", "#3FA110"), ("260", "Nubank", "#820AD1"),
        ("341", "Itaú", "#EC7000"), ("237", "Bradesco", "#CC092F"), ("001", "Banco do Brasil", "#F8D117"), ("104", "Caixa", "#005CA9"),
        ("033", "Santander", "#EC0000"), ("336", "C6 Bank", "#242424"), ("323", "Mercado Pago", "#00B1EA"), ("290", "PagBank", "#1BB99A"),
        ("756", "Sicoob", "#003641"), ("208", "BTG Pactual", "#0B2A4A"), ("212", "Original", "#00A857"), ("041", "Banrisul", "#0047BB"),
        ("102", "XP", "#111111"), ("403", "Cora", "#FE3E6D"), ("422", "Safra", "#1C2A4A"),

        // Emissores de benefício (VR/VA), fora da COMPE.
        ("ben:alelo", "Alelo", "#00A859"), ("ben:ifood", "iFood Benefícios", "#EA1D2C"), ("ben:pluxee", "Pluxee", "#221C46"),
        ("ben:ticket", "Ticket", "#E4032E"), ("ben:vr", "VR", "#00953B"), ("ben:caju", "Caju", "#FF5F3F"), ("ben:flash", "Flash", "#FE2C7E"),
    ];

    private static readonly string[] Palette = ["#2E7D6B", "#3A6EA5", "#8E5BB5", "#C2185B", "#E07A1F", "#5D7A2E", "#00897B", "#6D4C41"];

    private const string BankHelp =
        "Banco por nome ou código COMPE (Inter, PicPay, Sicredi, Nubank, Itaú, Bradesco, Banco do Brasil, Caixa, Santander, C6 Bank, "
        + "Mercado Pago, PagBank, Sicoob, BTG Pactual, Original, Banrisul, XP, Cora, Safra) ou emissor de benefício (Alelo, iFood Benefícios, "
        + "Pluxee, Ticket, VR, Caju, Flash). Dá logo e cor. Opcional.";

    [McpServerTool(Name = "create_wallet", Title = "Criar carteira", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Cria uma carteira (conta corrente, conta digital, poupança, dinheiro, vale-refeição). Use para montar o Espaço ou migrar de outro app. O saldo inicial vale a partir de `initialBalanceDate`: lançamentos depois dessa data somam a ele. Nome repetido devolve erro.")]
    public Task<CallToolResult> CreateWallet(
        [Description("Nome da carteira.")] string name,
        [Description("Saldo inicial em reais como texto, ex.: \"1.250,30\" ou \"-80,00\". Padrão: \"0\".")] string? initialBalance = null,
        [Description("Data do saldo inicial AAAA-MM-DD. Padrão: hoje.")] string? initialBalanceDate = null,
        [Description("`checking`, `digital`, `savings`, `cash`, `meal_voucher` ou `other`. Padrão: `meal_voucher` com emissor de benefício, `digital` com banco, senão `other`.")] string? type = null,
        [Description(BankHelp)] string? bank = null,
        [Description("Cor #RRGGBB. Padrão: a do banco, senão uma da paleta.")] string? color = null,
        [Description("UUID opcional; repetir o mesmo requestId com os mesmos dados não cria de novo.")] string? requestId = null,
        [Description("Fora do saldo total (ex.: VR/VA): a carteira mantém saldo e lançamentos, mas não soma no total do painel, do widget e do resumo do mês. Padrão: true para emissor de benefício, senão false.")] bool? excludeFromTotal = null,
        CancellationToken cancellationToken = default) =>
        idempotency.RunAsync(requestId, "create_wallet", new { name, initialBalance, initialBalanceDate, type, bank, color, excludeFromTotal }, async () =>
        {
            var found = ResolveBank(bank);
            var day = McpArgs.Date(initialBalanceDate, "initialBalanceDate") ?? clock.Today;
            var count = (await catalog.GetAsync(cancellationToken)).Wallets.Count;
            var wallet = await createWallet.HandleAsync(
                new WalletInput(
                    name,
                    McpArgs.NullIfBlank(type) ?? (found is null ? "other" : BankCode.IsBenefit(found.Value.Code) ? "meal_voucher" : "digital"),
                    McpArgs.NullIfBlank(color) ?? found?.Color ?? Palette[count % Palette.Length],
                    McpArgs.NullIfBlank(initialBalance) ?? "0",
                    day,
                    found?.Code,
                    excludeFromTotal ?? BankCode.IsBenefit(found?.Code)),
                cancellationToken);

            return new McpObject()
                .Set("today", clock.Today)
                .Set("wallet", new McpObject()
                    .Set("id", wallet.Id)
                    .Set("name", wallet.Name)
                    .Set("type", WalletTypeNames.ToText(wallet.Type))
                    .Set("bank", BankName(wallet.Bank))
                    .Set("color", wallet.Color)
                    .Set("isPrimary", wallet.IsPrimary)
                    .Set("excludeFromTotal", wallet.ExcludeFromTotal)
                    .Set("initialBalanceDate", wallet.InitialBalanceDate)
                    .Money("initialBalance", wallet.InitialBalanceCents)
                    .Money("currentBalance", wallet.CurrentBalanceCents));
        }, cancellationToken);

    [McpServerTool(Name = "create_credit_card", Title = "Criar cartão de crédito", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Cria um cartão de crédito com dia de fechamento e de vencimento e a carteira que paga a fatura. Depois, use create_card_purchase (com `installments.mode: in_progress` para parcelamentos já em andamento) para lançar as compras.")]
    public Task<CallToolResult> CreateCreditCard(
        [Description("Nome do cartão.")] string name,
        [Description("Dia do fechamento da fatura, 1 a 31.")] int closingDay,
        [Description("Dia do vencimento da fatura, 1 a 31.")] int dueDay,
        [Description("Nome da carteira que paga a fatura. Padrão: a principal.")] string? paymentWallet = null,
        [Description("Limite em reais como texto, ex.: \"5.000,00\". Opcional.")] string? limit = null,
        [Description(BankHelp)] string? bank = null,
        [Description("Cor #RRGGBB. Padrão: a do banco, senão uma da paleta.")] string? color = null,
        [Description("UUID opcional; repetir o mesmo requestId com os mesmos dados não cria de novo.")] string? requestId = null,
        CancellationToken cancellationToken = default) =>
        idempotency.RunAsync(requestId, "create_credit_card", new { name, closingDay, dueDay, paymentWallet, limit, bank, color }, async () =>
        {
            var found = ResolveBank(bank);
            var view = await catalog.GetAsync(cancellationToken);
            Guid walletId;
            if (McpArgs.NullIfBlank(paymentWallet) is { } walletName)
            {
                walletId = await catalog.ResolveWalletAsync(walletName, "paymentWallet", cancellationToken);
            }
            else
            {
                walletId = view.Wallets.FirstOrDefault(w => w.IsPrimary)?.Id
                    ?? throw new DomainException(new DomainError("wallet_required", "Crie uma carteira antes do cartão (create_wallet).", DomainErrorKind.Validation));
            }

            var card = await createCard.HandleAsync(
                new CreditCardInput(
                    name,
                    closingDay,
                    dueDay,
                    walletId,
                    McpArgs.NullIfBlank(color) ?? found?.Color ?? Palette[view.CreditCards.Count % Palette.Length],
                    McpArgs.NullIfBlank(limit),
                    found?.Code),
                cancellationToken);

            var names = await catalog.LoadNamesAsync(cancellationToken);
            var result = new McpObject()
                    .Set("id", card.Id)
                    .Set("name", card.Name)
                    .Set("closingDay", card.ClosingDay)
                    .Set("dueDay", card.DueDay)
                    .Set("paymentWallet", names.Wallet(card.PaymentWalletId))
                    .Set("bank", BankName(card.Bank))
                    .Set("color", card.Color);
            if (card.LimitCents is { } limitCents)
            {
                result.Money("limit", limitCents);
            }

            return new McpObject().Set("today", clock.Today).Set("creditCard", result);
        }, cancellationToken);

    [McpServerTool(Name = "create_tag", Title = "Criar tag", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Cria uma tag. Com `isSettlement: true` é uma tag de acerto (uma pessoa com quem há contas a acertar): lançamentos com ela entram em get_settlements. Para registrar um saldo de acerto já existente, crie a tag e lance com create_entry: `expense` com a tag = a pessoa te deve; `income` com a tag = você deve a ela (ou ela já pagou). Nome repetido devolve erro.")]
    public Task<CallToolResult> CreateTag(
        [Description("Nome da tag.")] string name,
        [Description("true = tag de acerto (uma pessoa). Padrão: false (tag comum, ex.: categoria).")] bool? isSettlement = null,
        [Description("Cor #RRGGBB. Padrão: a próxima da paleta.")] string? color = null,
        CancellationToken cancellationToken = default) => McpResult.RunAsync(async () =>
    {
        var tag = await createTag.HandleAsync(new TagInput(name, McpArgs.NullIfBlank(color), isSettlement ?? false), cancellationToken);
        return new McpObject()
            .Set("tag", new McpObject()
                .Set("id", tag.Id)
                .Set("name", tag.Name)
                .Set("isSettlement", tag.IsSettlement)
                .Set("color", tag.Color));
    });

    [McpServerTool(Name = "create_category", Title = "Criar categoria", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("Cria uma categoria de entrada ou de saída, com ícone e cor. Cada lançamento e compra tem uma categoria (padrão: \"Entrada\" ou \"Saída\"); use o nome dela em `category` de create_entry e create_card_purchase. Para editar, arquivar ou excluir, use api_request em /api/v1/categories.")]
    public Task<CallToolResult> CreateCategory(
        [Description("Nome da categoria, ex.: \"Mercado\".")] string name,
        [Description("`income` (entrada) ou `expense` (saída).")] string kind,
        [Description("Ícone Lucide em kebab-case, ex.: shopping-cart, utensils, car, house, heart-pulse, graduation-cap, plane, gift, wallet, briefcase, dumbbell, paw-print, shirt, gamepad-2, fuel, bus, receipt, piggy-bank, baby, smartphone. Padrão: tag.")] string? icon = null,
        [Description("Cor #RRGGBB. Padrão: uma da paleta.")] string? color = null,
        CancellationToken cancellationToken = default) => McpResult.RunAsync(async () =>
    {
        var count = (await catalog.GetAsync(cancellationToken)).Tags.Count;
        var category = await createCategory.HandleAsync(
            new FinMy.Application.Categories.CategoryInput(name, kind, McpArgs.NullIfBlank(icon) ?? "tag", McpArgs.NullIfBlank(color) ?? Palette[count % Palette.Length]),
            cancellationToken);
        return new McpObject().Set("category", new McpObject()
            .Set("id", category.Id)
            .Set("name", category.Name)
            .Set("kind", FinMy.Application.Categories.CategoryErrors.ToText(category.Kind))
            .Set("icon", category.Icon)
            .Set("color", category.Color));
    });

    private static (string Code, string Name, string Color)? ResolveBank(string? bank)
    {
        if (McpArgs.NullIfBlank(bank) is not { } text)
        {
            return null;
        }

        var key = Normalize(text);
        foreach (var b in Banks)
        {
            if (b.Code == text.Trim() || Normalize(b.Name) == key)
            {
                return b;
            }
        }

        throw new DomainException(new DomainError(
            "bank.invalid", $"Banco \"{text}\" não reconhecido. Use um destes: {string.Join(", ", Banks.Select(b => b.Name))}.", DomainErrorKind.Validation));
    }

    private static string? BankName(string? code) => code is null ? null : Banks.FirstOrDefault(b => b.Code == code).Name ?? code;

    private static string Normalize(string text)
    {
        var decomposed = text.Trim().ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark && c != ' ')
            {
                sb.Append(c);
            }
        }

        return sb.ToString();
    }
}
