import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AppDeBanco,
  AppInstalado,
  RegistroLeitura,
  StatusNotificacoes,
  TesteLeitura,
  WIDGET_BRIDGE,
} from '../../core/native/widget-bridge.service';
import { BancoLogo } from '../../shared/bancos/banco-logo';
import { TPipe, formatarCentavos, formatarDataHora, t, traduzivel } from '@/core/i18n';

/** O que aconteceu com cada notificação lida (diagnóstico do aparelho). */
const RESULTADOS: Record<string, string> = {
  suggested: traduzivel('Sugestão criada'),
  already_resolved: traduzivel('Já lançada ou descartada'),
  sending: traduzivel('Enviando…'),
  ignored: traduzivel('Ignorada pelo leitor'),
  retrying: traduzivel('Falhou o envio, vai tentar de novo'),
  failed: traduzivel('Não enviada'),
  app_disabled: traduzivel('App desligado'),
  app_not_enabled: traduzivel('App não ligado'),
};

const MOTIVOS: Record<string, string> = {
  notice: traduzivel('aviso, não é movimentação'),
  no_amount: traduzivel('sem valor em R$'),
  no_transaction: traduzivel('sem compra, Pix ou pagamento'),
  offline: traduzivel('sem conexão'),
  needs_login: traduzivel('abra o app Fin-My logado'),
  server: traduzivel('Fin-My indisponível'),
  invalid: traduzivel('recusada pelo Fin-My'),
  gave_up: traduzivel('desistiu depois de várias tentativas'),
};

const TIPOS: Record<string, string> = {
  card_purchase: traduzivel('Compra no cartão'),
  expense: traduzivel('Saída'),
  income: traduzivel('Entrada'),
};

/** Texto fictício de exemplo para "Testar leitura". */
const EXEMPLO =
  'Compra de R$ 45,90 aprovada em PADARIA EXEMPLO no cartão final 1234. Limite disponível: R$ 900,00';

/**
 * Perfil › Notificações do banco (só no app Android, 010): liberar o acesso às notificações, conferir se o leitor está
 * ligado de fato (o Android às vezes não o religa depois de atualizar o app), tirar o app da otimização de bateria,
 * escolher de quais apps o Fin-My lê (os conhecidos e qualquer outro que a pessoa adicionar), testar a leitura e ver as
 * últimas notificações lidas — esse diagnóstico fica só no aparelho.
 */
@Component({
  selector: 'app-notificacoes-banco',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, BancoLogo, RouterLink],
  host: { '(document:visibilitychange)': 'atualizar()' },
  templateUrl: './notificacoes-banco.html',
  styleUrl: './notificacoes-banco.scss',
})
export class NotificacoesBanco {
  protected readonly nativo = inject(WIDGET_BRIDGE);
  protected readonly status = signal<StatusNotificacoes | null>(null);
  protected readonly liberado = computed(() => this.status()?.listenerEnabled ?? false);
  /** Sem a informação (app antigo), considera ligado para não alarmar à toa. */
  protected readonly ligado = computed(() => this.status()?.listenerConnected ?? true);
  protected readonly bateriaLivre = computed(() => this.status()?.batteryUnrestricted ?? true);
  protected readonly apps = computed(() => this.status()?.apps ?? []);
  protected readonly bancos = computed(() => this.status()?.banks ?? []);
  protected readonly registros = computed(() => this.status()?.log ?? []);
  protected readonly reconectando = signal(false);

  protected readonly adicionando = signal(false);
  protected readonly instalados = signal<AppInstalado[] | null>(null);
  protected readonly busca = signal('');
  protected readonly resultadosBusca = computed(() => {
    const lidos = new Set(this.apps().map((a) => a.package));
    const termo = this.busca().trim().toLowerCase();
    return (this.instalados() ?? []).filter(
      (a) =>
        !lidos.has(a.package) &&
        (termo === '' ||
          a.label.toLowerCase().includes(termo) ||
          a.package.toLowerCase().includes(termo)),
    );
  });

  protected readonly textoTeste = signal(EXEMPLO);
  protected readonly teste = signal<TesteLeitura | null>(null);

  constructor() {
    this.atualizar();
  }

  /** Lê o estado real ao abrir e ao voltar das configurações do Android. */
  atualizar(): void {
    if (!this.nativo || (typeof document !== 'undefined' && document.visibilityState === 'hidden'))
      return;
    void this.nativo.notificationStatus().then(
      (status) => this.status.set(status),
      () => undefined,
    );
  }

  protected liberar(): void {
    void this.nativo?.openNotificationAccess();
  }

  protected async reconectar(): Promise<void> {
    if (!this.nativo) return;
    this.reconectando.set(true);
    try {
      this.status.set(await this.nativo.rebindListener());
    } catch {
      // Fica o estado anterior; a pessoa pode tentar de novo.
    } finally {
      this.reconectando.set(false);
    }
  }

