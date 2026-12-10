using FinMy.Domain.Categories;
using FinMy.Domain.Monetary;

namespace FinMy.Application.Abstractions;

/// <summary>
/// Soma de um mês por categoria e origem. Carteira: Entradas e Saídas pelo Mês de referência (<paramref name="WalletId"/>);
/// cartão: compras pela fatura (mês de vencimento, <paramref name="CreditCardId"/>), estorno abatendo. Categoria nula = a padrão
/// do tipo. <paramref name="SettledCents"/>: a parte efetivada (compra no cartão conta sempre como efetivada).
/// </summary>
public sealed record CategoryAmountRow(
    YearMonth Month, CategoryKind Kind, Guid? CategoryId, Guid? WalletId, Guid? CreditCardId, long Cents, long SettledCents);

/// <summary>Um gasto do mês para o "Fechamento do mês": Saída (carteira) ou compra no cartão (pela fatura).</summary>
public sealed record TopExpenseRow(
    string Description, long AmountCents, DateOnly Date, Guid? CategoryId, Guid? WalletId, Guid? CreditCardId);

/// <summary>Consultas das análises por categoria (painel e visão avançada do mês).</summary>
public interface IAnalysisReader
{
    /// <summary>
    /// Linhas dos meses <paramref name="firstMonth"/>..<paramref name="lastMonth"/>. Não entram transferências, pagamentos de fatura (o gasto já
    /// está nas compras) nem os pares de "saldo levado" entre faturas.
    /// </summary>
    Task<IReadOnlyList<CategoryAmountRow>> ReadCategoryAmountsAsync(YearMonth firstMonth, YearMonth lastMonth, CancellationToken cancellationToken);

    /// <summary>
    /// Os <paramref name="limit"/> maiores gastos do mês: Saídas pelo Mês de referência e compras de débito pela fatura (parcela =
    /// o valor da parcela), do maior para o menor.
    /// </summary>
    Task<IReadOnlyList<TopExpenseRow>> ReadTopExpensesAsync(YearMonth month, int limit, CancellationToken cancellationToken);
}
