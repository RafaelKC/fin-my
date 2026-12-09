import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Avisos } from '@/shared/ui/avisos';
import { EntriesService } from '../../features/lancamento/entries.service';
import { OrcamentoAvisoService, textoAvisoOrcamento } from './orcamento-aviso.service';
import { LinhaOrcamento } from './orcamentos.service';

const MERCADO: LinhaOrcamento = {
  categoryId: 'cat-mercado',
  name: 'Mercado',
  icon: 'shopping-cart',
  color: '#2E7D6B',
  budgetCents: 50000,
  spentCents: 41000,
  settledCents: 15000,
  percent: 82,
  level: 'warning',
};

describe('aviso de orçamento', () => {
  it('texto: a partir de 80% e estourado; tranquilo não avisa', () => {
    expect(textoAvisoOrcamento(MERCADO)).toBe(
      'Mercado: já usou 82% do orçamento (R$ 410,00 de R$ 500,00).',
    );
    expect(textoAvisoOrcamento({ ...MERCADO, level: 'over', spentCents: 60000 })).toBe(
      'Mercado: passou do orçamento (R$ 600,00 de R$ 500,00).',
    );
    expect(textoAvisoOrcamento({ ...MERCADO, level: 'ok', percent: 30 })).toBeNull();
  });

  it('Saída com categoria lançada consulta o orçamento do mês e avisa', () => {
    const abertos: string[] = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Avisos, useValue: { open: (m: string) => abertos.push(m) } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(OrcamentoAvisoService).iniciar();
    const entries = TestBed.inject(EntriesService);

    entries
      .create(
        {
          kind: 'expense',
          description: 'Feira',
          amount: '50',
          date: '2026-03-05',
          walletId: 'w',
          categoryId: 'cat-mercado',
        } as never,
        'k',
      )
      .subscribe();
    http.expectOne('/api/v1/entries').flush({
      id: 'e1',
      kind: 'expense',
      referenceMonth: '2026-03',
      categoryId: 'cat-mercado',
    });
    http.expectOne('/api/v1/budgets/2026-03').flush({ month: '2026-03', lines: [MERCADO] });

    // Sem categoria: nada a consultar.
    entries.create({ kind: 'expense' } as never, 'k2').subscribe();
    http
      .expectOne('/api/v1/entries')
      .flush({ id: 'e2', kind: 'expense', referenceMonth: '2026-03', categoryId: null });

    expect(abertos).toEqual(['Mercado: já usou 82% do orçamento (R$ 410,00 de R$ 500,00).']);
    http.verify();
  });
});
