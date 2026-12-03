import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { t, traduzivel } from '@/core/i18n';
import { Avisos } from '@/shared/ui/avisos';
import { today } from '../money/today';

/** Versão do app Android (versionCode cresce a cada deploy; versionName = `1.0.N`). */
export interface VersaoApp {
  versionCode: number;
  versionName: string;
}

/** Versão publicada na Release `app-latest` (`version.json`). */
export interface VersaoPublicada extends VersaoApp {
  apkUrl: string;
  sha256: string;
  publishedAt?: string | null;
}

export type EstadoNativo =
  | 'downloading'
  | 'verifying'
  | 'waiting_permission'
  | 'installing'
  | 'waiting_user'
  | 'installed'
  | 'failed';

/** Andamento enviado pelo nativo (evento `updateProgress`). */
export interface EventoAtualizacao {
  state: EstadoNativo;
  /** 0–100; -1 = tamanho desconhecido. */
  progress?: number | null;
  reason?: string | null;
  message?: string | null;
}

/** Plugin nativo de atualização (`AppUpdatePlugin.kt`). */
export interface AppUpdatePlugin {
  getAppVersion(): Promise<VersaoApp>;
  checkUpdate(): Promise<{
    installed: VersaoApp;
    latest: VersaoPublicada;
    updateAvailable: boolean;
  }>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<{ allowed: boolean }>;
  downloadAndInstall(options?: { url?: string; sha256?: string }): Promise<{ state: string }>;
  addListener(
    evento: 'updateProgress',
    ouvinte: (e: EventoAtualizacao) => void,
  ): Promise<PluginListenerHandle>;
}

/**
 * O plugin quando o front roda num app Android que já o tem; `null` no navegador e em APKs antigos (o site se atualiza
 * sozinho, o APK não: quem tem um app anterior vê o link de download).
 */
export const APP_UPDATE = new InjectionToken<AppUpdatePlugin | null>('APP_UPDATE', {
  providedIn: 'root',
  factory: () =>
    Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AppUpdate')
      ? registerPlugin<AppUpdatePlugin>('AppUpdate')
      : null,
});

export type FaseAtualizacao =
  | 'ocioso'
  | 'procurando'
  | 'em-dia'
  | 'disponivel'
  | 'baixando'
  | 'conferindo'
  | 'permissao'
  | 'instalando'
  | 'confirmar'
  | 'instalado'
  | 'erro';

const FASE_DO_NATIVO: Record<EstadoNativo, FaseAtualizacao> = {
  downloading: 'baixando',
  verifying: 'conferindo',
  waiting_permission: 'permissao',
  installing: 'instalando',
  waiting_user: 'confirmar',
  installed: 'instalado',
  failed: 'erro',
};

/** Texto de cada motivo de falha do nativo (`UpdateFailure`). */
const MOTIVOS: Record<string, string> = {
  offline: traduzivel('Sem conexão. Confira a internet e tente de novo.'),
  no_release: traduzivel('Não foi possível ler a versão publicada.'),
  download_failed: traduzivel('O download falhou. Tente de novo.'),
  sha_mismatch: traduzivel('O arquivo baixado não é igual ao publicado. Tente de novo.'),
  invalid_apk: traduzivel('O arquivo baixado não é o app do Fin-My.'),
  wrong_package: traduzivel('O arquivo baixado não é o app do Fin-My.'),
  signature_mismatch: traduzivel(
    'A versão publicada tem outra assinatura que a deste app. Instale pelo navegador.',
  ),
  not_newer: traduzivel('Você já está na versão mais recente.'),
  permission_denied: traduzivel(
    'Libere "Instalar apps desconhecidos" para o Fin-My e tente de novo.',
  ),
  cancelled: traduzivel('Atualização cancelada.'),
  install_failed: traduzivel('O Android não instalou a atualização.'),
  busy: traduzivel('Já há uma atualização em andamento.'),
};

/** Chave do `localStorage` com o dia (AAAA-MM-DD) do último aviso de versão nova na abertura do app. */
export const CHAVE_AVISO = 'finmy.app-update.aviso';

const FASES_OCUPADAS: ReadonlySet<FaseAtualizacao> = new Set([
  'baixando',
  'conferindo',
  'permissao',
  'instalando',
  'confirmar',
]);

/**
 * Atualização do app Android pelo próprio app (Perfil › App Android): versão instalada, procurar a mais nova, baixar e
 * pedir para instalar (o nativo confere o arquivo e a assinatura). Na abertura do app, no máximo uma vez por dia, avisa
 * se houver versão nova. No navegador não faz nada.
 */
