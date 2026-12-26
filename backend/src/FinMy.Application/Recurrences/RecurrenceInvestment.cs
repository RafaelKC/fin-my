using FinMy.Application.Abstractions;
using FinMy.Application.Investments;
using FinMy.Domain.Common;

namespace FinMy.Application.Recurrences;

/// <summary>O investimento de uma recorrência de aporte (issue #287) precisa existir no Espaço e estar ativo.</summary>
internal static class RecurrenceInvestment
{
    public static async Task RequireActiveAsync(IInvestmentStore? investments, Guid investmentId, CancellationToken cancellationToken)
    {
        var item = investments is null ? null : await investments.FindAsync(investmentId, cancellationToken);
        if (item is null)
        {
            throw new DomainException(InvestmentErrors.NotFound);
        }

        if (item.IsArchived)
        {
            throw new DomainException(InvestmentErrors.Archived);
        }
    }
}
