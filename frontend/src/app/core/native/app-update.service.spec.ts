import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Avisos } from '@/shared/ui/avisos';
import {
  APP_UPDATE,
  AppUpdatePlugin,
  AtualizacaoAppService,
  CHAVE_AVISO,
  EventoAtualizacao,
  VersaoPublicada,
} from './app-update.service';

/** Atualização do app Android pelo próprio app, com o plugin nativo simulado (versões fictícias). */
describe('AtualizacaoAppService', () => {
  const publicada: VersaoPublicada = {
    versionCode: 44,
    versionName: '1.0.44',
    apkUrl: 'https://github.com/RafaelKC/fin-my/releases/download/app-latest/fin-my.apk',
    sha256: 'a'.repeat(64),
  };
  let instalada: number;
  let chamadas: string[];
  let ouvinte: ((e: EventoAtualizacao) => void) | null;
  let falhaCheck: unknown;
  let falhaDownload: unknown;
  let acao: Subject<void>;
  let avisos: string[];

  function plugin(): AppUpdatePlugin {
    return {
      getAppVersion: async () => ({ versionCode: instalada, versionName: `1.0.${instalada}` }),
      checkUpdate: async () => {
        chamadas.push('check');
        if (falhaCheck) throw falhaCheck;
        const installed = { versionCode: instalada, versionName: `1.0.${instalada}` };
        return { installed, latest: publicada, updateAvailable: publicada.versionCode > instalada };
      },
      canInstall: async () => ({ allowed: true }),
      openInstallSettings: async () => ({ allowed: true }),
      downloadAndInstall: async (o) => {
        chamadas.push(`instalar:${o?.url}:${o?.sha256?.slice(0, 3)}`);
        if (falhaDownload) throw falhaDownload;
        return { state: 'installing' };
      },
      addListener: async (_evento, fn) => {
        ouvinte = fn;
        return { remove: async () => undefined };
      },
    };
  }

  function configurar(comPlugin = true) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: APP_UPDATE, useValue: comPlugin ? plugin() : null },
      ],
    });
    vi.spyOn(TestBed.inject(Avisos), 'open').mockImplementation((mensagem, textoAcao) => {
      avisos.push(`${mensagem}|${textoAcao}`);
      return { onAction: () => acao.asObservable(), dismiss: () => undefined };
    });
    return TestBed.inject(AtualizacaoAppService);
  }

  beforeEach(() => {
    instalada = 43;
    chamadas = [];
    ouvinte = null;
    falhaCheck = null;
    falhaDownload = null;
    acao = new Subject<void>();
    avisos = [];
    localStorage.removeItem(CHAVE_AVISO);
  });

  it('no navegador (sem plugin) não faz nada', async () => {
    const servico = configurar(false);
    await servico.iniciar('2026-12-02');
    await servico.procurar();
    expect(servico.suportado).toBe(false);
    expect(servico.fase()).toBe('ocioso');
    expect(avisos).toEqual([]);
  });

  it('procura e mostra a versão nova', async () => {
    const servico = configurar();
    await servico.procurar();
    expect(servico.instalada()?.versionName).toBe('1.0.43');
    expect(servico.publicada()?.versionName).toBe('1.0.44');
    expect(servico.disponivel()).toBe(true);
    expect(servico.fase()).toBe('disponivel');
  });

  it('na versão mais recente, fica em dia', async () => {
    instalada = 44;
    const servico = configurar();
    await servico.procurar();
    expect(servico.disponivel()).toBe(false);
    expect(servico.fase()).toBe('em-dia');
  });

  it('sem rede ao procurar mostra o motivo; no modo silencioso não', async () => {
    falhaCheck = { code: 'offline' };
    const servico = configurar();
    await servico.procurar(true);
    expect(servico.fase()).toBe('ocioso');
    await servico.procurar();
    expect(servico.fase()).toBe('erro');
    expect(servico.mensagemErro()).toBe('Sem conexão. Confira a internet e tente de novo.');
  });

  it('atualizar entrega URL e hash ao nativo e segue os eventos até a confirmação', async () => {
    const servico = configurar();
    await servico.procurar();
    await servico.atualizar();
    expect(chamadas).toContain(`instalar:${publicada.apkUrl}:aaa`);

    ouvinte!({ state: 'downloading', progress: 42 });
    expect(servico.fase()).toBe('baixando');
    expect(servico.progresso()).toBe(42);
    expect(servico.ocupado()).toBe(true);

    ouvinte!({ state: 'downloading', progress: -1 });
    expect(servico.progresso()).toBeNull();

    ouvinte!({ state: 'verifying' });
    expect(servico.fase()).toBe('conferindo');
    ouvinte!({ state: 'waiting_user' });
    expect(servico.fase()).toBe('confirmar');
    ouvinte!({ state: 'failed', reason: 'cancelled' });
    expect(servico.fase()).toBe('erro');
    expect(servico.mensagemErro()).toBe('Atualização cancelada.');
    expect(servico.ocupado()).toBe(false);
  });

  it('falha recusada pelo nativo vira mensagem (assinatura diferente) e não repete enquanto ocupado', async () => {
    falhaDownload = { code: 'signature_mismatch' };
    const servico = configurar();
    await servico.procurar();
    await servico.atualizar();
    expect(servico.fase()).toBe('erro');
    expect(servico.mensagemErro()).toContain('outra assinatura');

    falhaDownload = null;
    servico.fase.set('baixando');
    await servico.atualizar();
    expect(chamadas.filter((c) => c.startsWith('instalar'))).toHaveLength(1);
  });

  it('motivo desconhecido usa a mensagem genérica', async () => {
    falhaDownload = new Error('x');
    const servico = configurar();
    await servico.atualizar();
    expect(servico.mensagemErro()).toBe('Não foi possível atualizar o app.');
  });

  it('na abertura avisa a versão nova uma vez por dia; Atualizar abre a seção e começa', async () => {
    const servico = configurar();
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    await servico.iniciar('2026-12-02');
    expect(avisos).toEqual(['Nova versão do app disponível (1.0.44).|Atualizar']);
    expect(localStorage.getItem(CHAVE_AVISO)).toBe('2026-12-02');

    acao.next();
    await Promise.resolve();
    expect(navegar).toHaveBeenCalledWith('/perfil/android');
    expect(chamadas.some((c) => c.startsWith('instalar'))).toBe(true);

    await servico.iniciar('2026-12-02');
    expect(avisos).toHaveLength(1);
    expect(chamadas.filter((c) => c === 'check')).toHaveLength(1);
  });

  it('na abertura, sem versão nova, não avisa', async () => {
    instalada = 44;
    const servico = configurar();
    await servico.iniciar('2026-12-03');
    expect(avisos).toEqual([]);
    expect(servico.instalada()?.versionName).toBe('1.0.44');
  });
});
