import type { FiltroSituacao } from '../mes-logic';
import type { FiltroTipo } from '../extrato/extrato-logic';

/** Filtros da visão do mês, todos na query string (`carteiras`, `situacao`, `tipo`, `tags`, `categorias`). */
export interface FiltrosMes {
  carteiras: string[];
  situacao: FiltroSituacao;
  /** Filtro de tipo do extrato; nas listas por tipo não vale. */
  tipo: FiltroTipo;
  tags: string[];
  categorias: string[];
}

export const SEM_FILTROS: FiltrosMes = {
  carteiras: [],
  situacao: null,
  tipo: null,
  tags: [],
  categorias: [],
};

export type GrupoFiltro = 'carteira' | 'situacao' | 'tipo' | 'tag' | 'categoria';

/** Um filtro ativo, mostrado como chip removível abaixo do cabeçalho. */
export interface ChipFiltro {
  grupo: GrupoFiltro;
  /** Id do item (carteira, tag, categoria) ou o valor (situação, tipo). */
  id: string;
  rotulo: string;
  cor?: string;
}

/** Nomes e cores que a tela já conhece; o que faltar vira um rótulo genérico. */
export interface NomesFiltro {
  carteira: (id: string) => { nome: string; cor?: string } | undefined;
  tag: (id: string) => { nome: string; cor?: string } | undefined;
  categoria: (id: string) => { nome: string; cor?: string } | undefined;
  tipo: (id: string) => string | undefined;
}

const ROTULO_SITUACAO: Record<'planned' | 'settled', string> = {
  planned: 'Previstas',
  settled: 'Realizadas',
};

/** Quantos filtros estão ligados (cada carteira, tag e categoria conta um). */
export function contarFiltros(f: FiltrosMes, comTipo = true): number {
  return (
    f.carteiras.length +
    (f.situacao === null ? 0 : 1) +
    (comTipo && f.tipo !== null ? 1 : 0) +
    f.tags.length +
    f.categorias.length
  );
}

/** Chips dos filtros ligados, na ordem do painel. */
export function chipsAtivos(f: FiltrosMes, nomes: NomesFiltro, comTipo = true): ChipFiltro[] {
  const chips: ChipFiltro[] = [];
  for (const id of f.carteiras) {
    const c = nomes.carteira(id);
    chips.push({ grupo: 'carteira', id, rotulo: c?.nome ?? 'Carteira', cor: c?.cor });
  }
  if (f.situacao !== null) {
    chips.push({ grupo: 'situacao', id: f.situacao, rotulo: ROTULO_SITUACAO[f.situacao] });
  }
  if (comTipo && f.tipo !== null) {
    chips.push({ grupo: 'tipo', id: f.tipo, rotulo: nomes.tipo(f.tipo) ?? f.tipo });
  }
  for (const id of f.categorias) {
    const c = nomes.categoria(id);
    chips.push({ grupo: 'categoria', id, rotulo: c?.nome ?? 'Categoria', cor: c?.cor });
  }
  for (const id of f.tags) {
    const t = nomes.tag(id);
    chips.push({ grupo: 'tag', id, rotulo: t?.nome ?? 'Tag', cor: t?.cor });
  }
  return chips;
}

/** Os filtros sem o chip removido. */
export function semChip(f: FiltrosMes, chip: ChipFiltro): FiltrosMes {
  switch (chip.grupo) {
    case 'carteira':
      return { ...f, carteiras: f.carteiras.filter((id) => id !== chip.id) };
    case 'situacao':
      return { ...f, situacao: null };
    case 'tipo':
      return { ...f, tipo: null };
    case 'tag':
      return { ...f, tags: f.tags.filter((id) => id !== chip.id) };
    case 'categoria':
      return { ...f, categorias: f.categorias.filter((id) => id !== chip.id) };
  }
}

/** Liga ou desliga um id numa lista (carteiras, tags, categorias). */
export function alternarId(lista: readonly string[], id: string): string[] {
  return lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
}
