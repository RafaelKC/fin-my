using FinMy.Domain.Cards;

namespace FinMy.Application.Abstractions;

/// <summary>Itens de crédito do planejamento (<c>planned_card_items</c>), rastreados para edição.</summary>
public interface IPlannedCardItemStore
{
    /// <summary>Itens da linha (cartão + descrição normalizada) na fatura, do mais antigo ao mais novo.</summary>
    Task<IReadOnlyList<PlannedCardItem>> ListAsync(Guid creditCardId, string descriptionNormalized, Guid invoiceId, CancellationToken cancellationToken);

    void Add(PlannedCardItem item);

    /// <summary>Exclusão lógica: entra no lote de exclusão em andamento (desfazer).</summary>
    void Remove(PlannedCardItem item);

    Task SaveAsync(CancellationToken cancellationToken);
}
