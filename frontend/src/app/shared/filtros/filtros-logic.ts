/** Um filtro ligado, mostrado como chip removível ao lado do botão "Filtros". */
export interface ChipFiltro<G extends string = string> {
  grupo: G;
  /** Id do item (carteira, tag, categoria) ou o valor (situação, tipo…). */
  id: string;
  rotulo: string;
  cor?: string;
}

/** Uma opção de escolha única num grupo do painel (a primeira costuma ser "Todas", com `valor` nulo). */
export interface OpcaoFiltro<T extends string | null = string | null> {
  valor: T;
  rotulo: string;
  /** `data-testid` do botão da opção. */
  testid: string;
}

/** Liga ou desliga um id numa lista (carteiras, tags, categorias). */
export function alternarId(lista: readonly string[], id: string): string[] {
  return lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
}

/** `a,b,,a` (ids na query string) → `['a', 'b']`. */
export function lerIds(valor: string | null): string[] {
  if (valor === null) return [];
  return [
    ...new Set(
      valor
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== ''),
    ),
  ];
}
