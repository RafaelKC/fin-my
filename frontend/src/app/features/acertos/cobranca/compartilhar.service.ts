import { Injectable, InjectionToken, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

/** Plugin nativo do app Android (`ShareImagePlugin`): imagem + texto num só compartilhar. */
export interface ShareImagePlugin {
  share(options: {
    base64: string;
    fileName: string;
    text?: string;
    title?: string;
  }): Promise<void>;
}

/** O plugin quando o front roda no app Android com ele instalado; `null` no navegador e em APK antigo. */
export const SHARE_IMAGE = new InjectionToken<ShareImagePlugin | null>('SHARE_IMAGE', {
  providedIn: 'root',
  factory: () =>
    Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ShareImage')
      ? registerPlugin<ShareImagePlugin>('ShareImage')
      : null,
});

/**
 * Como o extrato saiu: pelo compartilhar do aparelho, ou baixado (com o texto copiado) onde não há compartilhar de
 * arquivos; `cancelado` quando a pessoa fechou o compartilhar.
 */
export type ResultadoCompartilhar = 'compartilhado' | 'baixado' | 'cancelado';

function paraBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).replace(/^data:[^,]*,/, ''));
    leitor.onerror = () => reject(leitor.error ?? new Error('leitura'));
    leitor.readAsDataURL(blob);
  });
}

/**
 * Compartilha a imagem do extrato com um texto (o Pix copia e cola): no app Android pelo plugin nativo; no navegador
 * pelo compartilhar da web (celular), que no WhatsApp põe o texto como legenda; sem nada disso, baixa o PNG e copia o
 * texto.
 */
@Injectable({ providedIn: 'root' })
export class CompartilharService {
  private readonly nativo = inject(SHARE_IMAGE);

  async compartilhar(
    imagem: Blob,
    nomeArquivo: string,
    texto: string,
    titulo: string,
  ): Promise<ResultadoCompartilhar> {
    if (this.nativo) {
      await this.nativo.share({
        base64: await paraBase64(imagem),
        fileName: nomeArquivo,
        text: texto,
        title: titulo,
      });
      return 'compartilhado';
    }

    const arquivo = new File([imagem], nomeArquivo, { type: 'image/png' });
    const dados: ShareData = texto ? { files: [arquivo], text: texto } : { files: [arquivo] };
    if (typeof navigator.canShare === 'function' && navigator.canShare(dados)) {
      try {
        await navigator.share(dados);
        return 'compartilhado';
      } catch (erro) {
        if (erro instanceof DOMException && erro.name === 'AbortError') return 'cancelado';
        // Outros erros (permissão, arquivo recusado): cai no download.
      }
    }

    this.baixar(imagem, nomeArquivo);
    if (texto) await this.copiar(texto);
    return 'baixado';
  }

  /** Copia o texto; `false` se o navegador não deixou. */
  async copiar(texto: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      return false;
    }
  }

  private baixar(imagem: Blob, nomeArquivo: string): void {
    const url = URL.createObjectURL(imagem);
    const link = document.createElement('a');
    link.href = url;
    link.download = nomeArquivo;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
