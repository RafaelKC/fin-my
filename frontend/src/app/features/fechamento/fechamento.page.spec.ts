import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { FechamentoPage } from './fechamento.page';
import { Fechamento, variacao } from './fechamento.service';

const coluna = (income: number, expense: number, final = 0) => ({
  incomeCents: income,
  expenseCents: expense,
  resultCents: income - expense,
  finalBalanceCents: final,
});

const FECHAMENTO: Fechamento = {
  month: '2026-03',
  today: '2026-04-05',
  planned: coluna(500000, 260000, 900000),
  actual: coluna(500000, 249000, 910000),
  previousActual: coluna(500000, 200000),
  topExpenses: [
    {
      description: 'Aluguel',
      amountCents: 150000,
      date: '2026-03-10',
      categoryId: null,
      walletId: 'w',
      creditCardId: null,
    },
    {
      description: 'Supermercado',
      amountCents: 70000,
      date: '2026-03-02',
      categoryId: 'c',
      walletId: null,
      creditCardId: 'k',
    },
  ],
  topCategories: [
    { categoryId: 'c', name: 'Mercado', icon: 'shopping-cart', color: '#2E7D6B', cents: 90000 },
  ],
  pending: { count: 2, toReceiveCents: 10000, toPayCents: 5000 },
  debts: [{ tagId: 't', tagName: 'Bruna', tagColor: '#8E24AA', accumulatedCents: 9000 }],
};

describe('FechamentoPage', () => {
  it('variação do mês anterior; sem base não mostra', () => {
    expect(variacao(249000, 200000)).toBe(25);
    expect(variacao(150, 200)).toBe(-25);
    expect(variacao(100, 0)).toBeNull();
  });

  it('mostra resumo com variação, maiores gastos, categorias, pendências e quem deve', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: new BehaviorSubject(convertToParamMap({ mes: '2026-03' })) },
        },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FechamentoPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/months/2026-03/closing').flush(FECHAMENTO);
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const texto = (id: string) =>
      el.querySelector(`[data-testid="${id}"]`)!.textContent!.replace(/\s+/g, ' ');

    expect(texto('fechamento-titulo')).toContain('Março de 2026');
    expect(texto('fechamento-saidas')).toContain('R$ 2.490,00');
    expect(texto('fechamento-saidas')).toContain('25% a mais que o mês anterior');
    expect(el.querySelectorAll('[data-testid="fechamento-gasto"]')).toHaveLength(2);
    expect(texto('fechamento-gastos')).toContain('Cartão');
    expect(texto('fechamento-categorias')).toContain('Mercado');
    expect(texto('fechamento-pendencias')).toContain('2 lançamentos');
    expect(texto('fechamento-dividas')).toContain('Bruna');
    http.verify();
  });
});
