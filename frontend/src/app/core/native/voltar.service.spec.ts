import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BackButtonListenerEvent } from '@capacitor/app';
import { openOverlayCount } from '@/shared/core';
import { Dialogo, DialogoRef } from '@/shared/ui/dialogo';
import { APP_NATIVO, AppNativo, VoltarService } from './voltar.service';

@Component({ template: '<p>conteúdo</p>' })
class Conteudo {
  readonly ref = inject(DialogoRef);
}

describe('VoltarService (Voltar do Android)', () => {
  let ouvinte: ((evento: BackButtonListenerEvent) => void) | null;
  let minimizou: number;
  let voltou: number;

  function plugin(): AppNativo {
    return {
      addListener: async (_evento, cb) => {
        ouvinte = cb;
        return { remove: async () => undefined };
      },
      minimizeApp: async () => void minimizou++,
    };
  }

  function configurar(app: AppNativo | null) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: APP_NATIVO, useValue: app },
        { provide: Location, useValue: { back: () => void voltou++ } },
      ],
    });
    return { servico: TestBed.inject(VoltarService), dialogo: TestBed.inject(Dialogo) };
  }

  beforeEach(() => {
    ouvinte = null;
    minimizou = 0;
    voltou = 0;
  });

  afterEach(() => TestBed.inject(Dialogo).closeAll());

  it('com um diálogo aberto (o Lançar), fecha o diálogo em vez de sair do app', () => {
    const { servico, dialogo } = configurar(plugin());
    const ref = dialogo.open(Conteudo, { telaCheia: true });

    expect(servico.voltar(false)).toBe('fechou');

    expect(ref.isClosing()).toBe(true);
    expect(minimizou).toBe(0);
    expect(voltou).toBe(0);
  });

  it('com dois diálogos abertos, fecha só o de cima', () => {
    const { servico, dialogo } = configurar(plugin());
    const baixo = dialogo.open(Conteudo);
    const cima = dialogo.open(Conteudo);

    expect(servico.voltar(true)).toBe('fechou');

    expect(cima.isClosing()).toBe(true);
    expect(baixo.isClosing()).toBe(false);
  });

  it('um diálogo já fechando segura o Voltar (dois toques rápidos não navegam)', () => {
    const { servico, dialogo } = configurar(plugin());
    dialogo.open(Conteudo);
    servico.voltar(true);

    expect(openOverlayCount()).toBe(1);
    expect(servico.voltar(true)).toBe('fechou');
    expect(voltou).toBe(0);
  });

  it('sem nada aberto e com página anterior, volta no histórico', () => {
    const { servico } = configurar(plugin());

    expect(servico.voltar(true)).toBe('voltou');

    expect(voltou).toBe(1);
    expect(minimizou).toBe(0);
  });

  it('na primeira tela, sem nada aberto, sai do app (segundo plano)', () => {
    const { servico } = configurar(plugin());

    expect(servico.voltar(false)).toBe('saiu');

    expect(minimizou).toBe(1);
    expect(voltou).toBe(0);
  });

  it('iniciar() escuta o Voltar do Android uma vez só', async () => {
    const app = plugin();
    let registros = 0;
    const contar: AppNativo = {
      ...app,
      addListener: (evento, cb) => (registros++, app.addListener(evento, cb)),
    };
    const { servico, dialogo } = configurar(contar);
    servico.iniciar();
    servico.iniciar();
    await Promise.resolve();
    const ref = dialogo.open(Conteudo);

    ouvinte?.({ canGoBack: true });

    expect(registros).toBe(1);
    expect(ref.isClosing()).toBe(true);
  });

  it('app antigo sem o plugin: não quebra', async () => {
    const { servico } = configurar({
      addListener: () => Promise.reject(new Error('App plugin is not implemented on android')),
      minimizeApp: async () => undefined,
    });

    expect(() => servico.iniciar()).not.toThrow();
    await Promise.resolve();
  });

  it('no navegador não escuta nada', () => {
    const { servico } = configurar(null);
    servico.iniciar();
    expect(ouvinte).toBeNull();
  });
});
