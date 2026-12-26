import { traduzivel } from '@/core/i18n';
import type { DayRule } from '../../shared/dia-regra/dia-regra-logic';
export type RecurrenceKind = 'income' | 'expense' | 'card_purchase' | 'investment_contribution';
export type RecurrenceEndType = 'none' | 'until_month' | 'after_count';
export type ReferenceMonthRule = 'same_month' | 'next_month';
export type RecurrenceStatus = 'active' | 'ended';
export type RecurrenceReviewReason =
  'wallet_archived' | 'card_archived' | 'tag_archived' | 'investment_archived';

/** `Recurrence` do contrato (specs/005-recorrencias/contracts/api.md). */
export interface Recurrence {
  id: string;
  kind: RecurrenceKind;
  description: string;
  amountCents: number;
  dayOfMonth: number;
  walletId: string | null;
  creditCardId: string | null;
  /** Aporte recorrente (issue #287): o investimento que recebe; a carteira é de onde sai. */
  investmentId?: string | null;
  tagIds: string[];
  startMonth: string;
  endType: RecurrenceEndType;
  endMonth: string | null;
  occurrenceLimit: number | null;
  referenceMonthRule: ReferenceMonthRule | null;
  generatedUntilMonth: string | null;
  status: RecurrenceStatus;
  nextOccurrenceDate: string | null;
  needsReview: boolean;
  reviewReason: RecurrenceReviewReason | null;
  version: number;
  /** Categoria; nula = a padrão do tipo. */
  categoryId?: string | null;
  /** Regra do dia (#273); ausente = dia fixo. `dayOfMonth` é o dia ou o N do Nº dia útil. */
  dayRule?: DayRule;
}

/** `RecurrenceInput` do contrato; `amount` é a expressão (RT-05) enviada como digitada. */
export interface RecurrenceInput {
  kind: RecurrenceKind;
  description: string;
  amount: string;
  dayOfMonth: number;
  walletId?: string | null;
  creditCardId?: string | null;
  /** Só no aporte recorrente. */
  investmentId?: string | null;
  tagIds: string[];
  startMonth: string;
  endType: RecurrenceEndType;
  endMonth?: string | null;
  occurrenceLimit?: number | null;
  /** Proibido em compra (o servidor recusa). */
  referenceMonthRule?: ReferenceMonthRule | null;
  /** Regra do dia (#273); ausente = dia fixo. */
  dayRule?: DayRule;
}

/** Corpo de `POST /recurrences/from-item` (FR-010): o lançamento a repetir e o término. */
export interface RecurrenceFromItem {
  type: 'entry' | 'card_purchase';
  id: string;
  endType: RecurrenceEndType;
  endMonth?: string | null;
  occurrenceLimit?: number | null;
}

/** Corpo de `PUT /recurrences/{id}`: o modelo completo, `fromMonth` e a `version` lida. */
export interface RecurrenceUpdate extends RecurrenceInput {
  fromMonth: string;
  version: number;
}

/** Resposta de `GET /recurrences`: itens e o total mensal previsto das ativas (FR-009). */
/**
 * Corpo de `POST /recurrences/{id}/convert`: carteira ↔ cartão não muda no lugar; encerra a atual a partir de
 * `fromMonth` e cria esta, começando em `fromMonth` (`startMonth` é ignorado).
 */
export interface RecurrenceConvert extends RecurrenceUpdate {
  categoryId?: string | null;
}

/** Resposta de `POST /recurrences/{id}/convert`; `previous` é nula quando a atual foi excluída. */
export interface RecurrenceConverted {
  recurrence: Recurrence;
  previous: Recurrence | null;
  deletedCount: number;
}

export interface RecurrenceList {
  items: Recurrence[];
  monthlyIncomeCents: number;
  monthlyExpenseCents: number;
  /** Total mensal dos aportes recorrentes ativos (issue #287). */
  monthlyContributionCents?: number;
}

export interface RecurrenceUpdated extends Recurrence {
  affectedCount: number;
}

export interface RecurrenceEnded {
  recurrence: Recurrence;
  deletedCount: number;
  deletionBatchId: string;
}

export interface RecurrenceDeleted {
  deletedCount: number;
  unlinkedCount: number;
}

export const RECURRENCE_KINDS: readonly { value: RecurrenceKind; label: string }[] = [
  { value: 'expense', label: traduzivel('Saída') },
  { value: 'income', label: traduzivel('Entrada') },
  { value: 'card_purchase', label: traduzivel('Compra no cartão') },
  { value: 'investment_contribution', label: traduzivel('Aporte em investimento') },
];

export const RECURRENCE_END_TYPES: readonly { value: RecurrenceEndType; label: string }[] = [
  { value: 'none', label: traduzivel('Sem fim') },
  { value: 'until_month', label: traduzivel('Até um mês') },
  { value: 'after_count', label: traduzivel('Após N ocorrências') },
];

export const REFERENCE_MONTH_RULES: readonly { value: ReferenceMonthRule; label: string }[] = [
  { value: 'same_month', label: traduzivel('Mesmo mês da data') },
  { value: 'next_month', label: traduzivel('Mês seguinte à data') },
];

export const REVIEW_MESSAGES: Record<RecurrenceReviewReason, string> = {
  wallet_archived: traduzivel('Revise: carteira arquivada'),
  card_archived: traduzivel('Revise: cartão arquivado'),
  tag_archived: traduzivel('Revise: tag arquivada'),
  investment_archived: traduzivel('Revise: investimento arquivado'),
};

export const OCORRENCIAS_MAX = 360;
