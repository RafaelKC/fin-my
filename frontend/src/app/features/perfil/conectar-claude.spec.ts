import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AppAndroid, APK_CELULAR_URL } from './app-android';
import { CLAUDE_CONECTORES_URL, ConectarClaude } from './conectar-claude';

describe('ConectarClaude', () => {
  let escrito: string[];

  beforeEach(() => {
    escrito = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t: string) => void escrito.push(t) },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  function abrir() {
    const fixture = TestBed.createComponent(ConectarClaude);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('mostra o endereço do conector (/mcp do próprio site) e copia', async () => {
    const { el } = abrir();
    const url = el.querySelector<HTMLInputElement>('[data-testid="url-conector"]')!.value;
    expect(url).toBe(`${location.origin}/mcp`);

    el.querySelector<HTMLButtonElement>('[data-testid="copiar-url"]')!.click();
    await new Promise((r) => setTimeout(r));

    expect(escrito).toEqual([url]);
    expect(el.querySelector('[data-testid="abrir-claude"]')!.getAttribute('href')).toBe(
      CLAUDE_CONECTORES_URL,
    );
  });

  it('copiar instruções busca a skill do próprio site e copia o texto', async () => {
    const { el } = abrir();
    const http = TestBed.inject(HttpTestingController);

    el.querySelector<HTMLButtonElement>('[data-testid="copiar-instrucoes"]')!.click();
    http.expectOne('claude/SKILL.md').flush('---\nname: fin-my\n---\nInstruções');
    await new Promise((r) => setTimeout(r));

    expect(escrito).toEqual(['---\nname: fin-my\n---\nInstruções']);
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
  });

  it('o card do app Android aponta para a release mais recente', () => {
    const fixture = TestBed.createComponent(AppAndroid);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="baixar-apk"]')!.getAttribute('href')).toBe(
      APK_CELULAR_URL,
    );
    expect(APK_CELULAR_URL).toContain('/releases/download/app-latest/fin-my.apk');
  });
});
