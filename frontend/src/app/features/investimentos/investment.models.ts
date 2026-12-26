import { traduzivel } from '@/core/i18n';

export type InvestmentType = 'reserve' | 'fixed_income' | 'stocks_funds' | 'other';
export type MovementKind = 'contribution' | 'withdrawal' | 'valuation';
export type MovementStatus = 'planned' | 'settled';

/** Rendimento de um período (issue #287): `rate` é fração (0,0103 = 1,03%); `null` = sem base ("—"). */
export interface InvestmentPeriod {
  from: string;
  to: string;
  /** Data do valor usado no início ("valor de dd/mm"). */
  startDate: string;
  startBalanceCents: number;
  endDate: string;
  endBalanceCents: number;
  contributionsCents: number;
  withdrawalsCents: number;
  yieldCents: number;
  rate: number | null;
}

export interface Investment {
  id: string;
  name: string;
  type: InvestmentType;
  color: string;
  bank: string | null;
  initialBalanceCents: number;
  initialBalanceDate: string;
  balanceCents: number;
  /** Saldo contando os aportes e saques previstos. */
  plannedBalanceCents: number;
  /** Saldo inicial + aportes − saques (a linha "total aportado" do gráfico). */
  investedCents: number;
  lastValuationDate: string | null;
  goalCents: number | null;
  goalDate: string | null;
  archived: boolean;
  version: number;
  period: InvestmentPeriod;
}

export interface InvestmentList {
  from: string;
  to: string;
  savedCents: number;
  yieldCents: number;
  items: Investment[];
}

export interface InvestmentMovement {
  id: string;
  /** `transfer` = com carteira; `movement` = sem carteira ou atualização de valor. */
  source: 'transfer' | 'movement';
  kind: MovementKind;
  amountCents: number;
  date: string;
  status: MovementStatus;
  walletId: string | null;
  description: string | null;
  notes: string | null;
  /** Atualização de valor: quanto rendeu desde o valor anterior. */
  yieldCents: number | null;
  recurrenceId: string | null;
  createdAt: string;
  createdVia: string;
  version: number;
}

export interface SeriesPoint {
  date: string;
  balanceCents: number;
  investedCents: number;
}

export interface InvestmentDetail {
  investment: Investment;
  series: SeriesPoint[];
  movements: InvestmentMovement[];
}

export interface InvestmentInput {
  name: string;
  type: InvestmentType;
  color: string;
  bank: string | null;
  initialBalance: string;
  initialBalanceDate: string;
  goalAmount: string | null;
  goalDate: string | null;
}

export interface FlowInput {
  amount: string;
  date: string;
  walletId: string | null;
  status?: MovementStatus | null;
  description?: string | null;
  notes?: string | null;
}

export interface MovementResult {
  movement: InvestmentMovement;
  investment: Investment;
}

export interface ValuationPreview {
  since: string;
  yieldCents: number;
  balanceCents: number;
}

export interface ConversionResult {
  convertedCount: number;
  investment: Investment;
  recurrenceId: string | null;
}

export const INVESTMENT_TYPES: readonly { value: InvestmentType; label: string }[] = [
  { value: 'reserve', label: traduzivel('Reserva') },
  { value: 'fixed_income', label: traduzivel('Renda fixa') },
  { value: 'stocks_funds', label: traduzivel('Ações e fundos') },
  { value: 'other', label: traduzivel('Outro') },
];

export const NOME_INVESTIMENTO_MAX = 40;

/** "1,03%" a partir da fração; `null` = "—". */
export function formatarTaxa(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return '—';
  const pct = rate * 100;
  return `${pct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

/** "dd/mm" de `AAAA-MM-DD`. */
export function diaMes(data: string): string {
  return `${data.slice(8, 10)}/${data.slice(5, 7)}`;
}

/** Progresso da meta, 0–100. */
export function progressoMeta(i: Pick<Investment, 'balanceCents' | 'goalCents'>): number | null {
  if (!i.goalCents || i.goalCents <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((i.balanceCents / i.goalCents) * 100)));
}

/** Valor na forma canônica da API (`1313,00`), para parâmetros de consulta (o interceptor só converte corpos). */
export function canonico(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${(abs % 100).toString().padStart(2, '0')}`;
}
