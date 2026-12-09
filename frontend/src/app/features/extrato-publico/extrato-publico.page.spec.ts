import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { ExtratoPublico, ExtratoPublicoPage } from './extrato-publico.page';

const EXTRATO: ExtratoPublico = {
  tagName: 'Bruna',
  today: '2026-03-20',
  owedCents: 7000,
  pix: { key: 'lia@example.com', name: 'Lia', city: 'Curitiba' },
  expiresAt: '2026-06-18T00:00:00Z',
  months: [
    {
      month: '2026-03',
      spentCents: 4000,
      paidCents: 5000,
      items: [
        { kind: 'spent', description: 'Cinema', date: '2026-03-05', cents: 4000 },
        { kind: 'paid', description: 'Pix da Bruna', date: '2026-03-08', cents: 5000 },
      ],
    },
  ],
};

describe('ExtratoPublicoPage', () => {
  function abrir() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ token: 'segredo' }) } },
        },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ExtratoPublicoPage);
    fixture.detectChanges();
    return { http, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('mostra quanto deve, o Pix com o valor e os lançamentos do mês', () => {
    const { http, fixture, el } = abrir();
    http.expectOne('/api/v1/public/statements/segredo').flush(EXTRATO);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="extrato-nome"]')!.textContent).toContain('Bruna');
    expect(el.querySelector('[data-testid="extrato-saldo"]')!.textContent).toContain('R$ 70,00');
    const pix = el.querySelector('[data-testid="extrato-pix"]')!;
    expect(pix.querySelector('img')!.getAttribute('src')).toMatch(/^data:image\/gif;base64,/);
    expect(pix.querySelector('code')!.textContent).toContain('540570.00');
    const mes = el.querySelector('[data-testid="extrato-mes"]')!;
    expect(mes.textContent).toContain('Cinema');
    expect(mes.textContent).toContain('Pagamento');
    http.verify();
  });

  it('link revogado ou vencido mostra o aviso', () => {
    const { http, fixture, el } = abrir();
    http
      .expectOne('/api/v1/public/statements/segredo')
      .flush({ title: 'x' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="extrato-erro"]')!.textContent).toContain(
      'Este link não existe mais',
    );
  });

  it('sem dívida não mostra o Pix', () => {
    const { http, fixture, el } = abrir();
    http.expectOne('/api/v1/public/statements/segredo').flush({ ...EXTRATO, owedCents: 0 });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="extrato-pix"]')).toBeNull();
    expect(el.querySelector('[data-testid="extrato-saldo"]')!.textContent).toContain('Tudo certo');
  });
});
