import {
  apagarCentavos,
  CENTAVOS_VAZIO,
  centavosDoEstado,
  EstadoCentavos,
  estadoDeCentavos,
  filtrarValor,
  teclaCentavos,
} from './amount-logic';

const VIRGULA = { decimal: ',', milhar: '.' };
const PONTO = { decimal: '.', milhar: ',' };
const CALC = { operadores: true, negativo: true };
const NUMERO = { operadores: false, negativo: false };

describe('filtrarValor', () => {
  it.each([
    ['22.00..m', '22.00'],
    ['12,,5', '12,5'],
    ['1,2,3', '1,23'],
    ['1.234.567,89', '1.234.567,89'],
    ['1.2345', '1.234'],
    [',5', '5'],
    ['abc', ''],
    ['R$ 45,90', '45,90'],
  ])('número no formato vírgula: %s → %s', (entrada, saida) => {
    expect(filtrarValor(entrada, VIRGULA, NUMERO)).toBe(saida);
  });

  it('formato ponto troca os papéis dos separadores', () => {
    expect(filtrarValor('1,234.56.7', PONTO, NUMERO)).toBe('1,234.567');
    expect(filtrarValor('22,00,,m', PONTO, NUMERO)).toBe('22,00');
  });

  it.each([
    ['29+73,2', '29+73,2'],
    ['(3+2)×2,5', '(3+2)*2,5'],
    ['2x3−1', '2*3-1'],
    ['2++3', '2+3'],
    ['2*-3', '2*3'],
    ['-(1+2)', '-(1+2)'],
    ['(-5)', '(-5)'],
    ['1)', '1'],
    ['2(3)', '23'],
    ['10 / 4 = ', '10/4'],
    ['=1100-500', '=1100-500'],
    ['1=2', '12'],
  ])('expressão: %s → %s', (entrada, saida) => {
    expect(filtrarValor(entrada, VIRGULA, CALC)).toBe(saida);
  });

  it('sem operadores: só um - no início quando aceita negativo', () => {
    expect(filtrarValor('-5-3+2', VIRGULA, { operadores: false, negativo: true })).toBe('-532');
    expect(filtrarValor('-5', VIRGULA, NUMERO)).toBe('5');
  });
});

describe('modo centavos', () => {
  const teclas = (texto: string, negativo = false, sep = VIRGULA): EstadoCentavos =>
    [...texto].reduce((e, c) => teclaCentavos(e, c, sep, negativo), CENTAVOS_VAZIO);

  it('dígitos entram pela direita, sem zeros à esquerda', () => {
    expect(centavosDoEstado(teclas('2'))).toBe(2);
    expect(centavosDoEstado(teclas('25'))).toBe(25);
    expect(centavosDoEstado(teclas('0250'))).toBe(250);
    expect(teclas('000')).toEqual(CENTAVOS_VAZIO);
  });

  it('o separador decimal faz os próximos dígitos irem para os centavos (máx. 2)', () => {
    expect(centavosDoEstado(teclas('45,9'))).toBe(4590);
    expect(centavosDoEstado(teclas('45,'))).toBe(4500);
    expect(centavosDoEstado(teclas('1.234,567'))).toBe(123456);
    expect(centavosDoEstado(teclas('1,234.5', false, PONTO))).toBe(123450);
  });

  it('não passa do valor máximo', () => {
    expect(centavosDoEstado(teclas('9999999999'))).toBe(999_999_999);
  });

  it('sinal só quando permitido; ⌫ tira o último caractere', () => {
    expect(centavosDoEstado(teclas('-12', true))).toBe(-12);
    expect(centavosDoEstado(teclas('-12'))).toBe(12);
    expect(centavosDoEstado(apagarCentavos(teclas('45,9')))).toBe(4500);
    expect(apagarCentavos(CENTAVOS_VAZIO)).toEqual(CENTAVOS_VAZIO);
  });

  it('estado a partir de centavos (edição)', () => {
    expect(estadoDeCentavos(4499)).toEqual({ bruto: '4499', negativo: false });
    expect(estadoDeCentavos(-9990)).toEqual({ bruto: '9990', negativo: true });
    expect(estadoDeCentavos(0)).toEqual(CENTAVOS_VAZIO);
  });
});