@Injectable({ providedIn: 'root' })
export class AtualizacaoAppService {
  private readonly plugin = inject(APP_UPDATE);
  private readonly avisos = inject(Avisos);
  private readonly router = inject(Router);
  private ouvindo = false;

  /** Há o plugin (app Android com a atualização pelo app). */
  readonly suportado = this.plugin !== null;
  readonly instalada = signal<VersaoApp | null>(null);
  readonly publicada = signal<VersaoPublicada | null>(null);
  readonly fase = signal<FaseAtualizacao>('ocioso');
  /** 0–100 durante o download; `null` = sem número (tamanho desconhecido ou outra fase). */
  readonly progresso = signal<number | null>(null);
  readonly motivo = signal<string | null>(null);

  readonly disponivel = computed(() => {
    const instalada = this.instalada();
    const publicada = this.publicada();
    return !!instalada && !!publicada && publicada.versionCode > instalada.versionCode;
  });
  readonly ocupado = computed(() => FASES_OCUPADAS.has(this.fase()));
  readonly mensagemErro = computed(() => {
    const motivo = this.motivo();
    return t(motivo && MOTIVOS[motivo] ? MOTIVOS[motivo] : 'Não foi possível atualizar o app.');
  });

  /** Na abertura do app: ouve o andamento, lê a versão instalada e, uma vez por dia, avisa se há versão nova. */
  async iniciar(hoje: string = today()): Promise<void> {
    if (!this.plugin) return;
    await this.ouvir();
    await this.lerInstalada();
    if (lerAviso() === hoje) return;
    gravarAviso(hoje);
    await this.procurar(true);
    const publicada = this.publicada();
    if (!this.disponivel() || !publicada) return;
    this.avisos
      .open(
        t('Nova versão do app disponível ({versao}).', { versao: publicada.versionName }),
        t('Atualizar'),
        { duration: 15000 },
      )
      .onAction()
      .subscribe(() => {
        void this.router.navigateByUrl('/perfil/android');
        void this.atualizar();
      });
  }

  async lerInstalada(): Promise<void> {
    if (!this.plugin) return;
    await this.ouvir();
    try {
      this.instalada.set(await this.plugin.getAppVersion());
    } catch {
      // Sem a versão, a seção só mostra o botão de procurar.
    }
  }

  /** Procura a versão mais nova; `silencioso` não mostra erro (aviso da abertura). */
  async procurar(silencioso = false): Promise<void> {
    if (!this.plugin || this.ocupado()) return;
    this.fase.set('procurando');
    this.motivo.set(null);
    try {
      const r = await this.plugin.checkUpdate();
      this.instalada.set(r.installed);
      this.publicada.set(r.latest);
      this.fase.set(this.disponivel() ? 'disponivel' : 'em-dia');
    } catch (e) {
      if (silencioso) {
        this.fase.set('ocioso');
      } else {
        this.falhou(codigoDe(e));
      }
    }
  }

  /** Baixa e pede para instalar a versão publicada; o andamento chega pelos eventos do nativo. */
  async atualizar(): Promise<void> {
    if (!this.plugin || this.ocupado()) return;
    await this.ouvir();
    this.motivo.set(null);
    this.progresso.set(0);
    this.fase.set('baixando');
    try {
      const publicada = this.publicada();
      await this.plugin.downloadAndInstall(
        publicada ? { url: publicada.apkUrl, sha256: publicada.sha256 } : undefined,
      );
    } catch (e) {
      this.falhou(codigoDe(e));
    }
  }

  private falhou(motivo: string | null): void {
    this.motivo.set(motivo);
    this.progresso.set(null);
    this.fase.set('erro');
  }

  private async ouvir(): Promise<void> {
    if (!this.plugin || this.ouvindo) return;
    this.ouvindo = true;
    try {
      await this.plugin.addListener('updateProgress', (e) => this.aoEvento(e));
    } catch {
      this.ouvindo = false;
    }
  }

  private aoEvento(e: EventoAtualizacao): void {
    const fase = FASE_DO_NATIVO[e.state];
    if (!fase) return;
    if (fase === 'erro') {
      this.falhou(e.reason ?? null);
      return;
    }
    this.progresso.set(
      fase === 'baixando' && typeof e.progress === 'number' && e.progress >= 0 ? e.progress : null,
    );
    this.fase.set(fase);
  }
}

function codigoDe(e: unknown): string | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

function lerAviso(): string | null {
  try {
    return localStorage.getItem(CHAVE_AVISO);
  } catch {
    return null;
  }
}

function gravarAviso(dia: string): void {
  try {
    localStorage.setItem(CHAVE_AVISO, dia);
  } catch {
    // Sem armazenamento: o aviso pode repetir, sem problema.
  }
}
