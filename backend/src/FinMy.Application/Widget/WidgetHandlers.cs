using FinMy.Application.Abstractions;
using FinMy.Application.Cards;
using FinMy.Domain.Cards;
using FinMy.Domain.Common;

namespace FinMy.Application.Widget;

/// <summary>Erros do widget Android (009 contracts/api.md).</summary>
public static class WidgetErrors
{
    /// <summary>Cartão de outro Espaço, arquivado ou excluído: o widget não distingue (mostra "Cartão indisponível").</summary>
    public static readonly DomainError CreditCardNotFound = new("credit_card.not_found", "Cartão não encontrado.", DomainErrorKind.NotFound);
}

/// <summary>Cartão da lista de escolha do widget.</summary>
public sealed record WidgetCardView(Guid Id, string Name, string Color, int ClosingDay, int DueDay);

public sealed record WidgetCardsView(DateOnly Today, IReadOnlyList<WidgetCardView> Cards);

/// <summary>Qual fatura o widget do cartão mostra (escolha feita na configuração de cada widget).</summary>
public enum WidgetInvoiceChoice
{
    /// <summary>A fatura atual (aberta): a em que cairia uma compra feita hoje. Padrão.</summary>
    Current,

    /// <summary>A última fatura fechada e ainda não paga; sem nenhuma, a atual.</summary>
    LastUnpaid,
}

/// <summary>Fatura de um cartão com os números que o widget mostra (009 research R4).</summary>
/// <remarks>
/// <c>Shown</c> = a fatura mostrada (<c>Current</c> ou <c>LastUnpaid</c>); <c>LastUnpaidMissing</c> = pediu a última não paga, não
/// há fatura fechada em aberto e veio a atual.
/// </remarks>
public sealed record WidgetInvoiceView(
    DateOnly Today,
    Guid CardId,
    string CardName,
    string CardColor,
    string DueMonth,
    DateOnly ClosingDate,
    DateOnly DueDate,
    string Status,
    long TotalCents,
    long PlannedCents,
    long? EstimateCents,
    long PaidCents,
    long RemainingCents,
    IReadOnlyList<WidgetHistoryPoint> History,
    WidgetInvoiceChoice Shown = WidgetInvoiceChoice.Current,
    bool LastUnpaidMissing = false);

/// <summary>Total de uma fatura do cartão (gráfico do widget: as últimas faturas até a atual).</summary>
public sealed record WidgetHistoryPoint(string DueMonth, long TotalCents);

/// <summary>Cartões ativos do Espaço, por nome (somente leitura).</summary>
public sealed class ListWidgetCardsHandler(ICreditCardStore cards, IClock clock)
{
    public async Task<WidgetCardsView> HandleAsync(CancellationToken cancellationToken)
    {
        var overviews = await cards.ListOverviewsAsync(CreditCardArchivedFilter.ActiveOnly, clock.Today, cancellationToken);
        var items = overviews
            .Select(o => o.Card)
            .OrderBy(c => c.Name, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(c => c.Id)
            .Select(c => new WidgetCardView(c.Id, c.Name, c.Color, c.ClosingDay, c.DueDay))
            .ToList();
        return new WidgetCardsView(clock.Today, items);
    }
}

/// <summary>
/// "Fatura atual" = a em que cairia uma compra feita hoje (mesma regra da tela do cartão). Os valores vêm do mesmo handler da
/// tela da fatura (<see cref="GetInvoiceHandler"/>) e o Planejado da mesma regra da 007 (<see cref="InvoiceForecast"/>), logo
/// idênticos aos do app (SC-002). Com <see cref="WidgetInvoiceChoice.LastUnpaid"/>, mostra a fatura mais recente entre as do
/// gráfico (as 5 anteriores à atual) que já fechou e tem valor a pagar (situação Fechada ou Atrasada); sem nenhuma, a atual.
/// </summary>
public sealed class GetWidgetCurrentInvoiceHandler(GetCreditCardHandler getCard, GetInvoiceHandler getInvoice, ListInvoicesHandler listInvoices, IClock clock)
{
    /// <summary>Faturas no gráfico do widget: as 5 anteriores e a atual.</summary>
    public const int HistoryMonths = 6;

    public async Task<WidgetInvoiceView> HandleAsync(Guid creditCardId, WidgetInvoiceChoice choice, CancellationToken cancellationToken)
    {
        var overview = await FindActiveAsync(creditCardId, cancellationToken);
        var today = clock.Today;
        var current = overview.CurrentInvoice.DueMonth;
        var history = await listInvoices.HandleAsync(
            creditCardId, current.AddMonths(-(HistoryMonths - 1)).ToString(), current.ToString(), cancellationToken);

        var shownMonth = current;
        var shown = WidgetInvoiceChoice.Current;
        var lastUnpaidMissing = false;
        if (choice == WidgetInvoiceChoice.LastUnpaid)
        {
            var unpaid = history
                .Where(h => h.DueMonth < current && (h.Status is InvoiceStatus.Closed or InvoiceStatus.Overdue) && h.RemainingCents > 0)
                .OrderByDescending(h => h.DueMonth)
                .FirstOrDefault();
            if (unpaid is null)
            {
                lastUnpaidMissing = true;
            }
            else
            {
                shownMonth = unpaid.DueMonth;
                shown = WidgetInvoiceChoice.LastUnpaid;
            }
        }

        var detail = await getInvoice.HandleAsync(creditCardId, shownMonth.ToString(), null, cancellationToken);
        var invoice = detail.Summary;

        return new WidgetInvoiceView(
            today,
            overview.Card.Id,
            overview.Card.Name,
            overview.Card.Color,
            invoice.DueMonth.ToString(),
            invoice.ClosingDate,
            invoice.DueDate,
            invoice.Status.ToCode(),
            invoice.TotalCents,
            InvoiceForecast.Planned(invoice.TotalCents, invoice.PaidCents, invoice.EstimateCents, today, invoice.ClosingDate),
            invoice.EstimateActive ? invoice.EstimateCents : null,
            invoice.PaidCents,
            invoice.RemainingCents,
            history.Select(h => new WidgetHistoryPoint(h.DueMonth.ToString(), h.TotalCents)).ToList(),
            shown,
            lastUnpaidMissing);
    }

    private async Task<CreditCardOverviewView> FindActiveAsync(Guid creditCardId, CancellationToken cancellationToken)
    {
        try
        {
            var overview = await getCard.HandleAsync(creditCardId, cancellationToken);
            return overview.Card.Archived ? throw new DomainException(WidgetErrors.CreditCardNotFound) : overview;
        }
        catch (DomainException exception) when (exception.Error == CreditCardErrors.NotFound)
        {
            throw new DomainException(WidgetErrors.CreditCardNotFound);
        }
    }
}
