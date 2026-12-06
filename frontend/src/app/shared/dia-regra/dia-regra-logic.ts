import { t, traduzivel } from '@/core/i18n';

/** Como achar o dia em cada mês (espelha `DayRule` da API). */
export type DayRule = 'fixed' | 'last_day' | 'last_business_day' | 'business_day';

export const REGRAS_DE_DIA: readonly { value: DayRule; label: string }[] = [
  { value: 'fixed', label: traduzivel('Dia fixo') },
  { value: 'last_day', label: traduzivel('Último dia do mês') },
  { value: 'last_business_day', label: traduzivel('Último dia útil') },
  { value: 'business_day', label: traduzivel('Nº dia útil') },
];

/** Maior N de "Nº dia útil" (nenhum mês tem mais de 23 dias úteis). */
export const MAX_DIA_UTIL = 23;

export function lerRegra(texto: string | null | undefined): DayRule {
  return REGRAS_DE_DIA.some((r) => r.value === texto) ? (texto as DayRule) : 'fixed';
}

/** A regra usa o número? (dia fixo e Nº dia útil). */
export function usaNumero(regra: DayRule): boolean {
  return regra === 'fixed' || regra === 'business_day';
}

/** Mensagem de erro do número, ou `null` se válido. */
export function erroDoDia(regra: DayRule, texto: string): string | null {
  if (!usaNumero(regra)) return null;
  const n = Number(texto);
  const max = regra === 'fixed' ? 31 : MAX_DIA_UTIL;
  if (Number.isInteger(n) && n >= 1 && n <= max) return null;
  return regra === 'fixed'
    ? t('Informe um dia de 1 a 31.')
    : t('Informe um dia útil de 1 a {n}.', { n: MAX_DIA_UTIL });
}

/** Número enviado à API: o dia ou o N; 31 nas regras de último dia. */
export function numeroDaRegra(regra: DayRule, texto: string): number {
  return usaNumero(regra) ? Number(texto) : 31;
}

/** Texto curto da regra, ex.: "Dia 10", "5º dia útil", "Último dia útil". */
export function descreverRegra(regra: DayRule | null | undefined, n: number): string {
  switch (regra) {
    case 'last_day':
      return t('Último dia do mês');
    case 'last_business_day':
      return t('Último dia útil');
    case 'business_day':
      return t('{n}º dia útil', { n });
    default:
      return t('Dia {n}', { n });
  }
}

// ---- Calendário (mesmas regras da API: seg–sex, fora os feriados nacionais) ----

function iso(ano: number, mes: number, dia: number): string {
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Domingo de Páscoa (Meeus/Jones/Butcher). */
export function pascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(ano, mes, dia);
}

function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];

export function ehFeriado(data: string): boolean {
  const md = data.slice(5);
  const ano = Number(data.slice(0, 4));
  if (FIXOS.includes(md) || (md === '11-20' && ano >= 2024)) return true;
  const p = pascoa(ano);
  return [-48, -47, -2, 60].some((delta) => somarDias(p, delta) === data);
}

export function ehDiaUtil(data: string): boolean {
  const semana = new Date(`${data}T12:00:00Z`).getUTCDay();
  return semana !== 0 && semana !== 6 && !ehFeriado(data);
}

/** Data (`AAAA-MM-DD`) da regra no mês `AAAA-MM`; `null` se o número for inválido. */
export function resolverDia(regra: DayRule, n: number, mes: string): string | null {
  const [ano, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  if (regra === 'last_day') return iso(ano, m, ultimo);
  if (regra === 'fixed')
    return Number.isInteger(n) && n >= 1 && n <= 31 ? iso(ano, m, Math.min(n, ultimo)) : null;
  const uteis: string[] = [];
  for (let dia = 1; dia <= ultimo; dia++) {
    const data = iso(ano, m, dia);
    if (ehDiaUtil(data)) uteis.push(data);
  }
  if (regra === 'last_business_day') return uteis[uteis.length - 1];
  return Number.isInteger(n) && n >= 1 && n <= MAX_DIA_UTIL
    ? uteis[Math.min(n, uteis.length) - 1]
    : null;
}
