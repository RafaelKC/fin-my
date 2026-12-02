import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  StatusNotificacoes,
  WIDGET_BRIDGE,
  WidgetBridgePlugin,
} from '../../core/native/widget-bridge.service';
import { NotificacoesBanco } from './notificacoes-banco';

/** Perfil › Notificações do banco (010), com o plugin nativo simulado; nomes e valores fictícios. */
describe('NotificacoesBanco', () => {
  let fixture: ComponentFixture<NotificacoesBanco>;
  let el: HTMLElement;
  let status: StatusNotificacoes;
  let chamadas: string[];

  const porId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const todos = (id: string) =>
    Array.from(el.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`));

  function plugin(): Partial<WidgetBridgePlugin> {
    return {
      notificationStatus: async () => structuredClone(status),
      openNotificationAccess: async () => void chamadas.push('acesso'),
      openBatterySettings: async () => void chamadas.push('bateria'),
      openAppSettings: async () => void chamadas.push('ajustes'),
      rebindListener: async () => (
        chamadas.push('religar'),
        { ...structuredClone(status), listenerConnected: true }
      ),
      setBankApp: async (o) => {
        chamadas.push(`app:${o.package}:${o.enabled}${o.bank !== undefined ? `:${o.bank}` : ''}`);
        // Como o nativo: app adicionado entra na lista; removido sai.
        const atual = status.apps.find((a) => a.package === o.package);
        if (!atual && o.enabled)
          status.apps.push({
            package: o.package,
            label: 'Sicredi X',
            bank: null,
            enabled: true,
            added: true,
          });
        else if (atual?.added && !o.enabled) status.apps = status.apps.filter((a) => a !== atual);
        else if (atual && o.bank !== undefined) atual.bank = o.bank;
      },
      listApps: async () => ({
        apps: [
          { package: 'br.com.exemplo.sicredix', label: 'Sicredi X', icon: null },
          { package: 'br.com.exemplo.jogo', label: 'Jogo', icon: null },
        ],
      }),
      testNotification: async ({ text }) => (
        chamadas.push(`teste:${text}`),
        {
          transaction: true,
          kind: 'card_purchase',
          amountCents: 4590,
          description: 'Padaria Exemplo',
          cardLast4: '1234',
        }
      ),
      clearNotificationLog: async () => void chamadas.push('limpar'),
    };
  }

  async function abrir() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: WIDGET_BRIDGE, useValue: plugin() }],
    });
    fixture = TestBed.createComponent(NotificacoesBanco);
    el = fixture.nativeElement;
    await estabilizar();
  }

  async function estabilizar() {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  }

  async function clicar(alvo: HTMLElement | null) {
    alvo!.click();
    await estabilizar();
  }

  beforeEach(() => {
    chamadas = [];
    status = {
      listenerEnabled: true,
      listenerConnected: true,
      batteryUnrestricted: true,
      apps: [{ package: 'com.picpay', label: 'PicPay', bank: '380', enabled: true }],
      banks: [
        { bank: '748', label: 'Sicredi' },
        { bank: '380', label: 'PicPay' },
      ],
      log: [],
    };
  });

  it('ao abrir mostra o estado real: acesso, leitor ligado, bateria e apps', async () => {
    await abrir();

    expect(porId('notificacoes-ok')).not.toBeNull();
    expect(porId('leitor-ligado')).not.toBeNull();
    expect(porId('bateria-ok')).not.toBeNull();
    expect(todos('app-banco').map((a) => a.textContent?.trim())).toEqual(['PicPay']);
    expect(porId('sem-registros')).not.toBeNull();
  });

  it('sem acesso pede para liberar', async () => {
    status.listenerEnabled = false;
    await abrir();

    await clicar(porId('liberar-notificacoes'));
    expect(chamadas).toEqual(['acesso']);
    expect(porId('leitor-ligado')).toBeNull();
  });

  it('leitor desligado depois de atualizar o app: reconectar religa', async () => {
    status.listenerConnected = false;
    await abrir();
    expect(porId('leitor-desligado')).not.toBeNull();

    await clicar(porId('reconectar-leitor'));

    expect(chamadas).toContain('religar');
    expect(porId('leitor-ligado')).not.toBeNull();
  });

  it('bateria otimizada oferece tirar da otimização', async () => {
    status.batteryUnrestricted = false;
    await abrir();

    await clicar(porId('liberar-bateria'));
    expect(chamadas).toEqual(['bateria']);
  });

  it('adiciona qualquer app instalado, escolhe o banco e remove', async () => {
    await abrir();

    await clicar(porId('adicionar-app'));
    const busca = porId('buscar-app') as HTMLInputElement;
    busca.value = 'sicredi';
    busca.dispatchEvent(new Event('input'));
    await estabilizar();
    expect(todos('app-instalado').map((b) => b.textContent?.trim())).toEqual(['Sicredi X']);

    await clicar(todos('app-instalado')[0]);
    expect(chamadas).toContain('app:br.com.exemplo.sicredix:true');
    const adicionado = todos('app-banco').find((a) => a.textContent?.includes('Sicredi X'))!;
    const select = adicionado.querySelector('select')!;
    select.value = '748';
    select.dispatchEvent(new Event('change'));
    await estabilizar();
    expect(chamadas).toContain('app:br.com.exemplo.sicredix:true:748');

    await clicar(adicionado.querySelector<HTMLElement>('[data-testid="remover-app"]'));
    expect(chamadas).toContain('app:br.com.exemplo.sicredix:false');
  });

  it('lista as últimas notificações com resultado, valor, estabelecimento e final', async () => {
    status.log = [
      {
        id: 'a',
        at: '2026-03-20T14:30:00Z',
        app: 'PicPay',
        outcome: 'retrying',
        reason: 'offline',
        amountCents: 4590,
        description: 'Padaria X',
        cardLast4: '1234',
        package: 'com.picpay',
      },
      { id: 'b', at: '2026-03-20T14:00:00Z', app: 'PicPay', outcome: 'ignored', reason: 'notice' },
    ];
    await abrir();

    const [primeira, segunda] = todos('registro-leitura');
    expect(primeira.textContent).toContain('Falhou o envio, vai tentar de novo (sem conexão)');
    expect(primeira.textContent).toContain('R$ 45,90 · Padaria X · final 1234');
    expect(segunda.textContent).toContain('Ignorada pelo leitor (aviso, não é movimentação)');
    expect(porId('ligar-app')).toBeNull();
  });

  it('app fora da lista que avisou uma compra: um toque liga o app', async () => {
    status.log = [
      {
        id: 'c',
        at: '2026-03-20T14:30:00Z',
        app: 'Sicredi X',
        outcome: 'app_not_enabled',
        amountCents: 4590,
        package: 'br.com.exemplo.sicredix',
      },
    ];
    await abrir();
    expect(porId('registro-leitura')!.textContent).toContain('App não ligado');

    await clicar(porId('ligar-app'));
    expect(chamadas).toContain('app:br.com.exemplo.sicredix:true');
  });

  it('testar leitura mostra o que o leitor entendeu', async () => {
    await abrir();

    await clicar(porId('testar-leitura'));

    expect(chamadas[0]).toMatch(/^teste:Compra de R\$ 45,90/);
    expect(porId('resultado-teste')!.textContent).toContain(
      'Compra no cartão · R$ 45,90 · Padaria Exemplo · final 1234',
    );
  });
});
