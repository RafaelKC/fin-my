import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  APP_UPDATE,
  AppUpdatePlugin,
  EventoAtualizacao,
} from '../../core/native/app-update.service';
import { APK_CELULAR_URL } from './app-android';
import { AtualizarApp } from './atualizar-app';

/** Perfil › App Android › Versão do app, com o plugin nativo simulado (versões fictícias). */
describe('AtualizarApp', () => {
  let fixture: ComponentFixture<AtualizarApp>;
  let el: HTMLElement;
  let instalada: number;
  let checks: number;
  let falhaCheck: unknown;
  let falhaDownload: unknown;
  let ouvinte: ((e: EventoAtualizacao) => void) | null;
  const apkUrl = 'https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk';

  const porId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function plugin(): AppUpdatePlugin {
    return {
      getAppVersion: async () => ({ versionCode: instalada, versionName: `1.0.${instalada}` }),
      checkUpdate: async () => {
        checks++;
        if (falhaCheck) throw falhaCheck;
        return {
          installed: { versionCode: instalada, versionName: `1.0.${instalada}` },
          latest: { versionCode: 44, versionName: '1.0.44', apkUrl, sha256: 'b'.repeat(64) },
          updateAvailable: instalada < 44,
        };
      },
      canInstall: async () => ({ allowed: true }),
      openInstallSettings: async () => ({ allowed: true }),
      downloadAndInstall: async () => {
        if (falhaDownload) throw falhaDownload;
        return { state: 'installing' };
      },
      addListener: async (_e, fn) => {
        ouvinte = fn;
        return { remove: async () => undefined };
      },
    };
  }

  async function abrir() {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: APP_UPDATE, useValue: plugin() }],
    });
    fixture = TestBed.createComponent(AtualizarApp);
    el = fixture.nativeElement;
    await estabilizar();
  }

  async function estabilizar() {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  }

  beforeEach(() => {
    instalada = 43;
    checks = 0;
    falhaCheck = null;
    falhaDownload = null;
    ouvinte = null;
  });

  it('mostra a versão instalada e, havendo nova, o botão Atualizar para 1.0.M', async () => {
    await abrir();
    expect(porId('versao-instalada')!.textContent).toContain('Versão instalada 1.0.43');
    expect(porId('atualizar-app')!.textContent).toContain('Atualizar para 1.0.44');
    expect(porId('procurar-atualizacao')).toBeNull();
  });

  it('na versão mais recente: em dia, com Procurar atualização', async () => {
    instalada = 44;
    await abrir();
    expect(porId('app-em-dia')).not.toBeNull();
    porId('procurar-atualizacao')!.click();
    await estabilizar();
    expect(checks).toBe(2);
  });

  it('mostra o progresso do download e a confirmação do Android', async () => {
    await abrir();
    porId('atualizar-app')!.click();
    await estabilizar();
    ouvinte!({ state: 'downloading', progress: 30 });
    fixture.detectChanges();
    expect(porId('baixando')!.textContent).toContain('Baixando… 30%');
    expect(porId('progresso-atualizacao')!.getAttribute('value')).toBe('30');
    expect((porId('atualizar-app') as HTMLButtonElement).disabled).toBe(true);

    ouvinte!({ state: 'waiting_permission' });
    fixture.detectChanges();
    expect(porId('pedindo-permissao')).not.toBeNull();

    ouvinte!({ state: 'waiting_user' });
    fixture.detectChanges();
    expect(porId('confirmar')).not.toBeNull();
    expect(porId('progresso-atualizacao')).toBeNull();
  });

  it('erro: mensagem, tentar de novo e baixar pelo navegador', async () => {
    falhaDownload = { code: 'download_failed' };
    await abrir();
    porId('atualizar-app')!.click();
    await estabilizar();
    expect(porId('erro-atualizacao')!.textContent).toContain('O download falhou');
    expect(porId('atualizar-app')!.textContent).toContain('Tentar de novo (1.0.44)');
    expect(porId('baixar-navegador')!.getAttribute('href')).toBe(apkUrl);
  });

  it('sem rede ao procurar: erro com o link fixo do APK', async () => {
    falhaCheck = { code: 'offline' };
    await abrir();
    expect(porId('erro-atualizacao')).toBeNull();
    porId('procurar-atualizacao')!.click();
    await estabilizar();
    expect(porId('erro-atualizacao')!.textContent).toContain('Sem conexão');
    expect(porId('baixar-navegador')!.getAttribute('href')).toBe(APK_CELULAR_URL);
  });
});
