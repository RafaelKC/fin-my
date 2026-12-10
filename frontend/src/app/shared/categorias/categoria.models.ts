export type TipoCategoria = 'income' | 'expense';

/** `Category` da API (`/api/v1/categories`). */
export interface Categoria {
  id: string;
  name: string;
  kind: TipoCategoria;
  icon: string;
  color: string;
  isDefault: boolean;
  archived: boolean;
  version: number;
  /** Orçamento mensal (só Saídas); nulo = sem orçamento. */
  monthlyBudgetCents?: number | null;
}

export interface CategoriaInput {
  name: string;
  kind: TipoCategoria;
  icon: string;
  color: string;
  version?: number;
}

export const CATEGORIA_NOME_MAX = 30;

/** Categoria efetiva de um lançamento: a escolhida, ou a padrão do tipo quando nula. */
export function categoriaDe(
  lista: readonly Categoria[],
  categoryId: string | null | undefined,
  tipo: TipoCategoria,
): Categoria | null {
  return (
    (categoryId ? lista.find((c) => c.id === categoryId) : undefined) ??
    lista.find((c) => c.isDefault && c.kind === tipo) ??
    null
  );
}
