/**
 * "Pix copia e cola" (BR Code estático do Banco Central, padrão EMV) com o valor da cobrança. É texto puro: o QR Code
 * da imagem e o código colado na conversa são o mesmo payload. Nada passa por banco ou API.
 */

/** Dados do Pix de quem cobra (`GET /me/pix`); chave nula = sem Pix. */
export interface PixConfig {
  key: string | null;
  name: string | null;
  city: string | null;
}

/** Pix utilizável: chave, nome e cidade preenchidos. */
export function pixCompleto(
  pix: PixConfig | null,
): pix is { key: string; name: string; city: string } {
  return !!pix?.key && !!pix.name && !!pix.city;
}

/**
 * Chave como o BR Code espera: CPF/CNPJ só com dígitos ("123.456.789-09" → "12345678909"), telefone com "+" e
 * dígitos ("+55 (41) 99999-0000" → "+5541999990000"); e-mail e chave aleatória ficam como estão, sem espaços.
 */
export function normalizarChavePix(chave: string): string {
  const limpa = chave.trim();
  if (/^\+[\d\s().-]+$/.test(limpa)) return '+' + limpa.replace(/\D/g, '');
  if (/^[\d\s./-]+$/.test(limpa)) return limpa.replace(/\D/g, '');
  return limpa.replace(/\s/g, '');
}

/** Nome e cidade só em ASCII imprimível (sem acentos), cortados no limite do BR Code. */
function ascii(texto: string, max: number): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, max);
}

function campo(id: string, valor: string): string {
  return id + String(valor.length).padStart(2, '0') + valor;
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), em 4 dígitos hexadecimais maiúsculos. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (let i = 0; i < texto.length; i++) {
    crc ^= texto.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Payload do Pix copia e cola. Com `valorCentavos` > 0 o valor já vem preenchido para quem paga; sem valor, a pessoa
 * digita no banco. O identificador da transação é "***" (Pix estático, sem conciliação).
 */
export function pixCopiaECola(
  pix: { key: string; name: string; city: string },
  valorCentavos?: number,
): string {
  const contaPix = campo('00', 'br.gov.bcb.pix') + campo('01', normalizarChavePix(pix.key));
  let payload =
    campo('00', '01') +
    campo('26', contaPix) +
    campo('52', '0000') +
    campo('53', '986') +
    (valorCentavos !== undefined && valorCentavos > 0
      ? campo('54', (valorCentavos / 100).toFixed(2))
      : '') +
    campo('58', 'BR') +
    campo('59', ascii(pix.name, 25)) +
    campo('60', ascii(pix.city, 15)) +
    campo('62', campo('05', '***'));
  payload += '6304';
  return payload + crc16(payload);
}
