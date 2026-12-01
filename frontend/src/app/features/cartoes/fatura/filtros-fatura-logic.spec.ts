import { convertToParamMap } from '@angular/router';
import {
  SEM_FILTROS_FATURA,
  chipsFatura,
  contarFiltrosFatura,
  filtroDaApi,
  lerFiltrosFatura,
  queryFatura,
  semChipFatura,
} from './filtros-fatura-logic';

describe('filtros da fatura', () => {
  const nomes = {
    tag: (id: string) => (id === 't1' ? { nome: 'Bruna', cor: '#f00' } : undefined),
    categoria: (id: string) => (id === 'c1' ? { nome: 'Mercado' } : undefined),
  };

  it('lê a query string, ignora valores desconhecidos e volta para ela', () => {
    const f = lerFiltrosFatura(
      convertToParamMap({ tags: 't1,t1,', categorias: 'c1', conferida: 'sim', compra: 'x' }),
    );
    expect(f).toEqual({ tags: ['t1'], categorias: ['c1'], conferida: 'sim', compra: null });
    expect(queryFatura(f)).toEqual({
      tags: 't1',
      categorias: 'c1',
      conferida: 'sim',
      compra: null,
    });
    expect(queryFatura(SEM_FILTROS_FATURA)).toEqual({
      tags: null,
      categorias: null,
      conferida: null,
      compra: null,
    });
  });

  it('monta o filtro da API', () => {
    expect(
      filtroDaApi({ tags: ['t1'], categorias: [], conferida: 'nao', compra: 'avista' }),
    ).toEqual({ tagIds: ['t1'], categoryIds: [], reconciled: false, installment: false });
    expect(filtroDaApi(SEM_FILTROS_FATURA)).toEqual({
      tagIds: [],
      categoryIds: [],
      reconciled: null,
      installment: null,
    });
  });

  it('conta, gera chips com nomes e remove um chip', () => {
    const f = {
      tags: ['t1', 't9'],
      categorias: ['c1'],
      conferida: null,
      compra: 'parcelada' as const,
    };
    expect(contarFiltrosFatura(f)).toBe(4);
    const chips = chipsFatura(f, nomes);
    expect(chips.map((c) => c.rotulo)).toEqual(['Parceladas', 'Mercado', 'Bruna', 'Tag']);
    expect(semChipFatura(f, chips[0])).toEqual({ ...f, compra: null });
    expect(semChipFatura(f, chips[2]).tags).toEqual(['t9']);
    expect(semChipFatura(f, chips[1]).categorias).toEqual([]);
  });
});
