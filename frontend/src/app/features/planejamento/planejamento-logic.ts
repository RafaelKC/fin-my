import type { DayRule } from '../../shared/dia-regra/dia-regra-logic';
import { centavosParaCampo } from '../carteiras/carteira-form.page';
import { normalizeText } from '../../core/money';
import {
  CardCell,
  CardRow,
  InvoiceCell,
  InvoiceRow,
  PlanningCell,
  PlanningGrid,
  PlanningKind,
  PlanningRow,
  PlanningTotals,
} from './planning.models';
import { nomeDoMesNumero } from '@/core/i18n';

/** Célula de qualquer linha do planejamento. */
export type CelulaTabela = PlanningCell | InvoiceCell | CardCell;

/**
 * Item do planejamento (linha de Entrada/Saída, de fatura ou de crédito) com um id estável (`key`
 * ou `invoice:id`; no crédito, `card:cartão:descrição`).
 */
export interface LinhaTabela {
  id: string;
  tipo: 'income' | 'expense' | 'invoice' | 'card';
  rotulo: string;
  arquivada: boolean;
  /** Criada por "Novo item" e ainda sem lançamentos: só existe na tela. */
  nova: boolean;
  cells: CelulaTabela[];
  entrada?: PlanningRow;
  fatura?: InvoiceRow;
  /** Item de crédito: gasto previsto no cartão, que conta na fatura dele. */
  cartao?: CardRow;
}

/** Chave da linha como o servidor monta: `tipo:descrição normalizada` (FR-002). */
export function chaveDaLinha(kind: PlanningKind, description: string): string {
  return `${kind}:${normalizeText(description)}`;
}

/** Os 12 meses `AAAA-MM` do ano. */
export function mesesDoAno(ano: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
}

/** Linha criada por "Nova linha": 12 células vazias e editáveis, que só existe na tela. */
export function linhaVazia(
  ano: number,
  kind: PlanningKind,
  description: string,
  walletId: string | null,
  day: number,
  dayRule: DayRule = 'fixed',
): PlanningRow {
  return {
    kind,
    key: chaveDaLinha(kind, description),
    description: description.trim(),
    latestWalletId: walletId,
    latestDay: day,
    latestDayRule: dayRule,
    latestTagIds: [],
    cells: mesesDoAno(ano).map((month) => ({
      month,
      plannedCents: 0,
      itemCount: 0,
      allSettled: false,
      editable: true,
    })),
  };
}

/** Chave da linha de crédito como o servidor monta: `card:cartão:descrição normalizada`. */
export function chaveDoCredito(creditCardId: string, description: string): string {
  return `card:${creditCardId}:${normalizeText(description)}`;
}

/** Linha de crédito criada por "Novo item": 12 células vazias, que só existe na tela. */
export function linhaVaziaDeCredito(
  ano: number,
  cartao: { id: string; name: string },
  description: string,
): CardRow {
  return {
    kind: 'card',
    key: chaveDoCredito(cartao.id, description),
    creditCardId: cartao.id,
    creditCardName: cartao.name,
    archived: false,
    description: description.trim(),
    cells: mesesDoAno(ano).map((month) => ({
      month,
      plannedCents: 0,
      itemCount: 0,
      active: true,
      editable: true,
    })),
  };
}

/** Troca (ou insere) a linha de crédito devolvida; sem itens, ela some (como `aplicarLinha`). */
export function aplicarCredito(linhas: readonly CardRow[], nova: CardRow): CardRow[] {
  const resto = linhas.filter((l) => l.key !== nova.key);
  return nova.cells.some((c) => c.itemCount > 0) ? [...resto, nova] : resto;
}

export function ehLinhaDeCredito(linha: PlanningRow | InvoiceRow | CardRow): linha is CardRow {
  return 'kind' in linha && linha.kind === 'card';
}

/**
 * Bloco "Cartões": cada fatura seguida dos itens de crédito do cartão (os do servidor e os novos,
 * em ordem alfabética). Itens de um cartão sem fatura na lista vão para o fim.
 */
