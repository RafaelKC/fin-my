import {
  FiltrosMes,
  NomesFiltro,
  SEM_FILTROS,
  alternarId,
  chipsAtivos,
  contarFiltros,
  semChip,
} from './filtros-mes-logic';

const nomes: NomesFiltro = {
  carteira: (id) => (id === 'w1' ? { nome: 'Azul', cor: '#00f' } : undefined),
  tag: (id) => (id === 't1' ? { nome: 'Bruna', cor: '#f0f' } : undefined),
  categoria: (id) => (id === 'c1' ? { nome: 'Mercado', cor: '#0f0' } : undefined),
  tipo: (id) => (id === 'income' ? 'Entradas' : undefined),
};

const cheios: FiltrosMes = {
  carteiras: ['w1', 'w-sumiu'],
  situacao: 'planned',
  tipo: 'income',
  tags: ['t1'],
  categorias: ['c1'],
};

describe('filtros-mes-logic', () => {
  it('conta cada item ligado; o tipo só conta onde vale', () => {
    expect(contarFiltros(SEM_FILTROS)).toBe(0);
    expect(contarFiltros(cheios)).toBe(6);
    expect(contarFiltros(cheios, false)).toBe(5);
  });

  it('monta os chips na ordem do painel, com rótulo genérico para o que não se conhece', () => {
    expect(chipsAtivos(cheios, nomes).map((c) => `${c.grupo}:${c.rotulo}`)).toEqual([
      'carteira:Azul',
      'carteira:Carteira',
      'situacao:Previstas',
      'tipo:Entradas',
      'categoria:Mercado',
      'tag:Bruna',
    ]);
    expect(chipsAtivos(cheios, nomes, false).some((c) => c.grupo === 'tipo')).toBe(false);
    expect(chipsAtivos(cheios, nomes)[0].cor).toBe('#00f');
  });

  it('remover um chip tira só aquele filtro', () => {
    for (const chip of chipsAtivos(cheios, nomes)) {
      const depois = semChip(cheios, chip);
      expect(contarFiltros(depois)).toBe(5);
      expect(chipsAtivos(depois, nomes)).not.toContainEqual(chip);
    }
  });

  it('alterna ids', () => {
    expect(alternarId(['a'], 'b')).toEqual(['a', 'b']);
    expect(alternarId(['a', 'b'], 'a')).toEqual(['b']);
  });
});
