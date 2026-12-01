import { PlanningCell } from './planning.models';
import { faturaAzul, grade2027, linha, totais } from './testing';
import {
  LinhaTabela,
  anoVazio,
  itensDoMes,
  nomeDoMes,
  resumoDosMeses,
  textoInicial,
  valorDaCelula,
  aplicarLinha,
  chaveDaLinha,
  linhaVazia,
  mesclar,
  mesesDoAno,
  primeiroMesComValor,
  valorMaisFrequente,
  vizinha,
} from './planejamento-logic';

const celula = (month: string, cents: number): PlanningCell => ({
  month,
  plannedCents: cents,
  itemCount: cents > 0 ? 1 : 0,
  allSettled: false,
  editable: true,
});

describe('planejamento-logic', () => {
  it('monta a chave como o servidor: tipo + descrição sem acento e em minúsculas', () => {
    expect(chaveDaLinha('income', '  13º Salário ')).toBe('income:13º salario');
    expect(chaveDaLinha('expense', 'NATAL')).toBe('expense:natal');
  });

  it('lista os 12 meses do ano', () => {
    const meses = mesesDoAno(2027);
    expect(meses).toHaveLength(12);
    expect(meses[0]).toBe('2027-01');
    expect(meses[11]).toBe('2027-12');
  });

  it('valor mais frequente: o que mais se repete; empate fica com o maior', () => {
    const cells = [
      celula('2027-01', 4499),
      celula('2027-02', 4499),
      celula('2027-03', 5099),
      celula('2027-04', 0),
    ];
    expect(valorMaisFrequente(cells)).toBe(4499);
    expect(valorMaisFrequente([celula('2027-01', 100), celula('2027-02', 300)])).toBe(300);
    expect(valorMaisFrequente([celula('2027-01', 0)])).toBe(0);
  });

  it('primeiro mês com valor', () => {
    expect(primeiroMesComValor([celula('2027-01', 0), celula('2027-02', 10)])).toBe('2027-02');
    expect(primeiroMesComValor([celula('2027-01', 0)])).toBeNull();
  });

  describe('aplicarLinha e mesclar', () => {
    const natal = linhaVazia(2027, 'expense', 'Natal', null, 1);
    const tim = linhaVazia(2027, 'expense', 'Tim', null, 10);
    natal.cells[11] = celula('2027-12', 120000);
    tim.cells[2] = celula('2027-03', 4499);

    it('insere e troca a linha devolvida pelo servidor', () => {
      const lista = aplicarLinha([tim], natal);
      expect(lista.map((l) => l.description).sort()).toEqual(['Natal', 'Tim']);
      const trocada = { ...tim, description: 'TIM' };
      expect(aplicarLinha(lista, trocada).map((l) => l.description)).toContain('TIM');
      expect(aplicarLinha(lista, trocada)).toHaveLength(2);
    });

    it('linha sem lançamentos sai da lista do servidor', () => {
      const vazia = linhaVazia(2027, 'expense', 'Tim', null, 10);
      expect(aplicarLinha([tim, natal], vazia)).toEqual([natal]);
    });

    it('mescla as novas ainda vazias em ordem alfabética, sem duplicar', () => {
      const bolo = linhaVazia(2027, 'expense', 'Bolo', null, 1);
      expect(mesclar([tim, natal], [bolo]).map((l) => l.description)).toEqual([
        'Bolo',
        'Natal',
        'Tim',
      ]);
      expect(mesclar([tim], [linhaVazia(2027, 'expense', 'tim', null, 1)])).toEqual([tim]);
    });
  });

  describe('vizinha', () => {
    const linhas = ['a', 'b'];
    const meses = ['2027-01', '2027-02'];

    it('Enter desce na mesma coluna; no fim da grade sai', () => {
      expect(vizinha(linhas, meses, { linha: 'a', mes: '2027-02' }, 'baixo')).toEqual({
        linha: 'b',
        mes: '2027-02',
      });
      expect(vizinha(linhas, meses, { linha: 'b', mes: '2027-02' }, 'baixo')).toBeNull();
    });

    it('Tab vai para a direita e quebra para a próxima linha', () => {
      expect(vizinha(linhas, meses, { linha: 'a', mes: '2027-01' }, 'direita')).toEqual({
        linha: 'a',
        mes: '2027-02',
      });
      expect(vizinha(linhas, meses, { linha: 'a', mes: '2027-02' }, 'direita')).toEqual({
        linha: 'b',
        mes: '2027-01',
      });
      expect(vizinha(linhas, meses, { linha: 'b', mes: '2027-02' }, 'direita')).toBeNull();
    });

    it('Shift+Tab e seta para cima fazem o caminho inverso', () => {
      expect(vizinha(linhas, meses, { linha: 'b', mes: '2027-01' }, 'esquerda')).toEqual({
        linha: 'a',
        mes: '2027-02',
      });
      expect(vizinha(linhas, meses, { linha: 'a', mes: '2027-01' }, 'esquerda')).toBeNull();
      expect(vizinha(linhas, meses, { linha: 'b', mes: '2027-01' }, 'cima')).toEqual({
        linha: 'a',
        mes: '2027-01',
      });
    });
  });

  describe('apresentação (011)', () => {
    it('resumo dos meses: planejado dos totais, realizado só até o mês de hoje (RD-003)', () => {
      const realizado = ['2027-02', '2027-03', '2027-04'].map((month) => ({
        month,
        actual: { incomeCents: 400000, expenseCents: 125000 },
      }));
      const r = resumoDosMeses(totais(), realizado, '2027-03-20');
      expect(r).toHaveLength(12);
      expect(r[0]).toMatchObject({
        mes: '2027-01',
        nome: 'Janeiro',
        fase: 'passado',
        entradasPrevistas: 500000,
        saidasPrevistas: 200000,
        resultadoPrevisto: 300000,
        saldoFinalPrevisto: 100000,
        entradasRealizadas: null,
      });
      expect(r[1]).toMatchObject({ fase: 'passado', entradasRealizadas: 400000 });
      expect(r[2]).toMatchObject({ fase: 'atual', saidasRealizadas: 125000 });
      // abril é futuro: o realizado do Painel (se houver) não aparece
      expect(r[3]).toMatchObject({ fase: 'futuro', entradasRealizadas: null });
    });

    it('resumo dos meses sem o Painel mostra só o planejado', () => {
      const r = resumoDosMeses(totais(), null, '2027-03-20');
      expect(r.every((m) => m.entradasRealizadas === null && m.saidasRealizadas === null)).toBe(
        true,
      );
    });

    it('itens do mês: separa os que têm valor (lançamento ou estimativa) dos vazios (RD-004)', () => {
      const linhas: LinhaTabela[] = [
        linha('expense', 'Natal', { 11: 80000 }),
        linha('expense', 'Tim', { 3: 4499 }),
      ].map((l) => ({
        id: l.key,
        tipo: l.kind,
        rotulo: l.description,
        arquivada: false,
        nova: false,
        cells: l.cells,
        entrada: l,
      }));
      const f = faturaAzul({ 3: 80000 });
      linhas.push({
        id: 'invoice:c-azul',
        tipo: 'invoice',
        rotulo: 'Azul',
        arquivada: false,
        nova: false,
        cells: f.cells,
        fatura: f,
      });
      const marco = itensDoMes(linhas, '2027-03');
      expect(marco.comValor.map((l) => l.rotulo)).toEqual(['Tim', 'Azul']);
      expect(marco.semValor.map((l) => l.rotulo)).toEqual(['Natal']);
      // fatura só com o total lançado (sem estimativa) não conta como planejada
      expect(itensDoMes(linhas, '2027-05').comValor).toEqual([]);
      // item novo ainda vazio fica visível para receber valor
      linhas[0] = { ...linhas[0], nova: true };
      expect(itensDoMes(linhas, '2027-05').comValor.map((l) => l.rotulo)).toEqual(['Natal']);
    });

    it('ano vazio: sem itens nem estimativas (RD-009)', () => {
      expect(anoVazio(grade2027())).toBe(false);
      const vazio = {
        ...grade2027(),
        incomeRows: [],
        expenseRows: [],
        invoiceRows: [faturaAzul()],
      };
      expect(anoVazio(vazio)).toBe(true);
      expect(anoVazio({ ...vazio, invoiceRows: [faturaAzul({ 5: 80000 })] })).toBe(false);
    });

    it('valor e texto inicial da célula: lançamento, vazia e estimativa', () => {
      expect(valorDaCelula(celula('2027-01', 4499))).toBe(4499);
      expect(valorDaCelula(celula('2027-01', 0))).toBeNull();
      expect(textoInicial(celula('2027-01', 120000))).toBe('1200,00');
      expect(textoInicial(celula('2027-01', 0))).toBe('');
      const est = faturaAzul({ 5: 80000 }).cells[4];
      expect(valorDaCelula(est)).toBe(80000);
      expect(textoInicial(est)).toBe('800,00');
      const semEst = faturaAzul().cells[0];
      expect(textoInicial(semEst)).toBe('');
      expect(nomeDoMes('2027-12')).toBe('Dezembro');
    });
  });
});
