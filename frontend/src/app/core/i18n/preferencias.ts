import { computed, signal, untracked } from '@angular/core';

/** Idiomas da interface. O português do Brasil é o idioma de origem dos textos. */
export type Idioma = 'pt-BR' | 'en';

/**
 * Formatos de exibição de data. O valor dos formulários e da API é sempre ISO (`AAAA-MM-DD`); o
 * formato só muda o que a pessoa vê e digita.
 */
export type FormatoData = 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd';

/** Separador decimal dos valores: `comma` = `1.234,56`; `dot` = `1,234.56`. */
export type SeparadorDecimal = 'comma' | 'dot';

/** Preferências de exibição da pessoa (iguais às de `UserDto.preferences` da API). */
export interface Preferencias {
  readonly language: Idioma;
  readonly dateFormat: FormatoData;
  readonly decimalSeparator: SeparadorDecimal;
}

export const IDIOMAS: readonly Idioma[] = ['pt-BR', 'en'];
export const FORMATOS_DATA: readonly FormatoData[] = ['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'];
export const SEPARADORES_DECIMAIS: readonly SeparadorDecimal[] = ['comma', 'dot'];

export const PREFERENCIAS_PADRAO: Preferencias = {
  language: 'pt-BR',
  dateFormat: 'dd/MM/yyyy',
  decimalSeparator: 'comma',
};

/** Cache local das preferências, para a primeira pintura já sair no idioma e formato certos. */
export const CHAVE_CACHE_PREFERENCIAS = 'finmy.preferencias.v1';

/** Valida (campo a campo) um objeto vindo do cache ou da API; o que não vale cai no padrão. */
export function normalizarPreferencias(valor: unknown): Preferencias {
  const v = (valor !== null && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
  return {
    language: IDIOMAS.includes(v['language'] as Idioma)
      ? (v['language'] as Idioma)
      : PREFERENCIAS_PADRAO.language,
    dateFormat: FORMATOS_DATA.includes(v['dateFormat'] as FormatoData)
      ? (v['dateFormat'] as FormatoData)
      : PREFERENCIAS_PADRAO.dateFormat,
    decimalSeparator: SEPARADORES_DECIMAIS.includes(v['decimalSeparator'] as SeparadorDecimal)
      ? (v['decimalSeparator'] as SeparadorDecimal)
      : PREFERENCIAS_PADRAO.decimalSeparator,
  };
}

function lerCache(): Preferencias {
  try {
    const bruto = globalThis.localStorage?.getItem(CHAVE_CACHE_PREFERENCIAS);
    return bruto ? normalizarPreferencias(JSON.parse(bruto)) : PREFERENCIAS_PADRAO;
  } catch {
    return PREFERENCIAS_PADRAO;
  }
}

/**
 * Estado global das preferências de exibição. Fica fora da injeção de dependências de propósito:
 * funções puras de formatação (`formatBrl`, `monthLabel`, `t`) leem daqui, e por ser um signal,
 * templates e `computed` que as usam acompanham a troca na hora.
 */
const estado = signal<Preferencias>(lerCache(), {
  equal: (a, b) =>
    a.language === b.language &&
    a.dateFormat === b.dateFormat &&
    a.decimalSeparator === b.decimalSeparator,
});

export const preferencias = estado.asReadonly();
export const idiomaAtual = computed(() => estado().language);
export const formatoDataAtual = computed(() => estado().dateFormat);
export const separadorAtual = computed(() => estado().decimalSeparator);

function refletirNoDocumento(p: Preferencias): void {
  try {
    if (typeof document !== 'undefined') document.documentElement.lang = p.language;
  } catch {
    // sem documento (testes): nada a refletir
  }
}

refletirNoDocumento(estado());

/** Aplica as preferências (e guarda no cache local). Devolve `true` se algo mudou. */
export function aplicarPreferencias(valor: Partial<Preferencias>): boolean {
  const atual = untracked(estado);
  const proximas = normalizarPreferencias({ ...atual, ...valor });
  const mudou =
    proximas.language !== atual.language ||
    proximas.dateFormat !== atual.dateFormat ||
    proximas.decimalSeparator !== atual.decimalSeparator;
  estado.set(proximas);
  refletirNoDocumento(proximas);
  try {
    globalThis.localStorage?.setItem(CHAVE_CACHE_PREFERENCIAS, JSON.stringify(proximas));
  } catch {
    // armazenamento cheio ou bloqueado: vale só nesta aba
  }
  return mudou;
}

/** Volta ao padrão sem tocar no cache (testes). */
export function redefinirPreferenciasParaTeste(valor: Partial<Preferencias> = {}): void {
  const p = normalizarPreferencias({ ...PREFERENCIAS_PADRAO, ...valor });
  estado.set(p);
}