export function blocoDeCartoes(
  faturas: readonly LinhaTabela[],
  creditos: readonly LinhaTabela[],
): LinhaTabela[] {
  const porCartao = new Map<string, LinhaTabela[]>();
  for (const c of [...creditos].sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))) {
    const id = c.cartao!.creditCardId;
    porCartao.set(id, [...(porCartao.get(id) ?? []), c]);
  }
  const resultado: LinhaTabela[] = [];
  for (const f of faturas) {
    resultado.push(f);
    const id = f.fatura!.creditCardId;
    resultado.push(...(porCartao.get(id) ?? []));
    porCartao.delete(id);
  }
  for (const resto of porCartao.values()) resultado.push(...resto);
  return resultado;
}

export function temItens(linha: PlanningRow): boolean {
  return linha.cells.some((c) => c.itemCount > 0);
}

/**
 * Troca (ou insere) a linha devolvida pelo servidor. Uma linha sem nenhum lançamento some do que o
 * servidor mostra (as de "Nova linha" continuam na tela por `mesclar`).
 */
export function aplicarLinha(linhas: readonly PlanningRow[], nova: PlanningRow): PlanningRow[] {
  const resto = linhas.filter((l) => l.key !== nova.key);
  return temItens(nova) ? [...resto, nova] : resto;
}

/** Linhas do servidor mais as de "Nova linha" ainda vazias, em ordem alfabética (FR-002). */
export function mesclar(
  servidor: readonly PlanningRow[],
  novas: readonly PlanningRow[],
): PlanningRow[] {
  const chaves = new Set(servidor.map((l) => l.key));
  return [...servidor, ...novas.filter((n) => !chaves.has(n.key))].sort((a, b) =>
    a.key.localeCompare(b.key, 'pt-BR'),
  );
}

export function aplicarFatura(linhas: readonly InvoiceRow[], nova: InvoiceRow): InvoiceRow[] {
  return linhas.map((l) => (l.creditCardId === nova.creditCardId ? nova : l));
}

export function ehLinhaDeFatura(linha: PlanningRow | InvoiceRow | CardRow): linha is InvoiceRow {
  return 'creditCardId' in linha && !ehLinhaDeCredito(linha);
}

/** Valor mais frequente entre as células com valor; empate: o maior (research R3). `0` sem valores. */
export function valorMaisFrequente(cells: readonly PlanningCell[]): number {
  const contagem = new Map<number, number>();
  for (const c of cells) {
    if (c.itemCount > 0 && c.plannedCents > 0) {
      contagem.set(c.plannedCents, (contagem.get(c.plannedCents) ?? 0) + 1);
    }
  }
  let melhor = 0;
  let vezes = 0;
  for (const [valor, n] of contagem) {
    if (n > vezes || (n === vezes && valor > melhor)) {
      melhor = valor;
      vezes = n;
    }
  }
  return melhor;
}

/** Primeiro mês da linha com valor, para sugerir o início da recorrência. */
export function primeiroMesComValor(cells: readonly PlanningCell[]): string | null {
  return cells.find((c) => c.itemCount > 0 && c.plannedCents > 0)?.month ?? null;
}

/** Posição de uma célula na grade: a linha (id) e o mês. */
export interface CelulaRef {
  linha: string;
  mes: string;
}

/**
 * Próxima célula para Enter (`baixo`: mesma coluna, linha seguinte) e Tab (`direita`: mês seguinte,
 * passando para a próxima linha no fim). `null` ao sair do último/primeiro lugar.
 */
export function vizinha(
  linhas: readonly string[],
  meses: readonly string[],
  atual: CelulaRef,
  direcao: 'baixo' | 'cima' | 'direita' | 'esquerda',
): CelulaRef | null {
  const r = linhas.indexOf(atual.linha);
  const m = meses.indexOf(atual.mes);
  if (r < 0 || m < 0) return null;
  switch (direcao) {
    case 'baixo':
      return r + 1 < linhas.length ? { linha: linhas[r + 1], mes: atual.mes } : null;
    case 'cima':
      return r > 0 ? { linha: linhas[r - 1], mes: atual.mes } : null;
    case 'direita':
      if (m + 1 < meses.length) return { linha: atual.linha, mes: meses[m + 1] };
      return r + 1 < linhas.length ? { linha: linhas[r + 1], mes: meses[0] } : null;
    case 'esquerda':
      if (m > 0) return { linha: atual.linha, mes: meses[m - 1] };
      return r > 0 ? { linha: linhas[r - 1], mes: meses[meses.length - 1] } : null;
  }
}

// ---- Apresentação (011) ----

