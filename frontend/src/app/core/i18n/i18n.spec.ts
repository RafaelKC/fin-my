import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { formatBrl, monthLabel, monthShortLabel, parseTypedValue } from '../money';
import {
  centavosParaTexto,
  diaDaSemana,
  formatarDataCompleta,
  formatarDiaMes,
  formatarMesAno,
  nomeDoMesNaFrase,
  paraExpressaoCanonica,
} from './formatos';
import {
  CHAVE_CACHE_PREFERENCIAS,
  aplicarPreferencias,
  normalizarPreferencias,
  preferencias,
  redefinirPreferenciasParaTeste,
} from './preferencias';
import { interpolar, t } from './traducao';
import { converterValores, valorInterceptor } from './valor.interceptor';

afterEach(() => redefinirPreferenciasParaTeste());

describe('preferências de exibição', () => {
  it('padrão é pt-BR, dd/MM/yyyy e vírgula; valores desconhecidos caem no padrão', () => {
    expect(preferencias()).toEqual({
      language: 'pt-BR',
      dateFormat: 'dd/MM/yyyy',
      decimalSeparator: 'comma',
    });
    expect(
      normalizarPreferencias({ language: 'es', dateFormat: 'x', decimalSeparator: 'dot' }),
    ).toEqual({ language: 'pt-BR', dateFormat: 'dd/MM/yyyy', decimalSeparator: 'dot' });
    expect(normalizarPreferencias(null).language).toBe('pt-BR');
  });

  it('aplicar guarda no cache local e diz se mudou', () => {
    expect(aplicarPreferencias({ language: 'en' })).toBe(true);
    expect(aplicarPreferencias({ language: 'en' })).toBe(false);
    expect(JSON.parse(localStorage.getItem(CHAVE_CACHE_PREFERENCIAS)!).language).toBe('en');
    localStorage.removeItem(CHAVE_CACHE_PREFERENCIAS);
  });
});

describe('t()', () => {
  it('em pt-BR devolve o próprio texto; em inglês usa o dicionário e cai no pt sem tradução', () => {
    expect(t('Salvar')).toBe('Salvar');
    redefinirPreferenciasParaTeste({ language: 'en' });
    expect(t('Salvar')).toBe('Save');
    expect(t('Texto sem tradução')).toBe('Texto sem tradução');
  });

  it('troca {parâmetros}', () => {
    expect(t('Mínimo de {n} caracteres.', { n: 8 })).toBe('Mínimo de 8 caracteres.');
    redefinirPreferenciasParaTeste({ language: 'en' });
    expect(t('Mínimo de {n} caracteres.', { n: 8 })).toBe('At least 8 characters.');
    expect(interpolar('{a} e {b}', { a: 1 })).toBe('1 e {b}');
  });
});

describe('formatação', () => {
  it('reais com vírgula (padrão) e com ponto', () => {
    expect(formatBrl(123456789)).toBe('R$ 1.234.567,89');
    expect(formatBrl(-5)).toBe('-R$ 0,05');
    redefinirPreferenciasParaTeste({ decimalSeparator: 'dot' });
    expect(formatBrl(123456789)).toBe('R$ 1,234,567.89');
    expect(formatBrl(-5)).toBe('-R$ 0.05');
  });

  it('datas nos três formatos', () => {
    expect(formatarDataCompleta('2026-03-25')).toBe('25/03/2026');
    expect(formatarDiaMes('2026-03-25')).toBe('25/03');
    expect(formatarMesAno('2026-03')).toBe('03/2026');
    redefinirPreferenciasParaTeste({ dateFormat: 'MM/dd/yyyy' });
    expect(formatarDataCompleta('2026-03-25')).toBe('03/25/2026');
    expect(formatarDiaMes('2026-03-25')).toBe('03/25');
    redefinirPreferenciasParaTeste({ dateFormat: 'yyyy-MM-dd' });
    expect(formatarDataCompleta('2026-03-25')).toBe('2026-03-25');
    expect(formatarDiaMes('2026-03-25')).toBe('03-25');
    expect(formatarMesAno('2026-03')).toBe('2026-03');
  });

  it('meses e dias da semana em pt e en', () => {
    expect(monthLabel('2026-03')).toBe('Março de 2026');
    expect(monthShortLabel('2026-02')).toBe('FEV/26');
    expect(nomeDoMesNaFrase('2026-03')).toBe('março');
    expect(diaDaSemana('2026-03-05')).toBe('Qui');
    redefinirPreferenciasParaTeste({ language: 'en' });
    expect(monthLabel('2026-03')).toBe('March 2026');
    expect(monthShortLabel('2026-02')).toBe('FEB/26');
    expect(nomeDoMesNaFrase('2026-03')).toBe('March');
    expect(diaDaSemana('2026-03-05')).toBe('Thu');
  });
});

describe('valores digitados com ponto decimal', () => {
  it('a forma canônica troca vírgula e ponto só no formato com ponto', () => {
    expect(paraExpressaoCanonica('1.234,56')).toBe('1.234,56');
    redefinirPreferenciasParaTeste({ decimalSeparator: 'dot' });
    expect(paraExpressaoCanonica('1,234.56')).toBe('1.234,56');
    expect(paraExpressaoCanonica('29+73.2')).toBe('29+73,2');
    expect(centavosParaTexto(-9990)).toBe('-99.90');
  });

  it('o parser de texto digitado respeita o separador', () => {
    expect(parseTypedValue('1.000')).toEqual({ ok: true, cents: 100000 });
    redefinirPreferenciasParaTeste({ decimalSeparator: 'dot' });
    expect(parseTypedValue('1,000')).toEqual({ ok: true, cents: 100000 });
    expect(parseTypedValue('1,234.56')).toEqual({ ok: true, cents: 123456 });
    expect(parseTypedValue('29+73.2')).toEqual({ ok: true, cents: 10220 });
  });

  it('o interceptor converte amount, initialBalance e limit (em qualquer nível) só com ponto', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([valorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    const http = TestBed.inject(HttpClient);
    const ctrl = TestBed.inject(HttpTestingController);

    http.post('/api/v1/entries', { amount: '1,234.5', description: 'a.b,c' }).subscribe();
    expect(ctrl.expectOne('/api/v1/entries').request.body.amount).toBe('1,234.5');

    redefinirPreferenciasParaTeste({ decimalSeparator: 'dot' });
    http
      .post('/api/v1/entries', {
        amount: '1,234.5',
        description: 'a.b,c',
        parts: [{ amount: '10.5' }],
      })
      .subscribe();
    const body = ctrl.expectOne('/api/v1/entries').request.body;
    expect(body).toEqual({ amount: '1.234,5', description: 'a.b,c', parts: [{ amount: '10,5' }] });
    expect(converterValores({ initialBalance: '-5.00', limit: '3,000.00' })).toEqual({
      initialBalance: '-5,00',
      limit: '3.000,00',
    });
    ctrl.verify();
  });
});
