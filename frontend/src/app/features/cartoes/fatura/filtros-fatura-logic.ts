import { ChipFiltro, lerIds } from '../../../shared/filtros/filtros-logic';
import type { InvoiceFilter } from './invoice.models';
import { traduzivel } from '@/core/i18n';

export type FiltroConferida = 'sim' | 'nao' | null;
export type FiltroCompra = 'parcelada' | 'avista' | null;

/** Filtros da fatura, todos na query string (`tags`, `categorias`, `conferida`, `compra`). */
export interface FiltrosFatura {
  tags: string[];
  categorias: string[];
  conferida: FiltroConferida;
  compra: FiltroCompra;
}

export const SEM_FILTROS_FATURA: FiltrosFatura = {
  tags: [],
  categorias: [],
  conferida: null,
  compra: null,
};

export type GrupoFiltroFatura = 'tag' | 'categoria' | 'conferida' | 'compra';

export const ROTULO_CONFERIDA: Record<'sim' | 'nao', string> = {
  sim: traduzivel('Conferidas'),
  nao: traduzivel('Não conferidas'),
};

export const ROTULO_COMPRA: Record<'parcelada' | 'avista', string> = {
  parcelada: traduzivel('Parceladas'),
  avista: traduzivel('À vista'),
};

/** Nomes e cores que a tela já conhece; o que faltar vira um rótulo genérico. */
export interface NomesFiltroFatura {
  tag: (id: string) => { nome: string; cor?: string } | undefined;
  categoria: (id: string) => { nome: string; cor?: string } | undefined;
}

/** Lê os filtros da query string; valores desconhecidos são ignorados. */
export function lerFiltrosFatura(query: { get(nome: string): string | null }): FiltrosFatura {
  const conferida = query.get('conferida');
  const compra = query.get('compra');
  return {
    tags: lerIds(query.get('tags')),
    categorias: lerIds(query.get('categorias')),
    conferida: conferida === 'sim' || conferida === 'nao' ? conferida : null,
    compra: compra === 'parcelada' || compra === 'avista' ? compra : null,
  };
}

/** Query string dos filtros (`null` remove o parâmetro). */
export function queryFatura(f: FiltrosFatura): Record<string, string | null> {
  const lista = (ids: readonly string[]) => (ids.length > 0 ? ids.join(',') : null);
  return {
    tags: lista(f.tags),
    categorias: lista(f.categorias),
    conferida: f.conferida,
    compra: f.compra,
  };
}

/** Filtro da API (`tagIds`, `categoryIds`, `reconciled`, `installment`). */
export function filtroDaApi(f: FiltrosFatura): InvoiceFilter {
  return {
    tagIds: f.tags,
    categoryIds: f.categorias,
    reconciled: f.conferida === null ? null : f.conferida === 'sim',
    installment: f.compra === null ? null : f.compra === 'parcelada',
  };
}

/** Quantos filtros estão ligados (cada tag e categoria conta um). */
export function contarFiltrosFatura(f: FiltrosFatura): number {
  return (
    f.tags.length +
    f.categorias.length +
    (f.conferida === null ? 0 : 1) +
    (f.compra === null ? 0 : 1)
  );
}

/** Chips dos filtros ligados, na ordem do painel. */
export function chipsFatura(
  f: FiltrosFatura,
  nomes: NomesFiltroFatura,
): ChipFiltro<GrupoFiltroFatura>[] {
  const chips: ChipFiltro<GrupoFiltroFatura>[] = [];
  if (f.conferida !== null) {
    chips.push({ grupo: 'conferida', id: f.conferida, rotulo: ROTULO_CONFERIDA[f.conferida] });
  }
  if (f.compra !== null) {
    chips.push({ grupo: 'compra', id: f.compra, rotulo: ROTULO_COMPRA[f.compra] });
  }
  for (const id of f.categorias) {
    const c = nomes.categoria(id);
    chips.push({ grupo: 'categoria', id, rotulo: c?.nome ?? traduzivel('Categoria'), cor: c?.cor });
  }
  for (const id of f.tags) {
    const t = nomes.tag(id);
    chips.push({ grupo: 'tag', id, rotulo: t?.nome ?? traduzivel('Tag'), cor: t?.cor });
  }
  return chips;
}

/** Os filtros sem o chip removido. */
export function semChipFatura(f: FiltrosFatura, chip: ChipFiltro): FiltrosFatura {
  switch (chip.grupo as GrupoFiltroFatura) {
    case 'tag':
      return { ...f, tags: f.tags.filter((id) => id !== chip.id) };
    case 'categoria':
      return { ...f, categorias: f.categorias.filter((id) => id !== chip.id) };
    case 'conferida':
      return { ...f, conferida: null };
    case 'compra':
      return { ...f, compra: null };
  }
}
