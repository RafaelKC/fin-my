import { expect, type Page } from '@playwright/test';

/** Vai para um item da navegação principal; no celular, "Painel", "Carteiras", "Recorrências" e "Perfil" ficam em "Mais". */
export async function irPara(page: Page, rotulo: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Principal' });
  const mais = nav.getByTestId('mais');
  if (
    (rotulo === 'Painel' ||
      rotulo === 'Planejamento' ||
      rotulo === 'Carteiras' ||
      rotulo === 'Recorrências' ||
      rotulo === 'Busca' ||
      rotulo === 'Tags' ||
      rotulo === 'Perfil') &&
    (await mais.isVisible())
  ) {
    await mais.click();
    await expect(mais).toHaveAttribute('aria-expanded', 'true');
  }
  await nav.getByRole('link', { name: rotulo }).click();
}

/**
 * O primeiro uso do formulário rápido abre em "Cartão" (003 FR-010). Os testes de Saída/Entrada/
 * Transferência partem do último tipo "Saída": grava a preferência do aparelho se ainda não houver.
 */
export async function comecarEmSaida(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('finmy.prefs.v1') ?? '{}') as Record<
        string,
        unknown
      >;
      if (prefs['lastKind'] === undefined) {
        localStorage.setItem('finmy.prefs.v1', JSON.stringify({ ...prefs, lastKind: 'expense' }));
      }
    } catch {
      // armazenamento indisponível: segue com o padrão
    }
  });
}

/**
 * A visão do mês abre no extrato (issue #247). Os testes das listas Entradas/Saídas/Transferências
 * gravam a escolha "Por tipo" no aparelho antes de abrir a página.
 */
export async function mesPorTipo(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('finmy.prefs.v1') ?? '{}') as Record<
        string,
        unknown
      >;
      if (prefs['monthLayout'] === undefined) {
        localStorage.setItem('finmy.prefs.v1', JSON.stringify({ ...prefs, monthLayout: 'tipo' }));
      }
    } catch {
      // armazenamento indisponível: segue com o padrão
    }
  });
}

/** Abre o painel "Filtros" da visão do mês (recolhido num botão). */
export async function abrirFiltrosDoMes(page: Page): Promise<void> {
  await page.getByTestId('filtros-abrir').click();
  await expect(page.getByRole('dialog', { name: 'Filtros' })).toBeVisible();
}

/** "Aplicar" no painel de filtros do mês: as escolhas só valem a partir daqui. */
export async function aplicarFiltrosDoMes(page: Page): Promise<void> {
  await page.getByTestId('filtros-aplicar').click();
  await expect(page.getByRole('dialog', { name: 'Filtros' })).toHaveCount(0);
}

/** Abre "Detalhes do mês" (a tabela Previsto | Realizado fica recolhida por padrão). */
export async function abrirDetalhesDoMes(page: Page): Promise<void> {
  const alternar = page.getByTestId('detalhes-alternar');
  if ((await alternar.getAttribute('aria-expanded')) !== 'true') await alternar.click();
  await expect(page.getByTestId('resumo')).toBeVisible();
}

/**
 * O campo de valor abre no modo centavos (dígitos entram pela direita). Para digitar uma conta
 * (`29+73,2`), liga o modo calculadora pelo botão ao lado do campo; a escolha fica no aparelho.
 */
export async function usarCalculadora(page: Page): Promise<void> {
  const botao = page.getByRole('button', { name: /^(Modo calculadora|Calculator mode)$/ });
  if ((await botao.getAttribute('aria-pressed')) !== 'true') await botao.click();
  await expect(botao).toHaveAttribute('aria-pressed', 'true');
}
