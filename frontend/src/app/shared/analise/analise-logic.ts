import { previousMonth } from '../../core/money';
import { AnaliseCategorias, CategoriaAnalise, ItemAnalise } from './analise.models';

export type TipoAnalise = 'expense' | 'income';
/** De onde vem o gasto: tudo, só compras no cartão ou só saídas das carteiras (débito). */
export type OrigemAnalise = 'todas' | 'cartao' | 'debito';
/** Previsto (tudo lançado) ou Realizado (só o efetivado). */
export type LeituraAnalise = 'planned' | 'actual';

export interface FiltroAnalise {
  tipo: TipoAnalise;
  origem: OrigemAnalise;
  leitura: LeituraAnalise;
  /** Meses `AAAA-MM` considerados; vazio = todos os da resposta. */
  meses: readonly string[];
}

export interface FatiaCategoria {
  categoria: CategoriaAnalise;
  cents: number;
  /** Parte do total, de 0 a 100 (só valores positivos entram no total). */
  pct: number;
}

/** Cor de reserva para a fatia "Outras" e categorias sem cor. */
export const COR_OUTRAS = '#9E9E9E';

export function valorDoItem(item: ItemAnalise, leitura: LeituraAnalise): number {
  return leitura === 'actual' ? item.settledCents : item.cents;
}

function daOrigem(item: ItemAnalise, origem: OrigemAnalise): boolean {
  if (origem === 'cartao') return item.source === 'card';
  if (origem === 'debito') return item.source === 'wallet';
  return true;
}

export function itensFiltrados(dados: AnaliseCategorias, filtro: FiltroAnalise): ItemAnalise[] {
  const meses = filtro.meses.length > 0 ? new Set(filtro.meses) : null;
  return dados.items.filter(
    (i) =>
      i.kind === filtro.tipo &&
      (filtro.tipo === 'income' || daOrigem(i, filtro.origem)) &&
      (meses === null || meses.has(i.month)),
  );
}

export function somar(itens: readonly ItemAnalise[], leitura: LeituraAnalise): number {
  return itens.reduce((total, i) => total + valorDoItem(i, leitura), 0);
}

/** Valor por categoria, do maior para o menor, sem as zeradas. */
export function porCategoria(dados: AnaliseCategorias, filtro: FiltroAnalise): FatiaCategoria[] {
  const somas = new Map<string, number>();
  for (const item of itensFiltrados(dados, filtro)) {
    somas.set(
      item.categoryId,
      (somas.get(item.categoryId) ?? 0) + valorDoItem(item, filtro.leitura),
    );
  }
  const categorias = new Map(dados.categories.map((c) => [c.id, c]));
  const positivos = [...somas.values()].filter((v) => v > 0).reduce((a, b) => a + b, 0);
  return [...somas.entries()]
    .filter(([, cents]) => cents !== 0)
    .map(([id, cents]) => ({
      categoria: categorias.get(id) ?? categoriaDesconhecida(id, filtro.tipo),
      cents,
      pct: positivos > 0 && cents > 0 ? (cents / positivos) * 100 : 0,
    }))
    .sort((a, b) => b.cents - a.cents || a.categoria.name.localeCompare(b.categoria.name));
}

function categoriaDesconhecida(id: string, tipo: TipoAnalise): CategoriaAnalise {
  return {
    id,
    name: '—',
    kind: tipo,
    icon: 'tag',
    color: COR_OUTRAS,
    isDefault: false,
    archived: true,
  };
}

/** Gasto no cartão e no débito (saídas das carteiras), no período e leitura do filtro. */
export function cartaoEDebito(
  dados: AnaliseCategorias,
  filtro: Omit<FiltroAnalise, 'tipo' | 'origem'>,
): { cartaoCents: number; debitoCents: number } {
  const base = { ...filtro, tipo: 'expense' as const };
  return {
    cartaoCents: somar(itensFiltrados(dados, { ...base, origem: 'cartao' }), filtro.leitura),
    debitoCents: somar(itensFiltrados(dados, { ...base, origem: 'debito' }), filtro.leitura),
  };
}

