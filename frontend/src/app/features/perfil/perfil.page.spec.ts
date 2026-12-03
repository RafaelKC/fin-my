import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../../core/auth/auth.service';
import { sessao } from '../../core/auth/testing';
import { APP_UPDATE, AppUpdatePlugin } from '../../core/native/app-update.service';
import { WIDGET_BRIDGE, WidgetBridgePlugin } from '../../core/native/widget-bridge.service';
import { secaoDaUrl } from './perfil.page';
import { PERFIL_ROUTES } from './perfil.routes';

describe('PerfilPage (lista no celular, menu lateral no computador)', () => {
  let http: HttpTestingController;
  const matchMediaOriginal = globalThis.matchMedia;

  function simularTela(desktop: boolean) {
    globalThis.matchMedia = ((query: string) => ({
      matches: desktop && query.includes('min-width: 1024px'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof matchMedia;
  }

  async function abrir(
    url: string,
    opcoes: { desktop?: boolean; nativo?: boolean; semAtualizacao?: boolean } = {},
  ) {
    simularTela(opcoes.desktop ?? false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'perfil', children: PERFIL_ROUTES }]),
        ...(opcoes.nativo
          ? [
              {
                provide: WIDGET_BRIDGE,
                useValue: {
                  notificationStatus: () => new Promise(() => undefined),
                } as unknown as WidgetBridgePlugin,
              },
              {
                provide: APP_UPDATE,
                useValue: opcoes.semAtualizacao
                  ? null
                  : ({
                      addListener: async () => ({ remove: async () => undefined }),
                      getAppVersion: async () => ({ versionCode: 43, versionName: '1.0.43' }),
                      checkUpdate: () => new Promise(() => undefined),
                    } as unknown as AppUpdatePlugin),
              },
            ]
          : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).startSession(sessao());
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return harness;
  }

  afterEach(() => {
    globalThis.matchMedia = matchMediaOriginal;
    http?.match(() => true);
  });

  const el = (harness: RouterTestingHarness) => harness.routeNativeElement as HTMLElement;
  const testids = (raiz: HTMLElement, prefixo: string) =>
    [...raiz.querySelectorAll(`[data-testid^="${prefixo}"]`)].map((e) =>
      e.getAttribute('data-testid'),
    );

  it('secaoDaUrl lê a seção da rota', () => {
    expect(secaoDaUrl('/perfil')).toBeNull();
    expect(secaoDaUrl('/perfil/conta')).toBe('conta');
    expect(secaoDaUrl('/perfil/preferencias?x=1#y')).toBe('preferencias');
  });

  it('celular: /perfil é a lista de seções, sem o conteúdo de nenhuma', async () => {
    const harness = await abrir('/perfil');
    const raiz = el(harness);

    expect(raiz.querySelector('h1')!.textContent).toContain('Perfil');
    expect(testids(raiz, 'perfil-secao-')).toEqual([
      'perfil-secao-conta',
      'perfil-secao-preferencias',
      'perfil-secao-espaco',
      'perfil-secao-cadastros',
      'perfil-secao-android',
      'perfil-secao-integracoes',
    ]);
    expect(raiz.querySelector('[data-testid="perfil-secao-conta"]')!.textContent).toContain(
      'ana@example.com',
    );
    expect(raiz.querySelector('#nome')).toBeNull();
    expect(raiz.querySelector('[data-testid="perfil-voltar"]')).toBeNull();
  });

  it('celular: abrir uma seção mostra Voltar e o título; Voltar volta para a lista', async () => {
    const harness = await abrir('/perfil');
    const location = TestBed.inject(Location);
    const back = vi.spyOn(location, 'back');

    el(harness).querySelector<HTMLAnchorElement>('[data-testid="perfil-secao-conta"]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    TestBed.tick();

    expect(location.path()).toBe('/perfil/conta');
    const raiz = el(harness);
    expect(raiz.querySelector('h1')!.textContent).toContain('Conta');
    expect(raiz.querySelector('#nome')).not.toBeNull();
    expect(raiz.querySelector('[data-testid="perfil-secao-preferencias"]')).toBeNull();
    expect(document.activeElement).toBe(raiz.querySelector('h1'));

    // Veio da lista: o Voltar do topo volta no histórico (o mesmo que o Voltar do Android faz).
    raiz.querySelector<HTMLButtonElement>('[data-testid="perfil-voltar"]')!.click();
    expect(back).toHaveBeenCalled();
  });

  it('celular: aberta direto pelo endereço, Voltar troca pela lista sem sair do app', async () => {
    const harness = await abrir('/perfil/preferencias');
    const location = TestBed.inject(Location);
    const back = vi.spyOn(location, 'back');

    expect(el(harness).querySelector('h1')!.textContent).toContain('Preferências');
    expect(el(harness).querySelector('[data-testid="pref-idioma"]')).not.toBeNull();

    el(harness).querySelector<HTMLButtonElement>('[data-testid="perfil-voltar"]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(back).not.toHaveBeenCalled();
    expect(location.path()).toBe('/perfil');
    expect(el(harness).querySelector('[data-testid="perfil-secao-preferencias"]')).not.toBeNull();
  });

  it('computador: menu lateral com todas as seções e, em /perfil, a Conta', async () => {
    const harness = await abrir('/perfil', { desktop: true });
    const raiz = el(harness);

    expect(raiz.querySelector('nav.menu-perfil')).not.toBeNull();
    expect(testids(raiz, 'perfil-secao-')).toHaveLength(6);
    const ativo = raiz.querySelector('[aria-current="page"]')!;
    expect(ativo.getAttribute('data-testid')).toBe('perfil-secao-conta');
    expect(raiz.querySelector('h1')!.textContent).toContain('Conta');
    expect(raiz.querySelector('#nome')).not.toBeNull();
    expect(raiz.querySelector('[data-testid="perfil-voltar"]')).toBeNull();
  });

  it('computador: escolher outra seção troca o conteúdo e marca o item', async () => {
    const harness = await abrir('/perfil/conta', { desktop: true });

    el(harness)
      .querySelector<HTMLAnchorElement>('[data-testid="perfil-secao-integracoes"]')!
      .click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    http.expectOne('/api/v1/me/connected-apps').flush([]);
    harness.detectChanges();

    const raiz = el(harness);
    expect(raiz.querySelector('[aria-current="page"]')!.getAttribute('data-testid')).toBe(
      'perfil-secao-integracoes',
    );
    expect(raiz.querySelector('h1')!.textContent).toContain('Integrações');
    expect(raiz.querySelector('[data-testid="url-conector"]')).not.toBeNull();
    expect(raiz.querySelector('[data-testid="sem-aplicativos"]')).not.toBeNull();
  });

  it('App Android no navegador: links para baixar o app', async () => {
    const harness = await abrir('/perfil/android');
    const raiz = el(harness);

    expect(raiz.querySelector('[data-testid="baixar-apk"]')).not.toBeNull();
    expect(raiz.querySelector('#titulo-notificacoes')).toBeNull();
  });

  it('App Android dentro do app: notificações do banco no lugar do download', async () => {
    const harness = await abrir('/perfil', { nativo: true });
    expect(
      el(harness).querySelector('[data-testid="perfil-secao-android"]')!.textContent,
    ).toContain('Atualizar o app, notificações do banco e diagnóstico');

    await harness.navigateByUrl('/perfil/android');
    const raiz = el(harness);
    expect(raiz.querySelector('#titulo-notificacoes')).not.toBeNull();
    expect(raiz.querySelector('#titulo-atualizar-app')).not.toBeNull();
    expect(raiz.querySelector('[data-testid="baixar-apk"]')).toBeNull();
  });

  it('App Android antigo (sem atualização pelo app): links de download e notificações', async () => {
    const harness = await abrir('/perfil/android', { nativo: true, semAtualizacao: true });
    const raiz = el(harness);
    expect(raiz.querySelector('[data-testid="baixar-apk"]')).not.toBeNull();
    expect(raiz.querySelector('#titulo-atualizar-app')).toBeNull();
    expect(raiz.querySelector('#titulo-notificacoes')).not.toBeNull();
  });

  it('Cadastros: atalhos para carteiras, cartões, categorias, tags e recorrências', async () => {
    const harness = await abrir('/perfil/cadastros');
    const links = [
      ...el(harness).querySelectorAll<HTMLAnchorElement>('[data-testid^="cadastro-"]'),
    ].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/carteiras', '/cartoes', '/categorias', '/tags', '/recorrencias']);
  });

  it('seção desconhecida volta para /perfil', async () => {
    await abrir('/perfil/nao-existe');
    expect(TestBed.inject(Location).path()).toBe('/perfil');
  });
});
