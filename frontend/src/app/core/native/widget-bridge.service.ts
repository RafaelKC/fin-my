import { Injectable, InjectionToken, effect, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../api/api-client';
import { AuthService } from '../auth/auth.service';

/** App lido (ou que dá para ler) pelo leitor de notificações. */
export interface AppDeBanco {
  package: string;
  label: string;
  bank: string | null;
  enabled: boolean;
  /** Adicionado pela pessoa (fora da lista de apps de banco conhecidos). */
  added?: boolean;
}

/** Uma notificação de app de banco vista pelo leitor (diagnóstico só no aparelho, nunca enviado). */
export interface RegistroLeitura {
  id: string;
  at: string;
  app: string;
  outcome: string;
  reason?: string | null;
  amountCents?: number | null;
  description?: string | null;
  cardLast4?: string | null;
  package?: string | null;
}

export interface StatusNotificacoes {
  /** "Acesso a notificações" liberado. */
  listenerEnabled: boolean;
  /** O Android ligou o leitor de fato (depois de atualizar o app, às vezes não liga sozinho). */
  listenerConnected?: boolean;
  /** Fora da otimização de bateria. */
  batteryUnrestricted?: boolean;
  apps: AppDeBanco[];
  /** Bancos conhecidos (COMPE) para escolher o banco de um app adicionado. */
  banks?: { bank: string; label: string }[];
  log?: RegistroLeitura[];
}

export interface AppInstalado {
  package: string;
  label: string;
  icon?: string | null;
}

export interface TesteLeitura {
  transaction: boolean;
  kind?: string;
  amountCents?: number;
  description?: string;
  cardLast4?: string | null;
  reason?: string;
}

/** Plugin nativo do app Android (010, `WidgetBridgePlugin.kt`). */
export interface WidgetBridgePlugin {
  status(): Promise<{ connected: boolean; tenantId?: string | null }>;
  begin(): Promise<{ clientId: string; redirectUri: string; codeChallenge: string }>;
  complete(options: { ticket: string; tenantId?: string }): Promise<{ connected: boolean }>;
  disconnect(): Promise<void>;
  setAccent(options: { id: string }): Promise<void>;
  /** Leitura de notificações de banco (010). */
  notificationStatus(): Promise<StatusNotificacoes>;
  openNotificationAccess(): Promise<void>;
  /** Liga/desliga um app; para um app adicionado, também de qual banco (COMPE) ele é. */
  setBankApp(options: { package: string; enabled: boolean; bank?: string | null }): Promise<void>;
  /** Apps com ícone na tela inicial, para adicionar um app de banco fora da lista. */
  listApps(): Promise<{ apps: AppInstalado[] }>;
  /** Pede ao Android para religar o leitor (e o desliga/liga se preciso); devolve o estado. */
  rebindListener(): Promise<StatusNotificacoes>;
  /** Passa um texto pelo leitor, só no aparelho. */
  testNotification(options: { title?: string; text: string }): Promise<TesteLeitura>;
  openBatterySettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  clearNotificationLog(): Promise<void>;
}

/** O plugin quando o front roda dentro do app Android; `null` no navegador. */
export const WIDGET_BRIDGE = new InjectionToken<WidgetBridgePlugin | null>('WIDGET_BRIDGE', {
  providedIn: 'root',
  factory: () =>
    Capacitor.isNativePlatform() ? registerPlugin<WidgetBridgePlugin>('WidgetBridge') : null,
});

/**
 * Conecta o widget à sessão do app, sem segundo login (010): com a pessoa logada dentro do app Android, pede ao nativo
 * o `code_challenge`, cria o ticket de consentimento do cliente `finmy-android` com a sessão do app e entrega o ticket ao
 * nativo, que o troca por tokens. No navegador não faz nada.
 */
@Injectable({ providedIn: 'root' })
export class WidgetBridgeService {
  private readonly bridge = inject(WIDGET_BRIDGE);
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private conectando: Promise<void> | null = null;

  constructor() {
    if (!this.bridge) return;
    let estavaLogado = false;
    effect(() => {
      const logado = this.auth.isAuthenticated();
      if (logado) void this.conectar();
      // Saiu do app (logout ou sessão encerrada): o widget perde o acesso junto.
      else if (estavaLogado) void this.desconectar();
      estavaLogado = logado;
    });
  }

  /** Conecta se ainda não estiver conectado; falhas ficam para a próxima abertura do app. */
  conectar(): Promise<void> {
    this.conectando ??= this.tentar().finally(() => (this.conectando = null));
    return this.conectando;
  }

  /** Ao sair do app: o widget deixa de ter acesso. */
  async desconectar(): Promise<void> {
    await this.bridge?.disconnect().catch(() => undefined);
  }

  private async tentar(): Promise<void> {
    const bridge = this.bridge;
    if (!bridge) return;
    try {
      const espaco = this.auth.tenant()?.id;
      const status = await bridge.status();
      // Conectado ao Espaço de quem está logado: nada a fazer. Conectado a outra conta (ou sem saber qual): reconecta.
      if (status.connected && status.tenantId && status.tenantId === espaco) return;
      if (status.connected) await bridge.disconnect();
      const pedido = await bridge.begin();
      const { ticket } = await firstValueFrom(
        this.api.post<{ ticket: string }>('/oauth/consent-tickets', {
          clientId: pedido.clientId,
          redirectUri: pedido.redirectUri,
          codeChallenge: pedido.codeChallenge,
        }),
      );
      await bridge.complete({ ticket, tenantId: espaco });
    } catch {
      // Sem rede ou sessão expirada: tenta de novo na próxima vez que a sessão começar.
    }
  }
}