  protected liberarBateria(): void {
    void this.nativo?.openBatterySettings();
  }

  protected ajustesDoApp(): void {
    void this.nativo?.openAppSettings();
  }

  protected alternar(app: AppDeBanco): void {
    const enabled = !app.enabled;
    this.trocarApps((lista) =>
      lista.map((a) => (a.package === app.package ? { ...a, enabled } : a)),
    );
    void this.nativo?.setBankApp({ package: app.package, enabled });
  }

  protected escolherBanco(app: AppDeBanco, bank: string): void {
    const codigo = bank === '' ? null : bank;
    this.trocarApps((lista) =>
      lista.map((a) => (a.package === app.package ? { ...a, bank: codigo } : a)),
    );
    void this.nativo?.setBankApp({ package: app.package, enabled: true, bank: codigo });
  }

  protected async remover(app: AppDeBanco): Promise<void> {
    this.trocarApps((lista) => lista.filter((a) => a.package !== app.package));
    await this.nativo?.setBankApp({ package: app.package, enabled: false }).catch(() => undefined);
    this.atualizar();
  }

  protected async abrirAdicionar(): Promise<void> {
    this.adicionando.set(true);
    if (this.instalados() !== null || !this.nativo) return;
    try {
      this.instalados.set((await this.nativo.listApps()).apps);
    } catch {
      this.instalados.set([]);
    }
  }

  protected fecharAdicionar(): void {
    this.adicionando.set(false);
    this.busca.set('');
  }

  protected async adicionar(app: AppInstalado): Promise<void> {
    this.trocarApps((lista) => [
      ...lista,
      { package: app.package, label: app.label, bank: null, enabled: true, added: true },
    ]);
    this.fecharAdicionar();
    await this.nativo?.setBankApp({ package: app.package, enabled: true }).catch(() => undefined);
    this.atualizar();
  }

  /** "Ligar este app" numa notificação de app que não estava sendo lido. */
  protected async ligarApp(registro: RegistroLeitura): Promise<void> {
    if (!registro.package) return;
    await this.nativo
      ?.setBankApp({ package: registro.package, enabled: true })
      .catch(() => undefined);
    this.atualizar();
  }

  protected podeLigar(registro: RegistroLeitura): boolean {
    if (!registro.package) return false;
    if (registro.outcome !== 'app_disabled' && registro.outcome !== 'app_not_enabled') return false;
    return !this.apps().find((a) => a.package === registro.package)?.enabled;
  }

  protected async testar(): Promise<void> {
    const texto = this.textoTeste().trim();
    if (!this.nativo || texto === '') return;
    try {
      this.teste.set(await this.nativo.testNotification({ text: texto }));
    } catch {
      this.teste.set(null);
    }
  }

  protected async limparRegistros(): Promise<void> {
    await this.nativo?.clearNotificationLog().catch(() => undefined);
    this.status.update((s) => (s ? { ...s, log: [] } : s));
  }

  protected resultado(registro: RegistroLeitura): string {
    const rotulo = t(RESULTADOS[registro.outcome] ?? registro.outcome);
    const motivo = registro.reason ? MOTIVOS[registro.reason] : undefined;
    return motivo ? `${rotulo} (${t(motivo)})` : rotulo;
  }

  protected resumo(registro: RegistroLeitura): string {
    return juntar([
      registro.amountCents != null ? valor(registro.amountCents) : null,
      registro.description,
      registro.cardLast4 ? t('final {final}', { final: registro.cardLast4 }) : null,
    ]);
  }

  protected resultadoTeste(teste: TesteLeitura): string {
    if (!teste.transaction) {
      const motivo = MOTIVOS[teste.reason ?? ''];
      return t('Ignorada: {motivo}', { motivo: motivo ? t(motivo) : (teste.reason ?? '') });
    }
    const tipo = TIPOS[teste.kind ?? ''];
    return juntar([
      tipo ? t(tipo) : teste.kind,
      teste.amountCents != null ? valor(teste.amountCents) : null,
      teste.description,
      teste.cardLast4 ? t('final {final}', { final: teste.cardLast4 }) : null,
    ]);
  }

  protected quando(registro: RegistroLeitura): string {
    return formatarDataHora(registro.at);
  }

  private trocarApps(mudar: (lista: AppDeBanco[]) => AppDeBanco[]): void {
    this.status.update((s) => (s ? { ...s, apps: mudar(s.apps) } : s));
  }
}

function valor(cents: number): string {
  return `R$ ${formatarCentavos(cents)}`;
}

function juntar(partes: (string | null | undefined)[]): string {
  return partes.filter((p) => !!p).join(' · ');
}