export interface SerieMensal {
  /** Chave da série: o id da categoria ou `outras`. */
  chave: string;
  nome: string;
  cor: string;
  /** Um valor por mês, na ordem de `meses`. */
  valores: number[];
}

/**
 * Valores por mês das `top` maiores categorias do período, mais "Outras" com o resto. Para o
 * gráfico de barras empilhadas do ano.
 */
export function seriesPorMes(
  dados: AnaliseCategorias,
  filtro: FiltroAnalise,
  meses: readonly string[],
  top = 5,
  rotuloOutras = 'Outras',
): SerieMensal[] {
  const ranking = porCategoria(dados, { ...filtro, meses }).filter((f) => f.cents > 0);
  const principais = ranking.slice(0, top).map((f) => f.categoria);
  const ids = new Set(principais.map((c) => c.id));
  const itens = itensFiltrados(dados, { ...filtro, meses });
  const somaDoMes = (mes: string, pertence: (id: string) => boolean): number =>
    itens
      .filter((i) => i.month === mes && pertence(i.categoryId))
      .reduce((t, i) => t + valorDoItem(i, filtro.leitura), 0);

  const series: SerieMensal[] = principais.map((c) => ({
    chave: c.id,
    nome: c.name,
    cor: c.color || COR_OUTRAS,
    valores: meses.map((m) => somaDoMes(m, (id) => id === c.id)),
  }));
  if (ranking.length > top) {
    series.push({
      chave: 'outras',
      nome: rotuloOutras,
      cor: COR_OUTRAS,
      valores: meses.map((m) => somaDoMes(m, (id) => !ids.has(id))),
    });
  }
  return series;
}

export interface Comparacao {
  categoria: CategoriaAnalise;
  atualCents: number;
  /** Média dos meses anteriores (os que existem na resposta). */
  mediaCents: number;
  diferencaCents: number;
  /** Variação em % sobre a média; `null` sem média. */
  variacaoPct: number | null;
}

/** Os `n` meses antes de `mes`, do mais antigo ao mais recente. */
export function mesesAnteriores(mes: string, n: number): string[] {
  const meses: string[] = [];
  let atual = mes;
  for (let i = 0; i < n; i++) {
    atual = previousMonth(atual);
    meses.unshift(atual);
  }
  return meses;
}

/**
 * Cada categoria do mês comparada à média dos `n` meses anteriores, das que mais cresceram
 * para as que mais caíram. Entram as categorias com valor no mês ou na média.
 */
export function compararComMedia(
  dados: AnaliseCategorias,
  filtro: Omit<FiltroAnalise, 'meses'>,
  mes: string,
  n = 3,
): Comparacao[] {
  const anteriores = mesesAnteriores(mes, n);
  const atuais = new Map(
    porCategoria(dados, { ...filtro, meses: [mes] }).map((f) => [f.categoria.id, f]),
  );
  const antes = new Map(
    porCategoria(dados, { ...filtro, meses: anteriores }).map((f) => [f.categoria.id, f]),
  );
  const ids = new Set([...atuais.keys(), ...antes.keys()]);
  return [...ids]
    .map((id) => {
      const categoria = (atuais.get(id) ?? antes.get(id))!.categoria;
      const atualCents = atuais.get(id)?.cents ?? 0;
      const mediaCents = Math.round((antes.get(id)?.cents ?? 0) / n);
      return {
        categoria,
        atualCents,
        mediaCents,
        diferencaCents: atualCents - mediaCents,
        variacaoPct: mediaCents > 0 ? ((atualCents - mediaCents) / mediaCents) * 100 : null,
      };
    })
    .sort(
      (a, b) =>
        b.diferencaCents - a.diferencaCents || a.categoria.name.localeCompare(b.categoria.name),
    );
}
