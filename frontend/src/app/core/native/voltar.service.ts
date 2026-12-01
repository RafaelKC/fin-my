import { Location } from '@angular/common';
import { Injectable, InjectionToken, NgZone, inject } from '@angular/core';
import { App, type BackButtonListenerEvent } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { dismissTopmostOverlay } from '@/shared/core';

/** O que o front usa do plugin `@capacitor/app` (registrado no `MainActivity.kt`). */
export interface AppNativo {
  addListener(
    evento: 'backButton',
    ouvinte: (evento: BackButtonListenerEvent) => void,
  ): Promise<PluginListenerHandle>;
  minimizeApp(): Promise<void>;
}

/** O plugin quando o front roda dentro do app Android; `null` no navegador. */
export const APP_NATIVO = new InjectionToken<AppNativo | null>('APP_NATIVO', {
  providedIn: 'root',
  factory: () => (Capacitor.isNativePlatform() ? App : null),
});

/** O que um toque no Voltar fez. */
export type AcaoVoltar = 'fechou' | 'voltou' | 'saiu';

/**
 * Botão/gesto Voltar do Android no app: fecha o diálogo ou folha aberta (o Lançar, por exemplo); sem nada aberto,
 * volta no histórico de navegação; só na primeira tela o app sai (vai para segundo plano, como o Android faz na tela
 * inicial de um app, sem perder a sessão). No navegador não faz nada.
 */
@Injectable({ providedIn: 'root' })
export class VoltarService {
  private readonly app = inject(APP_NATIVO);
  private readonly location = inject(Location);
  private readonly zone = inject(NgZone);
  private iniciado = false;

  /** Passa a tratar o Voltar do Android (chamado uma vez, ao abrir o app). */
  iniciar(): void {
    if (!this.app || this.iniciado) return;
    this.iniciado = true;
    const semPlugin = () => {
      // App instalado antes do plugin: o Android segue com o Voltar padrão.
      this.iniciado = false;
    };
    try {
      this.app
        .addListener('backButton', (evento) =>
          this.zone.run(() => void this.voltar(evento.canGoBack)),
        )
        .catch(semPlugin);
    } catch {
      semPlugin();
    }
  }

  /** Trata um toque no Voltar; `podeVoltar` diz se há página anterior no histórico da WebView. */
  voltar(podeVoltar: boolean): AcaoVoltar {
    if (dismissTopmostOverlay()) return 'fechou';
    if (podeVoltar) {
      this.location.back();
      return 'voltou';
    }
    void this.app?.minimizeApp().catch(() => undefined);
    return 'saiu';
  }
}
