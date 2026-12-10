import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Avisos } from '@/shared/ui/avisos';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { linha } from '../testing';
import { LinkExtratoDialog, urlDoExtrato } from './link-extrato.dialog';

describe('LinkExtratoDialog', () => {
  it('monta o endereço público do extrato', () => {
    expect(urlDoExtrato('abc', 'https://fin.app')).toBe('https://fin.app/extrato/abc');
  });

  it('mostra o link ativo, gera um novo, copia a mensagem e fecha', async () => {
    const avisos: string[] = [];
    const close = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: DADOS_DIALOGO,
          useValue: { row: linha({ tagId: 't-bruna', tagName: 'Bruna' }) },
        },
        { provide: DialogoRef, useValue: { close } },
        { provide: Avisos, useValue: { open: (m: string) => avisos.push(m) } },
      ],
    });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    const escrito = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: escrito },
      configurable: true,
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LinkExtratoDialog);
    fixture.detectChanges();
    http
      .expectOne('/api/v1/settlements/tags/t-bruna/statement-link')
      .flush({
        active: true,
        createdAt: '2026-03-01T00:00:00Z',
        expiresAt: '2026-05-30T00:00:00Z',
      });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="link-ativo"]')!.textContent).toContain('30/05/2026');

    el.querySelector<HTMLButtonElement>('[data-testid="link-gerar"]')!.click();
    const req = http.expectOne(
      (r) => r.method === 'POST' && r.url === '/api/v1/settlements/tags/t-bruna/statement-link',
    );
    req.flush({ token: 'tok123', expiresAt: '2026-06-18T00:00:00Z' });
    await vi.waitFor(() => expect(close).toHaveBeenCalled());
    expect(escrito.mock.calls[0][0]).toContain('/extrato/tok123');
    expect(avisos).toEqual(['Link copiado.']);
    http.verify();
  });
});
