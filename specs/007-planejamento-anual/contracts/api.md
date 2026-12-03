# Contrato — 007 (REST, convenções da 002–006)

## Tipos

```text
PlanningCell   { month: "AAAA-MM", plannedCents, itemCount, allSettled, editable, entryId?: uuid }
PlanningRow    { kind: income|expense, key, description, latestWalletId?, latestDay?, latestTagIds[], cells: PlanningCell[12] }
InvoiceCell    { month, plannedCents, totalCents, estimateCents?, editable: true, plannedItemsCents }
InvoiceRow     { creditCardId, creditCardName, archived, cells: InvoiceCell[12] }
CardCell       { month (de vencimento), plannedCents, itemCount, active, editable: true }
CardRow        { kind: card, key: "card:{creditCardId}:{descrição normalizada}", creditCardId, creditCardName, archived, description, cells: CardCell[12] }
PlanningTotals { months: [{ month, incomeCents, expenseCents, resultCents, finalBalanceCents }] (Previsto) }
```

## Endpoints

| Método e rota | Corpo | Resposta | Erros |
|---|---|---|---|
| `GET /years/{yyyy}/planning` | — | `{ year, today, incomeRows, expenseRows, invoiceRows, cardRows, totals }` | 422 ano fora de 2000–2100 |
| `PUT /years/{yyyy}/planning/cells` | research R3; `kind: card` pede `creditCardId` e `description` | `{ row: PlanningRow \| InvoiceRow \| CardRow, totals, deletionBatchId?, invoiceRow? }` | 409 `planning.cell_not_editable` (extensão `items`), 422 validação/valor, 422 `credit_card.archived`, 404 cartão |
| `POST /years/{yyyy}/planning/fill` | research R3 | `{ created, skipped, row, totals, invoiceRow? }` | 422, 404 cartão |
| `GET /years/{yyyy}/planning/copy-candidates` | — | `{ rows: [{ key, kind, description, settlementTagName?, cells }], estimates: [{ creditCardId, creditCardName, months: [{month, estimateCents}] }] }` | |
| `POST /years/{yyyy}/planning/copy` | `{ rowKeys[], copyEstimates }` | `{ created, skipped }` | 422 |
| `PUT /credit-cards/{id}/invoices/{month}/estimate` | `{ amount: string \| null }` | `Invoice` (003) com `estimateCents`, `estimateActive` | 422 |

Itens de crédito (`kind: card`, tipo "Crédito" do "Novo item"): gasto previsto num cartão, gravado em
`planned_card_items` na fatura que **vence** no mês da coluna. Conta só no Previsto dessa fatura, somado ao total
até o fechamento (`max(total + itens, pago, estimativa, 0)`); nunca como Saída de carteira. `invoiceRow` na resposta
traz a fatura do cartão, cujo Previsto mudou junto. Vazio apaga os itens da célula (com `deletionBatchId`).

Alterações: `Invoice` e a linha de fatura de `GET /months/{m}` ganham `estimateCents` e
`estimateActive`; `plannedCents` passa a usar `InvoiceForecast`.

## Telas

| Rota | Tela |
|---|---|
| `/planejamento/:ano` (`/planejamento` → ano de hoje) | research R5 |
| `/cartoes/:id/faturas/:mes` (alteração) | campo "Estimativa" (definir/remover) e texto "Estimado R$ X" |
| `/mes/:mes` (alteração) | linha da fatura "Previsto R$ 800,00 — lançado R$ 205,53" quando a estimativa vale |

"Planejamento" entra no menu lateral e em "Mais".
