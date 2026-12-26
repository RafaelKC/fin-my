import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InvestimentosPage } from './investimentos.page';
import { investimento } from './testing';

describe('InvestimentosPage (issue #287)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [InvestimentosPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('mostra o total guardado, o rendido no período e cada item com R$ e %', () => {
    const fixture = TestBed.createComponent(InvestimentosPage);
    fixture.detectChanges();
    const req = http.expectOne((r) => r.url.startsWith('/api/v1/investments?archived=false&from='));
    req.flush({
      from: '2026-04-01',
      to: '2026-04-30',
      savedCents: 131300,
      yieldCents: 1300,
      items: [investimento({ goalCents: 262600 })],
    });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('[data-testid="total-guardado"]')!.textContent).toContain(
      'R$ 1.313,00',
    );
    expect(el.querySelector('[data-testid="total-rendido"]')!.textContent).toContain('R$ 13,00');
    const linha = el.querySelector('[data-testid="investimento"]')!;
    expect(linha.textContent).toContain('Reserva de emergência');
    expect(linha.textContent).toContain('valor de 30/04');
    expect(linha.querySelector('[data-testid="rendeu"]')!.textContent).toContain('1,03%');
    expect(linha.querySelector<HTMLElement>('.barra')!.style.width).toBe('50%');
    expect(linha.getAttribute('href')).toBe('/investimentos/i-reserva');
  });

  it('sem base o percentual é "—"', () => {
    const fixture = TestBed.createComponent(InvestimentosPage);
    fixture.detectChanges();
    const base = investimento();
    http
      .expectOne((r) => r.url.startsWith('/api/v1/investments?'))
      .flush({
        from: '2026-04-01',
        to: '2026-04-30',
        savedCents: 0,
        yieldCents: 0,
        items: [investimento({ period: { ...base.period, rate: null } })],
      });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[data-testid="rendeu"]')!.textContent,
    ).toContain('—');
  });
});
