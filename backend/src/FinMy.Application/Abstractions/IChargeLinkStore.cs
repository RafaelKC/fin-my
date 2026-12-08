namespace FinMy.Application.Abstractions;

/// <summary>Gasto que uma cobrança cobre: <c>expense</c> (Saída) ou <c>card_purchase</c> (compra no cartão).</summary>
public sealed record ChargedItemRef(string Type, Guid Id);

/// <summary>Resultado de ligar gastos a uma cobrança.</summary>
public enum ChargeLinkOutcome
{
    Linked,

    /// <summary>Algum gasto não existe, é de outro Espaço ou não tem a Tag de acerto da cobrança.</summary>
    NotFound,

    /// <summary>Algum gasto já está numa cobrança que ainda existe.</summary>
    AlreadyCharged,
}

/// <summary>Vínculo entre a cobrança (Entrada com Tag de acerto) e os gastos que ela cobra, no Espaço do contexto.</summary>
public interface IChargeLinkStore
{
    /// <summary>
    /// Marca os gastos como cobrados por <paramref name="chargeEntryId"/> sem gravar: a gravação da cobrança grava tudo
    /// junto. Gastos de cobranças excluídas contam como livres.
    /// </summary>
    Task<ChargeLinkOutcome> LinkAsync(Guid chargeEntryId, Guid tagId, IReadOnlyList<ChargedItemRef> items, CancellationToken cancellationToken);
}
