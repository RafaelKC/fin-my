/**
 * Imagem (PNG) do extrato da cobrança, desenhada direto no canvas, sem captura de tela: nome da pessoa, gastos por
 * mês, total e, com Pix, o QR Code com o valor. Os textos chegam prontos (já traduzidos e formatados).
 */
import qrcode from 'qrcode-generator';

export interface LinhaExtrato {
  descricao: string;
  data: string;
  valor: string;
  /** Crédito (estorno) aparece em verde. */
  credito: boolean;
}

export interface DadosExtrato {
  rotulo: string;
  pessoa: string;
  cor: string;
  periodo: string;
  grupos: { titulo: string; subtotal: string; linhas: LinhaExtrato[] }[];
  rotuloTotal: string;
  total: string;
  pix: { codigo: string; titulo: string; instrucao: string; recebedor: string } | null;
  rodape: string;
}

const LARGURA = 1080;
const MARGEM = 72;
const FONTE = "'Inter Variable', 'Plus Jakarta Sans Variable', system-ui, sans-serif";
const MARCA = "'Plus Jakarta Sans Variable', 'Inter Variable', system-ui, sans-serif";
const TINTA = '#111827';
const SUAVE = '#6B7280';
const LINHA = '#E5E7EB';
const FUNDO_TOTAL = '#F3F4F6';
const VERDE = '#15803D';

const ALTURA_CABECALHO = 300;
const ALTURA_TITULO_GRUPO = 76;
const ALTURA_LINHA = 96;
const ALTURA_TOTAL = 150;
const LADO_QR = 440;
const ALTURA_PIX = LADO_QR + 230;
const ALTURA_RODAPE = 110;

/** Altura da imagem para esses dados (cabeçalho, grupos, total, Pix e rodapé). */
export function alturaExtrato(dados: DadosExtrato): number {
  const linhas = dados.grupos.reduce((n, g) => n + g.linhas.length, 0);
  return (
    ALTURA_CABECALHO +
    dados.grupos.length * ALTURA_TITULO_GRUPO +
    linhas * ALTURA_LINHA +
    32 +
    ALTURA_TOTAL +
    (dados.pix ? ALTURA_PIX : 0) +
    ALTURA_RODAPE
  );
}

/** Corta o texto com "…" para caber em `largura`. */
function caber(ctx: CanvasRenderingContext2D, texto: string, largura: number): string {
  if (ctx.measureText(texto).width <= largura) return texto;
  let fim = texto.length;
  while (fim > 0 && ctx.measureText(texto.slice(0, fim) + '…').width > largura) fim--;
  return texto.slice(0, fim).trimEnd() + '…';
}

function retanguloArredondado(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  l: number,
  a: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + l, y, x + l, y + a, r);
  ctx.arcTo(x + l, y + a, x, y + a, r);
  ctx.arcTo(x, y + a, x, y, r);
  ctx.arcTo(x, y, x + l, y, r);
  ctx.closePath();
}

function desenharQr(
  ctx: CanvasRenderingContext2D,
  codigo: string,
  x: number,
  y: number,
  lado: number,
): void {
  const qr = qrcode(0, 'M');
  qr.addData(codigo, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const borda = 4;
  const celula = Math.floor(lado / (n + borda * 2));
  const tamanho = celula * (n + borda * 2);
  const x0 = x + Math.floor((lado - tamanho) / 2);
  const y0 = y + Math.floor((lado - tamanho) / 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x0, y0, tamanho, tamanho);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c))
        ctx.fillRect(x0 + (c + borda) * celula, y0 + (r + borda) * celula, celula, celula);
    }
  }
}

