import { FormatoData, formatoDataAtual, idiomaAtual, separadorAtual } from './preferencias';

/**
 * Formatação central (datas, meses, dias da semana, números e reais) segundo as preferências da
 * pessoa. Todas leem os signals de `preferencias.ts`; a moeda é sempre o real (R$).
 */

const MESES: Readonly<Record<'pt-BR' | 'en', readonly string[]>> = {
  'pt-BR': [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
};

const DIAS_DA_SEMANA: Readonly<Record<'pt-BR' | 'en', readonly string[]>> = {
  'pt-BR': ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

/** Nome do mês (1–12) no idioma atual: `3` → `Março` / `March`. */
export function nomeDoMesNumero(mes: number): string {
  return MESES[idiomaAtual()][mes - 1] ?? '';
}

/** `2026-03` → `março` (pt, minúsculo como no meio da frase) / `March` (en). */
export function nomeDoMesNaFrase(mes: string): string {
  const nome = nomeDoMesNumero(Number(mes.slice(5, 7)));
  return idiomaAtual() === 'en' ? nome : nome.toLowerCase();
}

/** Abreviação de 3 letras do mês: `Mar` (pt e en), `Fev` / `Feb`. */
export function mesAbreviado(mes: number): string {
  return nomeDoMesNumero(mes).slice(0, 3);
}

/** Dia da semana abreviado de uma data ISO: `Qui` / `Thu` (pelo calendário, sem fuso). */
export function diaDaSemana(iso: string): string {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return DIAS_DA_SEMANA[idiomaAtual()][new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()];
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})/;

/** ISO → data completa no formato escolhido: `25/03/2026`, `03/25/2026` ou `2026-03-25`. */
export function formatarDataCompleta(
  iso: string | null | undefined,
  formato: FormatoData = formatoDataAtual(),
): string {
  const m = ISO.exec(iso ?? '');
  if (m === null) return '';
  const [, a, me, d] = m;
  switch (formato) {
    case 'MM/dd/yyyy':
      return `${me}/${d}/${a}`;
    case 'yyyy-MM-dd':
      return `${a}-${me}-${d}`;
    default:
      return `${d}/${me}/${a}`;
  }
}

/** ISO → dia e mês no formato escolhido: `25/03`, `03/25` ou `03-25`. */
export function formatarDiaMes(
  iso: string | null | undefined,
  formato: FormatoData = formatoDataAtual(),
): string {
  const m = ISO.exec(iso ?? '');
  if (m === null) return '';
  const [, , me, d] = m;
  switch (formato) {
    case 'MM/dd/yyyy':
      return `${me}/${d}`;
    case 'yyyy-MM-dd':
      return `${me}-${d}`;
    default:
      return `${d}/${me}`;
  }
}

/** `AAAA-MM` → mês e ano curtos no formato escolhido: `03/2026` ou `2026-03`. */
export function formatarMesAno(mes: string, formato: FormatoData = formatoDataAtual()): string {
  const ano = mes.slice(0, 4);
  const m = mes.slice(5, 7);
  return formato === 'yyyy-MM-dd' ? `${ano}-${m}` : `${m}/${ano}`;
}

/** Instante (ISO com hora) → data no formato escolhido + `HH:mm` no horário local do aparelho. */
export function formatarDataHora(instante: string): string {
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) return '';
  const dois = (n: number) => String(n).padStart(2, '0');
  const iso = `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
  return `${formatarDataCompleta(iso)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** Separadores do formato escolhido: decimal e milhar. */
export function separadores(): { readonly decimal: string; readonly milhar: string } {
  return separadorAtual() === 'dot' ? { decimal: '.', milhar: ',' } : { decimal: ',', milhar: '.' };
}

/** Inteiro com separador de milhar do formato escolhido: `1234567` → `1.234.567` / `1,234,567`. */
export function formatarInteiro(valor: number): string {
  const negativo = valor < 0;
  const texto = Math.floor(Math.abs(valor))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, separadores().milhar);
  return `${negativo ? '-' : ''}${texto}`;
}

/** Centavos → número com 2 casas, sem moeda: `123456` → `1.234,56` / `1,234.56`. */
export function formatarCentavos(cents: number): string {
  const negativo = cents < 0;
  const abs = Math.abs(cents);
  const reais = formatarInteiro(Math.floor(abs / 100));
  const centavos = (abs % 100).toString().padStart(2, '0');
  return `${negativo ? '-' : ''}${reais}${separadores().decimal}${centavos}`;
}

/** Número com até `casas` casas decimais (sem zeros à direita), no formato escolhido. */
export function formatarDecimal(valor: number, casas: number): string {
  const fator = 10 ** casas;
  const arredondado = Math.round(Math.abs(valor) * fator);
  const inteiro = Math.floor(arredondado / fator);
  const fracao = (arredondado % fator).toString().padStart(casas, '0').replace(/0+$/, '');
  const negativo = valor < 0 && arredondado !== 0;
  return `${negativo ? '-' : ''}${formatarInteiro(inteiro)}${fracao ? separadores().decimal + fracao : ''}`;
}

/**
 * Texto digitado num campo de valor (no formato escolhido) → forma canônica aceita pela API e pelo
 * parser (`1.234,56`, `29+73,2`). No formato com ponto decimal troca `,` ↔ `.`; com vírgula, nada
 * muda. A troca é sua própria inversa: serve também para mostrar uma expressão canônica no campo.
 */
export function paraExpressaoCanonica(texto: string): string {
  return separadorAtual() === 'dot' ? trocarSeparadores(texto) : texto;
}

/** Expressão canônica (`1234,56`) → como a pessoa digitaria no formato escolhido (`1234.56`). */
export function paraExpressaoDigitada(canonica: string): string {
  return separadorAtual() === 'dot' ? trocarSeparadores(canonica) : canonica;
}

/**
 * Centavos → texto para um campo de valor, sem milhar e no separador escolhido: `4499` → `44,99`
 * (vírgula) ou `44.99` (ponto); `-9990` → `-99,90`.
 */
export function centavosParaTexto(cents: number): string {
  const abs = Math.abs(cents);
  const canonica = `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)},${(abs % 100).toString().padStart(2, '0')}`;
  return paraExpressaoDigitada(canonica);
}

function trocarSeparadores(texto: string): string {
  return texto.replace(/[.,]/g, (c) => (c === ',' ? '.' : ','));
}