/** Valor exibido da célula; `null` quando não há nada planejado (sem lançamento / sem estimativa). */
export function valorDaCelula(c: CelulaTabela): number | null {
  if ('itemCount' in c) return c.itemCount > 0 ? c.plannedCents : null;
  return c.plannedCents > 0 || c.estimateCents ? c.plannedCents : null;
}

/** Texto inicial do campo de edição: o valor (a estimativa, na fatura) ou vazio. */
export function textoInicial(c: CelulaTabela): string {
  if ('itemCount' in c) return c.itemCount > 0 ? centavosParaCampo(c.plannedCents) : '';
  return c.estimateCents ? centavosParaCampo(c.estimateCents) : '';
}

/** A célula tem algo que a pessoa planejou (lançamento ou estimativa)? */
export function celulaPlanejada(c: CelulaTabela): boolean {
  return 'itemCount' in c ? c.itemCount > 0 : !!c.estimateCents;
}

/** Nome do mês sem o ano: `2027-03` → `Março`. */
export function nomeDoMes(mes: string): string {
  return nomeDoMesNumero(Number(mes.slice(5, 7)));
}

export type FaseDoMes = 'passado' | 'atual' | 'futuro';

/** Resumo de um mês para o cartão da visão do ano (RD-003). */
export interface ResumoMes {
  mes: string;
  nome: string;
  fase: FaseDoMes;
  entradasPrevistas: number;
  saidasPrevistas: number;
  resultadoPrevisto: number;
  saldoFinalPrevisto: number;
  /** `null` em meses futuros ou sem o Painel. */
  entradasRealizadas: number | null;
  saidasRealizadas: number | null;
}

/** Realizado de um mês como o Painel devolve (`GET /years/{ano}/panel`, `months[].actual`). */
export interface RealizadoDoMes {
  month: string;
  actual: { incomeCents: number; expenseCents: number };
}

/**
 * Os 12 cartões do ano: planejado dos `totals` da grade (atualizados a cada edição, FR-008) e
 * realizado do Painel só para meses já iniciados.
 */
export function resumoDosMeses(
  totais: PlanningTotals,
  realizado: readonly RealizadoDoMes[] | null,
  hoje: string,
): ResumoMes[] {
  const mesDeHoje = hoje.slice(0, 7);
  const porMes = new Map((realizado ?? []).map((r) => [r.month, r.actual]));
  return totais.months.map((t) => {
    const fase: FaseDoMes =
      t.month < mesDeHoje ? 'passado' : t.month === mesDeHoje ? 'atual' : 'futuro';
    const real = fase === 'futuro' ? undefined : porMes.get(t.month);
    return {
      mes: t.month,
      nome: nomeDoMes(t.month),
      fase,
      entradasPrevistas: t.incomeCents,
      saidasPrevistas: t.expenseCents,
      resultadoPrevisto: t.resultCents,
      saldoFinalPrevisto: t.finalBalanceCents,
      entradasRealizadas: real ? real.incomeCents : null,
      saidasRealizadas: real ? real.expenseCents : null,
    };
  });
}

/**
 * Itens de um mês: os que têm valor planejado e os demais (atrás de "Mostrar…", RD-004). Um item
 * recém-criado e ainda vazio fica entre os visíveis, para a pessoa poder dar o valor.
 */
export function itensDoMes(
  linhas: readonly LinhaTabela[],
  mes: string,
): { comValor: LinhaTabela[]; semValor: LinhaTabela[] } {
  const comValor: LinhaTabela[] = [];
  const semValor: LinhaTabela[] = [];
  for (const l of linhas) {
    const c = l.cells.find((x) => x.month === mes);
    // A fatura com itens de crédito no mês também aparece: o previsto dela já os soma.
    const comCredito = !!c && 'plannedItemsCents' in c && !!c.plannedItemsCents;
    if (l.nova || (c && celulaPlanejada(c)) || comCredito) comValor.push(l);
    else semValor.push(l);
  }
  return { comValor, semValor };
}

/** Ano sem nenhum item nem estimativa de cartão (RD-009). Recorrências contam como itens. */
export function anoVazio(grade: PlanningGrid): boolean {
  return (
    grade.incomeRows.length === 0 &&
    grade.expenseRows.length === 0 &&
    (grade.cardRows ?? []).length === 0 &&
    grade.invoiceRows.every((f) => f.cells.every((c) => !c.estimateCents))
  );
}
