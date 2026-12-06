/** Categoria citada na análise (`GET /analysis/categories`). */
export interface CategoriaAnalise {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  icon: string;
  color: string;
  isDefault: boolean;
  archived: boolean;
}

/**
 * Soma de um mês, categoria e origem. `wallet`: Entradas/Saídas da carteira (Mês de referência);
 * `card`: compras no cartão pela fatura (mês de vencimento), estorno abatendo. Pagamento de fatura
 * e transferências não entram. `settledCents` é a parte efetivada (compra conta sempre).
 */
export interface ItemAnalise {
  month: string;
  kind: 'income' | 'expense';
  categoryId: string;
  source: 'wallet' | 'card';
  walletId: string | null;
  creditCardId: string | null;
  cents: number;
  settledCents: number;
}

/** Resposta de `GET /analysis/categories?from=AAAA-MM&to=AAAA-MM`. */
export interface AnaliseCategorias {
  from: string;
  to: string;
  today: string;
  categories: CategoriaAnalise[];
  items: ItemAnalise[];
}
