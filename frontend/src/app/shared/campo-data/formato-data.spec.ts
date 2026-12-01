import { TestBed } from '@angular/core/testing';
import {
  dicaFormato,
  FormatoDataService,
  formatarData,
  interpretarData,
  mascararData,
} from './formato-data';
import { redefinirPreferenciasParaTeste } from '../../core/i18n/preferencias';

// O formato de data é estado global (preferências da pessoa): volta ao padrão a cada teste.
afterEach(() => redefinirPreferenciasParaTeste());

describe('formato de data', () => {
  it('formata ISO no formato escolhido', () => {
    expect(formatarData('2026-03-05', 'dd/MM/yyyy')).toBe('05/03/2026');
    expect(formatarData('2026-03-05', 'MM/dd/yyyy')).toBe('03/05/2026');
    expect(formatarData('2026-03-05', 'yyyy-MM-dd')).toBe('2026-03-05');
    expect(formatarData('', 'dd/MM/yyyy')).toBe('');
    expect(formatarData(null, 'dd/MM/yyyy')).toBe('');
    expect(formatarData('05/03/2026', 'dd/MM/yyyy')).toBe('');
  });

  it('interpreta dd/mm/aaaa com variações e ISO colada', () => {
    expect(interpretarData('05/03/2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(interpretarData('5/3/2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(interpretarData('5-3-26', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(interpretarData('05.03.2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(interpretarData('05032026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(interpretarData(' 2026-03-05 ', 'dd/MM/yyyy')).toBe('2026-03-05');
  });

  it('respeita a ordem do formato', () => {
    expect(interpretarData('03/05/2026', 'MM/dd/yyyy')).toBe('2026-03-05');
    expect(interpretarData('03/05/2026', 'dd/MM/yyyy')).toBe('2026-05-03');
  });

  it('recusa datas incompletas ou inexistentes', () => {
    for (const texto of [
      '',
      '05/03',
      '05/03/20261',
      '31/02/2026',
      '00/01/2026',
      '10/13/2026',
      'ab/cd/efgh',
      '2026-02-30',
    ]) {
      expect(interpretarData(texto, 'dd/MM/yyyy'), texto).toBeNull();
    }
    expect(interpretarData('29/02/2028', 'dd/MM/yyyy')).toBe('2028-02-29');
    expect(interpretarData('29/02/2027', 'dd/MM/yyyy')).toBeNull();
  });

  it('mascara enquanto digita', () => {
    expect(mascararData('0', 'dd/MM/yyyy')).toBe('0');
    expect(mascararData('05', 'dd/MM/yyyy')).toBe('05');
    expect(mascararData('053', 'dd/MM/yyyy')).toBe('05/3');
    expect(mascararData('05/03', 'dd/MM/yyyy')).toBe('05/03');
    expect(mascararData('0503202', 'dd/MM/yyyy')).toBe('05/03/202');
    expect(mascararData('05032026999', 'dd/MM/yyyy')).toBe('05/03/2026');
    expect(mascararData('2026-03-05', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(mascararData('20260305', 'yyyy-MM-dd')).toBe('2026-03-05');
    expect(mascararData('9/3/26', 'dd/MM/yyyy')).toBe('9/3/26');
    expect(mascararData('05/', 'dd/MM/yyyy')).toBe('05/');
    expect(mascararData('5-3.2026', 'dd/MM/yyyy')).toBe('5/3/2026');
    expect(mascararData('/ab', 'dd/MM/yyyy')).toBe('');
  });

  it('dá a dica do formato em português', () => {
    expect(dicaFormato('dd/MM/yyyy')).toBe('dd/mm/aaaa');
    expect(dicaFormato('MM/dd/yyyy')).toBe('mm/dd/aaaa');
  });

  it('o serviço começa em dd/MM/yyyy e pode mudar', () => {
    const servico = TestBed.inject(FormatoDataService);
    expect(servico.formato()).toBe('dd/MM/yyyy');
    servico.definir('MM/dd/yyyy');
    expect(servico.formato()).toBe('MM/dd/yyyy');
  });
});
