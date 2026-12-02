import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { sessao } from '../auth/testing';
import { WIDGET_BRIDGE, WidgetBridgePlugin, WidgetBridgeService } from './widget-bridge.service';

describe('WidgetBridgeService (010)', () => {
  let chamadas: string[];
  let conectado: boolean;
  let espacoConectado: string | null;

  function plugin(): WidgetBridgePlugin {
    return {
      status: async () => (
        chamadas.push('status'),
        { connected: conectado, tenantId: espacoConectado }
      ),
      begin: async () => (
        chamadas.push('begin'),
        {
          clientId: 'finmy-android',
          redirectUri: 'br.app.finmy:/oauth/callback',
          codeChallenge: 'desafio',
        }
      ),
      complete: async ({ ticket, tenantId }) => (
        chamadas.push(`complete:${ticket}:${tenantId}`),
        { connected: true }
      ),
      disconnect: async () => void chamadas.push('disconnect'),
      setAccent: async () => undefined,
      notificationStatus: async () => ({ listenerEnabled: false, apps: [] }),
      openNotificationAccess: async () => undefined,
      setBankApp: async () => undefined,
      listApps: async () => ({ apps: [] }),
      rebindListener: async () => ({ listenerEnabled: false, apps: [] }),
      testNotification: async () => ({ transaction: false, reason: 'no_amount' }),
      openBatterySettings: async () => undefined,
      openAppSettings: async () => undefined,
      clearNotificationLog: async () => undefined,
    };
  }

  function configurar(bridge: WidgetBridgePlugin | null) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: WIDGET_BRIDGE, useValue: bridge },
      ],
    });
    return {
      http: TestBed.inject(HttpTestingController),
      servico: TestBed.inject(WidgetBridgeService),
    };
  }

  beforeEach(() => {
    chamadas = [];
    conectado = false;
    espacoConectado = null;
  });

  it('logado no app: pede o desafio, cria o ticket com a sessão e entrega ao nativo', async () => {
    const { http, servico } = configurar(plugin());
    TestBed.inject(AuthService).startSession(sessao());

    const pronto = servico.conectar();
    await new Promise((r) => setTimeout(r));
    const req = http.expectOne('/api/v1/oauth/consent-tickets');
    expect(req.request.body).toEqual({
      clientId: 'finmy-android',
      redirectUri: 'br.app.finmy:/oauth/callback',
      codeChallenge: 'desafio',
    });
    req.flush({ ticket: 'tk-1', expiresAt: '2026-11-25T10:02:00Z' });
    await pronto;

    expect(chamadas).toEqual(['status', 'begin', 'complete:tk-1:t1']);
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });

  it('já conectado ao Espaço de quem está logado: não cria ticket', async () => {
    conectado = true;
    espacoConectado = 't1';
    const { http, servico } = configurar(plugin());
    TestBed.inject(AuthService).startSession(sessao());

    await servico.conectar();

    expect(chamadas).toEqual(['status']);
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });

  it('falha ao criar o ticket não quebra nada', async () => {
    const { http, servico } = configurar(plugin());

    const pronto = servico.conectar();
    await new Promise((r) => setTimeout(r));
    http
      .expectOne('/api/v1/oauth/consent-tickets')
      .flush(null, { status: 500, statusText: 'erro' });
    await pronto;

    expect(chamadas).toEqual(['status', 'begin']);
  });

  it('no navegador (sem plugin) não faz nada', async () => {
    const { http, servico } = configurar(null);

    await servico.conectar();
    await servico.desconectar();

    http.match((r) => r.url.startsWith('/api/v1/categories'));

    http.verify();
  });

  it('sair do app desconecta o widget', async () => {
    conectado = true;
    configurar(plugin());
    const auth = TestBed.inject(AuthService);
    auth.startSession(sessao());
    TestBed.tick();
    await new Promise((r) => setTimeout(r));

    auth.endSession();
    TestBed.tick();
    await new Promise((r) => setTimeout(r));

    expect(chamadas).toContain('disconnect');
  });

  it('conectado a outra conta: desconecta e reconecta no Espaço de quem está logado', async () => {
    conectado = true;
    espacoConectado = 'outro';
    const { http, servico } = configurar(plugin());
    TestBed.inject(AuthService).startSession(sessao());

    const pronto = servico.conectar();
    await new Promise((r) => setTimeout(r));
    http
      .expectOne('/api/v1/oauth/consent-tickets')
      .flush({ ticket: 'tk-2', expiresAt: '2026-11-25T10:02:00Z' });
    await pronto;

    expect(chamadas).toEqual(['status', 'disconnect', 'begin', 'complete:tk-2:t1']);
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });
});
