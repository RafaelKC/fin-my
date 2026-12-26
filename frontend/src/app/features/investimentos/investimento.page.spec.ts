import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { InvestimentoPage } from './investimento.page';
import { investimento, movimento } from './testing';
import { carteira } from '../carteiras/testing';

describe('InvestimentoPage (issue #287)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [InvestimentoPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'i-reserva' }) } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  function abrir() {
    const fixture = TestBed.createComponent(InvestimentoPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/wallets?archived=false').flush([carteira()]);
    const req = http.expectOne((r) => r.url.startsWith('/api/v1/investments/i-reserva?from='));
    return { fixture, req, el: fixture.nativeElement as HTMLElement };
  }

  it('mostra saldo, rendimento do período e o extrato; previsto pode ser confirmado', () => {
    const { fixture, req, el } = abrir();
    req.flush({
      investment: investimento({ plannedBalanceCents: 141300 }),
      series: [
        { date: '2026-03-31', balanceCents: 100000, investedCents: 100000 },
        { date: '2026-04-30', balanceCents: 131300, investedCents: 130000 },
      ],
      movements: [
        movimento({
          id: 'm-prev',
          status: 'planned',
          date: '2026-05-10',
          amountCents: 10000,
          recurrenceId: 'r-1',
        }),
        movimento({
          id: 'm-val',
          source: 'movement',
          kind: 'valuation',
          amountCents: 131300,
          walletId: null,
          yieldCents: 1300,
        }),
        movimento(),
      ],
    });
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="saldo-investimento"]')!.textContent).toContain(
      'R$ 1.313,00',
    );
    expect(el.querySelector('[data-testid="saldo-previsto"]')!.textContent).toContain(
      'R$ 1.413,00',
    );
    const rendimento = el.querySelector('[data-testid="rendimento-periodo"]')!.textContent!;
    expect(rendimento).toContain('R$ 13,00');
    expect(rendimento).toContain('1,03%');
    const linhas = el.querySelectorAll('[data-testid="movimento"]');
    expect(linhas.length).toBe(3);
    expect(linhas[1].textContent).toContain('rendeu R$ 13,00');
    expect(linhas[2].textContent).toContain('de Azul');

    linhas[0].querySelector<HTMLButtonElement>('[data-testid="confirmar-movimento"]')!.click();
    const confirmar = http.expectOne('/api/v1/investments/i-reserva/movements/m-prev/status');
    expect(confirmar.request.method).toBe('PATCH');
    expect(confirmar.request.body).toEqual({ status: 'settled', version: 1 });
    confirmar.flush({ movement: movimento(), investment: investimento() });
    http
      .expectOne((r) => r.url.startsWith('/api/v1/investments/i-reserva?from='))
      .flush({
        investment: investimento(),
        series: [],
        movements: [],
      });
  });
});
