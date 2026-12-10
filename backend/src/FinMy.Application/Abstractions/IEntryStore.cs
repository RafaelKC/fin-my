using FinMy.Domain.Common;
using FinMy.Domain.Entries;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Abstractions;

/// <summary>Entrada ou Saída como o cliente a vê: <see cref="Version"/> é o token de concorrência (<c>xmin</c>, research R11).</summary>
/// <param name="SplitCount">Partes que o grupo de divisão tem hoje (004 FR-014); 0 se não foi dividida.</param>
public sealed record EntryView(
    Guid Id,
    EntryKind Kind,
    string Description,
    long AmountCents,
    DateOnly Date,
    YearMonth ReferenceMonth,
    EntryStatus Status,
    Guid WalletId,
    string? Notes,
    DateTimeOffset CreatedAt,
    Channel CreatedVia,
    long Version,
    IReadOnlyList<Guid> TagIds,
    Guid? SettlementTagId,
    Guid? SplitGroupId,
    int SplitCount,
    Guid? RecurrenceId = null,
    YearMonth? RecurrenceMonth = null,
    bool RecurrenceModified = false,
    Guid? CategoryId = null);

/// <summary>Entrada Prevista que pode ser a de um Pix recebido (ver <c>PlannedIncomeMatcher</c>).</summary>
public sealed record PlannedIncomeCandidate(Guid Id, string Description, long AmountCents, DateOnly Date, Guid WalletId, Guid? SettlementTagId);

/// <summary>Carteira do Espaço do contexto, só com o que os lançamentos precisam saber.</summary>
public sealed record WalletRef(Guid Id, bool IsArchived);

/// <summary>
/// Sugestão de descrição (FR-011, research R8). <paramref name="CreditCardId"/> só vem na busca de compras no cartão
/// (003 research R9): o cartão da compra mais recente com a descrição, ou <c>null</c> se ele foi arquivado.
/// </summary>
/// <param name="TagIds">Tags do lançamento mais recente com a mesma descrição e o mesmo tipo (004 research R1); arquivadas ficam de fora.</param>
public sealed record EntrySuggestion(string Description, int Uses, Guid? WalletId, Guid? CreditCardId = null, IReadOnlyList<Guid>? TagIds = null);

/// <summary>Persistência de Entradas e Saídas do Espaço do contexto (o filtro de Espaço é automático).</summary>
public interface IEntryStore
{
    /// <summary>Carteira do Espaço (inclusive arquivada); <c>null</c> se não existir ou for de outro Espaço.</summary>
    Task<WalletRef?> GetWalletAsync(Guid walletId, CancellationToken cancellationToken);

    Task<EntryView?> GetAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Grava o lançamento (com a Tag de acerto já definida nele) e as ligações com as <paramref name="commonTagIds"/>.</summary>
    Task<EntryView> AddAsync(Entry entry, IReadOnlyCollection<Guid> commonTagIds, CancellationToken cancellationToken);

    /// <summary>Grava todos os lançamentos (cada um com Tag de acerto e grupo de divisão já definidos) numa única gravação: tudo ou nada.</summary>
    Task<IReadOnlyList<EntryView>> AddManyAsync(
        IReadOnlyList<(Entry Entry, IReadOnlyCollection<Guid> CommonTagIds)> items, CancellationToken cancellationToken);

    /// <summary>
    /// Aplica <paramref name="change"/> ao lançamento e grava. <paramref name="expectedVersion"/> divergente da atual
    /// lança <see cref="Domain.Common.DomainException"/> de conflito de concorrência; <c>null</c> = última escrita vence.
    /// Devolve <c>null</c> se o lançamento não existir. Com <paramref name="commonTagIds"/> não nulo, as ligações do
    /// lançamento passam a ser exatamente essas; <c>null</c> deixa as tags como estão.
    /// </summary>
    Task<EntryView?> UpdateAsync(
        Guid id, long? expectedVersion, Action<Entry> change, IReadOnlyCollection<Guid>? commonTagIds, CancellationToken cancellationToken);

    /// <summary>Exclusão lógica no lote corrente do contexto; <c>false</c> se o lançamento não existe.</summary>
    Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>
    /// Até <paramref name="limit"/> descrições usadas desde <paramref name="notBefore"/> que contenham
    /// <paramref name="normalizedText"/> (já normalizado), por usos e uso mais recente. A carteira vem do lançamento mais
    /// recente com a mesma descrição e o mesmo <paramref name="kind"/>, se ainda ativa. As compras no cartão (descrição
    /// base; um parcelamento conta uma vez) também entram nos usos; com <paramref name="kind"/> <c>null</c> a busca é de
    /// compras no cartão e a resposta traz o cartão em vez da carteira (003 research R9).
    /// </summary>
    Task<IReadOnlyList<EntrySuggestion>> SuggestAsync(
        string normalizedText, EntryKind? kind, DateOnly notBefore, int limit, CancellationToken cancellationToken);

    /// <summary>
    /// Entradas Previstas com data entre <paramref name="fromDate"/> e <paramref name="toDate"/> e valor entre
    /// <paramref name="minCents"/> e <paramref name="maxCents"/>: candidatas a "baixa" por um Pix recebido.
    /// </summary>
    Task<IReadOnlyList<PlannedIncomeCandidate>> ListPlannedIncomesAsync(
        DateOnly fromDate, DateOnly toDate, long minCents, long maxCents, CancellationToken cancellationToken);

    /// <summary>Entradas/Saídas Previstas com Mês de referência anterior a <paramref name="currentMonth"/>, na ordem RT-12 (data, depois criação).</summary>
    Task<IReadOnlyList<EntryView>> ListPendingAsync(YearMonth currentMonth, CancellationToken cancellationToken);

    /// <summary>
    /// Aplica <paramref name="change"/> a todos os lançamentos de <paramref name="ids"/> numa única gravação (tudo ou nada).
    /// Devolve <c>false</c>, sem alterar nada, se algum id não existir no Espaço.
    /// </summary>
    Task<bool> UpdateManyAsync(IReadOnlyCollection<Guid> ids, Action<Entry> change, CancellationToken cancellationToken);

    /// <summary>Exclui (lógico) todos os lançamentos de <paramref name="ids"/> numa única gravação; <c>false</c>, sem excluir nada, se algum id não existir.</summary>
    Task<bool> DeleteManyAsync(IReadOnlyCollection<Guid> ids, CancellationToken cancellationToken);
}
