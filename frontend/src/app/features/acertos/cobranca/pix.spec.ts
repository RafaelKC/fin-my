import { crc16, normalizarChavePix, pixCompleto, pixCopiaECola } from './pix';

describe('Pix copia e cola (BR Code)', () => {
  it('reproduz o exemplo do manual do BR Code do Banco Central (sem valor)', () => {
    expect(
      pixCopiaECola({
        key: '123e4567-e12b-12d1-a456-426655440000',
        name: 'Fulano de Tal',
        city: 'BRASILIA',
      }),
    ).toBe(
      '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR' +
        '5913Fulano de Tal6008BRASILIA62070503***63041D3D',
    );
  });

  it('com valor, inclui o campo 54 e recalcula o CRC', () => {
    const codigo = pixCopiaECola(
      { key: 'bruna@exemplo.com', name: 'Lia', city: 'Curitiba' },
      14728,
    );
    expect(codigo).toContain('5406147.28');
    expect(codigo.slice(-4)).toBe(crc16(codigo.slice(0, -4)));
  });

  it('tira acentos e corta nome (25) e cidade (15)', () => {
    const codigo = pixCopiaECola({
      key: 'k',
      name: 'José da Conceição Albuquerque Neto',
      city: 'São José dos Campos',
    });
    expect(codigo).toContain('5925Jose da Conceicao Albuque');
    expect(codigo).toContain('6015Sao Jose dos Ca');
  });

  it('normaliza CPF/CNPJ e telefone; e-mail e chave aleatória ficam como estão', () => {
    expect(normalizarChavePix('123.456.789-09')).toBe('12345678909');
    expect(normalizarChavePix('12.345.678/0001-95')).toBe('12345678000195');
    expect(normalizarChavePix('+55 (41) 99999-0000')).toBe('+5541999990000');
    expect(normalizarChavePix(' Lia@Exemplo.com ')).toBe('Lia@Exemplo.com');
  });

  it('só é utilizável com chave, nome e cidade', () => {
    expect(pixCompleto({ key: 'k', name: 'n', city: 'c' })).toBe(true);
    expect(pixCompleto({ key: 'k', name: null, city: 'c' })).toBe(false);
    expect(pixCompleto(null)).toBe(false);
  });
});