/** Desenha o extrato num canvas novo e devolve o PNG. */
export async function desenharExtrato(dados: DadosExtrato): Promise<Blob> {
  // As fontes do app podem ainda não ter sido usadas na página: sem isso o canvas cai na fonte do sistema.
  await Promise.all(
    [`700 40px ${MARCA}`, `400 32px ${FONTE}`, `600 32px ${FONTE}`].map((f) =>
      document.fonts?.load(f).catch(() => undefined),
    ),
  );

  const canvas = document.createElement('canvas');
  canvas.width = LARGURA;
  canvas.height = alturaExtrato(dados);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');

  const direita = LARGURA - MARGEM;
  const util = direita - MARGEM;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = dados.cor;
  ctx.fillRect(0, 0, LARGURA, 16);

  // Cabeçalho: avatar com a inicial, rótulo, nome e período.
  ctx.textBaseline = 'alphabetic';
  const avatar = 120;
  ctx.fillStyle = dados.cor;
  ctx.beginPath();
  ctx.arc(MARGEM + avatar / 2, 96 + avatar / 2, avatar / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 56px ${MARCA}`;
  ctx.textAlign = 'center';
  ctx.fillText(dados.pessoa.charAt(0).toUpperCase(), MARGEM + avatar / 2, 96 + avatar / 2 + 20);

  ctx.textAlign = 'left';
  const xTexto = MARGEM + avatar + 32;
  ctx.fillStyle = SUAVE;
  ctx.font = `600 30px ${FONTE}`;
  ctx.fillText(dados.rotulo.toUpperCase(), xTexto, 128);
  ctx.fillStyle = TINTA;
  ctx.font = `700 60px ${MARCA}`;
  ctx.fillText(caber(ctx, dados.pessoa, direita - xTexto), xTexto, 194);
  ctx.fillStyle = SUAVE;
  ctx.font = `400 32px ${FONTE}`;
  ctx.fillText(dados.periodo, MARGEM, 276);

  let y = ALTURA_CABECALHO;
  for (const grupo of dados.grupos) {
    ctx.fillStyle = TINTA;
    ctx.font = `600 34px ${FONTE}`;
    ctx.textAlign = 'left';
    ctx.fillText(grupo.titulo, MARGEM, y + 50);
    ctx.fillStyle = SUAVE;
    ctx.font = `400 30px ${FONTE}`;
    ctx.textAlign = 'right';
    ctx.fillText(grupo.subtotal, direita, y + 50);
    y += ALTURA_TITULO_GRUPO;

    for (const linha of grupo.linhas) {
      ctx.strokeStyle = LINHA;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(MARGEM, y);
      ctx.lineTo(direita, y);
      ctx.stroke();

      ctx.font = `600 34px ${FONTE}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = linha.credito ? VERDE : TINTA;
      ctx.fillText(linha.valor, direita, y + 58);
      const larguraValor = ctx.measureText(linha.valor).width;

      ctx.textAlign = 'left';
      ctx.fillStyle = TINTA;
      ctx.font = `400 34px ${FONTE}`;
      ctx.fillText(caber(ctx, linha.descricao, util - larguraValor - 32), MARGEM, y + 44);
      ctx.fillStyle = SUAVE;
      ctx.font = `400 26px ${FONTE}`;
      ctx.fillText(linha.data, MARGEM, y + 80);
      y += ALTURA_LINHA;
    }
  }

  // Total.
  y += 32;
  ctx.fillStyle = FUNDO_TOTAL;
  retanguloArredondado(ctx, MARGEM, y, util, ALTURA_TOTAL - 30, 24);
  ctx.fill();
  ctx.fillStyle = TINTA;
  ctx.textAlign = 'left';
  ctx.font = `600 36px ${FONTE}`;
  ctx.fillText(dados.rotuloTotal, MARGEM + 36, y + 72);
  ctx.textAlign = 'right';
  ctx.font = `700 56px ${MARCA}`;
  ctx.fillText(dados.total, direita - 36, y + 80);
  y += ALTURA_TOTAL;

  // Pix: QR Code com o valor, para pagar apontando a câmera.
  if (dados.pix) {
    ctx.textAlign = 'center';
    ctx.fillStyle = TINTA;
    ctx.font = `700 40px ${MARCA}`;
    ctx.fillText(dados.pix.titulo, LARGURA / 2, y + 56);
    desenharQr(ctx, dados.pix.codigo, (LARGURA - LADO_QR) / 2, y + 84, LADO_QR);
    ctx.fillStyle = SUAVE;
    ctx.font = `400 28px ${FONTE}`;
    ctx.fillText(caber(ctx, dados.pix.instrucao, util), LARGURA / 2, y + LADO_QR + 132);
    ctx.fillStyle = TINTA;
    ctx.font = `600 30px ${FONTE}`;
    ctx.fillText(caber(ctx, dados.pix.recebedor, util), LARGURA / 2, y + LADO_QR + 178);
    y += ALTURA_PIX;
  }

  ctx.strokeStyle = LINHA;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(MARGEM, y + 20);
  ctx.lineTo(direita, y + 20);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = SUAVE;
  ctx.font = `400 26px ${FONTE}`;
  ctx.fillText(dados.rodape, LARGURA / 2, y + 72);

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png'),
  );
}
