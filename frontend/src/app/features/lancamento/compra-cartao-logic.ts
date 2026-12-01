import {
  InstallmentMode,
  ValueParseResult,
  YearMonth,
  dueDate,
  formatBrl,
  generateInstallments,
  invoiceFor,
  parseTypedValue,
  ValueExpressionErrors,
} from '../../core/money';
import { formatarDataCompleta, formatarDiaMes, nomeDoMesNaFrase, t } from '@/core/i18n';

export const PARCELAS_MAX = 48;

/** Valor da aba Cartão: aceita negativo (estorno, R6), recusa zero. */
export function parseValorCartao(text: string): ValueParseResult {
  const resultado = parseTypedValue(text, true);
  if (resultado.ok && resultado.cents === 0) {
    return { ok: false, error: ValueExpressionErrors.mustBePositive };
  }
  return resultado;
}

export interface EntradaPrevia {
  /** Data da compra (original, no parcelamento em andamento). */
  date: string;
  closingDay: number;
  dueDay: number;
  /** Valor digitado em centavos (pode ser negativo); `null` se inválido. */
  cents: number | null;
  /** N: total de parcelas (1 = à vista). */
  parcelas: number;
  modo: Exclude<InstallmentMode, 'in_progress'>;
  emAndamento: boolean;
  /** p: próxima parcela (só em andamento). */
  proxima: number;
  /** Fatura da parcela p (só em andamento). */
  faturaEmAndamento: YearMonth;
}

/** `2026-03` → `março`; com o ano quando difere de `ano`. */
function nomeMes(mes: YearMonth, ano: string): string {
  const nome = nomeDoMesNaFrase(mes);
  return mes.slice(0, 4) === ano ? nome : t('{mes} de {ano}', { mes: nome, ano: mes.slice(0, 4) });
}

/** `2026-03-25` → `25/03` (com o ano quando difere de `ano`). */
function vencimento(data: string, ano: string): string {
  return data.slice(0, 4) === ano ? formatarDiaMes(data) : formatarDataCompleta(data);
}

/**
 * Linha de pré-visualização da aba Cartão (FR-010, US2.1, US3.3), pela porta TS de `InvoiceCycle` e
 * `InstallmentGenerator`: "Fatura de março — vence 25/03"; parcelado: "3x de R$ 33,34 (1ª) e
 * R$ 33,33 — primeira fatura: fevereiro". `null` enquanto faltar dado válido.
 */
export function previaCompra(e: EntradaPrevia): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
  const ano = e.date.slice(0, 4);
  const primeira = e.emAndamento ? e.faturaEmAndamento : invoiceFor(e.date, e.closingDay, e.dueDay);

  if (!e.emAndamento && e.parcelas <= 1) {
    return t('Fatura de {mes} — vence {data}', {
      mes: nomeMes(primeira, ano),
      data: vencimento(dueDate(primeira, e.dueDay), ano),
    });
  }

  if (e.cents === null || e.cents <= 0) return null;
  const sufixo = t('primeira fatura: {mes}', { mes: nomeMes(primeira, ano) });

  if (e.emAndamento) {
    if (e.proxima < 1 || e.proxima > e.parcelas) return null;
    const restantes = e.parcelas - e.proxima + 1;
    const quais =
      restantes === 1
        ? `${e.parcelas}/${e.parcelas}`
        : t('{de} a {ate}', {
            de: `${e.proxima}/${e.parcelas}`,
            ate: `${e.parcelas}/${e.parcelas}`,
          });
    const rotulo =
      restantes === 1 ? t('1 parcela restante') : t('{n} parcelas restantes', { n: restantes });
    return t('{rotulo} ({quais}) de {valor} — {sufixo}', {
      rotulo,
      quais,
      valor: formatBrl(e.cents),
      sufixo,
    });
  }

  // Total menor que N centavos daria parcelas zeradas: sem pré-visualização.
  if (e.modo === 'total_amount' && e.cents < e.parcelas) return null;
  const parcelas = generateInstallments(e.modo, e.parcelas, 1, e.cents, primeira);
  const primeiraParcela = parcelas[0].amountCents;
  const demais = parcelas[1].amountCents;
  if (e.modo === 'installment_amount') {
    return t('{n}x de {valor} (total {total}) — {sufixo}', {
      n: e.parcelas,
      valor: formatBrl(primeiraParcela),
      total: formatBrl(primeiraParcela * e.parcelas),
      sufixo,
    });
  }
  return primeiraParcela === demais
    ? t('{n}x de {valor} — {sufixo}', { n: e.parcelas, valor: formatBrl(primeiraParcela), sufixo })
    : t('{n}x de {valor} (1ª) e {demais} — {sufixo}', {
        n: e.parcelas,
        valor: formatBrl(primeiraParcela),
        demais: formatBrl(demais),
        sufixo,
      });
}
