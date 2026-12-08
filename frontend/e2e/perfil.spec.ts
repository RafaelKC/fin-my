import { expect, test, type Page } from '@playwright/test';
import { dispensarGuiaSeAberto } from './espaco-novo';
import { irPara } from './navegacao';

const sessao = {
  accessToken: 'token',
  accessTokenExpiresAt: '2099-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Ana', email: 'ana@example.com' },
  tenant: { id: 't1', name: 'Espaço da Ana', role: 'owner' },
};

async function comSessao(page: Page) {
  await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ json: sessao }));
}

test.describe('perfil e sair (US5) — API simulada', () => {
  test.beforeEach(async ({ page }) => {
    await comSessao(page);
  });

  test('altera o nome do Espaço e o topo reflete', async ({ page }) => {
    let corpo: unknown;
    await page.route('**/api/v1/tenant', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ json: { ...sessao.tenant, name: 'Casa da Ana' } });
    });

    await page.goto('/perfil/espaco');
    await expect(page.getByTestId('nome-do-espaco')).toHaveText('Espaço da Ana');
    await page.getByLabel('Nome do Espaço').fill('Casa da Ana');
    await page.getByRole('button', { name: 'Salvar Espaço' }).click();

    await expect(page.getByTestId('espaco-salvo')).toBeVisible();
    await expect(page.getByTestId('nome-do-espaco')).toHaveText('Casa da Ana');
    expect(corpo).toEqual({ name: 'Casa da Ana' });
  });

  test('altera o nome do usuário', async ({ page }) => {
    let corpo: unknown;
    await page.route('**/api/v1/me', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({
        json: { user: { ...sessao.user, name: 'Ana Souza' }, tenant: sessao.tenant },
      });
    });

    await page.goto('/perfil/conta');
    await page.getByLabel('Nome', { exact: true }).fill('Ana Souza');
    await page.getByRole('button', { name: 'Salvar nome' }).click();

    await expect(page.getByTestId('nome-salvo')).toBeVisible();
    expect(corpo).toEqual({ name: 'Ana Souza' });
  });

  test('troca a senha (204)', async ({ page }) => {
    let corpo: unknown;
    await page.route('**/api/v1/me/password', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    });

    await page.goto('/perfil/conta');
    await page.getByLabel('Senha atual').fill('senha-antiga-1');
    await page.getByLabel('Nova senha').fill('senha-nova-123');
    await page.getByRole('button', { name: 'Trocar senha' }).click();

    await expect(page.getByTestId('senha-trocada')).toBeVisible();
    expect(corpo).toEqual({ currentPassword: 'senha-antiga-1', newPassword: 'senha-nova-123' });
  });

  test('senha atual errada (422) mostra o erro no campo', async ({ page }) => {
    await page.route('**/api/v1/me/password', (route) =>
      route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        json: {
          status: 422,
          code: 'current_password_incorrect',
          detail: 'A senha atual está incorreta.',
        },
      }),
    );

    await page.goto('/perfil/conta');
    await page.getByLabel('Senha atual').fill('errada-12345');
    await page.getByLabel('Nova senha').fill('senha-nova-123');
    await page.getByRole('button', { name: 'Trocar senha' }).click();

    await expect(page.getByText('A senha atual está incorreta.')).toBeVisible();
  });

  test('Sair encerra a sessão e leva a /entrar; /perfil volta a pedir login', async ({ page }) => {
    let saiu = false;
    await page.route('**/api/v1/auth/logout', (route) => {
      saiu = true;
      return route.fulfill({ status: 204 });
    });

    await page.goto('/perfil/conta');
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    expect(saiu).toBe(true);

    // Sem sessão no servidor, o refresh passa a recusar.
    await page.unroute('**/api/v1/auth/refresh');
    await page.route('**/api/v1/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/problem+json',
        json: { status: 401, code: 'unauthorized', detail: 'Sessão inválida.' },
      }),
    );
    await page.goto('/perfil');
    await expect(page).toHaveURL(/\/entrar\?returnUrl=%2Fperfil$/);
  });

  test('organizado em seções: no celular, lista → seção → Voltar; no computador, menu lateral', async ({
    page,
    isMobile,
  }, testInfo) => {
    await page.route('**/api/v1/me/connected-apps', (route) => route.fulfill({ json: [] }));
    await page.goto('/perfil');
    const secoes = page.getByRole('navigation', { name: 'Seções do Perfil' });
    for (const nome of ['Preferências', 'Espaço', 'Cadastros', 'App Android', 'Integrações']) {
      await expect(secoes.getByRole('link', { name: new RegExp(nome) })).toBeVisible();
    }

    if (testInfo.project.name === 'mobile' || isMobile) {
      // Lista: só os atalhos; nada de formulário até abrir a seção.
      await expect(page.getByLabel('Nome', { exact: true })).toHaveCount(0);
      await page.getByTestId('perfil-secao-preferencias').click();
      await expect(page).toHaveURL(/\/perfil\/preferencias$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Preferências' })).toBeFocused();
      await expect(page.getByTestId('pref-idioma')).toBeVisible();
      await expect(secoes).toHaveCount(0);

      // O Voltar do topo (e o do Android, que volta no histórico) leva de volta à lista.
      await page.getByRole('button', { name: 'Voltar para o Perfil' }).click();
      await expect(page).toHaveURL(/\/perfil$/);
      await expect(page.getByTestId('perfil-secao-preferencias')).toBeFocused();
      await page.getByTestId('perfil-secao-integracoes').click();
      await expect(page.getByTestId('url-conector')).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/perfil$/);
      await expect(page.getByTestId('perfil-secao-espaco')).toBeVisible();
    } else {
      // Computador: em /perfil, a Conta já aparece ao lado do menu.
      await expect(secoes.getByRole('link', { name: 'Conta' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
      await secoes.getByRole('link', { name: 'Cadastros' }).click();
      await expect(page).toHaveURL(/\/perfil\/cadastros$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Cadastros' })).toBeVisible();
      await expect(secoes.getByRole('link', { name: 'Cadastros' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.getByTestId('cadastro-carteiras').click();
      await expect(page).toHaveURL(/\/carteiras$/);
    }
  });

  test('no navegador, App Android mostra onde baixar o app', async ({ page }) => {
    await page.goto('/perfil/android');
    await expect(page.getByRole('heading', { level: 1, name: 'App Android' })).toBeVisible();
    await expect(page.getByTestId('baixar-apk')).toBeVisible();
  });
});

// Edge Case da troca de senha com DOIS contextos de navegador (dois aparelhos): ao trocar a
// senha no aparelho A, o aparelho B cai na próxima ação (401 session_revoked → /entrar), e A
// continua logado. Roda contra a stack real (E2E_BASE_URL): usa cadastro, login (T021), refresh
// (T022), troca de senha (T027) e a tela `/entrar` (T023).
test('troca de senha em um aparelho derruba o outro na próxima ação', async ({ browser }) => {
  test.skip(!process.env['E2E_BASE_URL'], 'precisa da stack real (E2E_BASE_URL)');
  const email = `ana+${Date.now()}@example.com`;
  const senhaAntiga = 'senha-antiga-1';
  const senhaNova = 'senha-nova-123';

  const aparelhoA = await browser.newContext();
  const aparelhoB = await browser.newContext();
  const a = await aparelhoA.newPage();
  const b = await aparelhoB.newPage();

  await a.goto('/criar-conta');
  await a.getByLabel('Nome').fill('Ana Souza');
  await a.getByLabel('E-mail').fill(email);
  await a.getByLabel('Senha', { exact: true }).fill(senhaAntiga);
  await a.getByRole('button', { name: 'Criar conta' }).click();
  await dispensarGuiaSeAberto(a);

  await b.goto('/entrar');
  await b.getByLabel('E-mail').fill(email);
  await b.getByLabel('Senha', { exact: true }).fill(senhaAntiga);
  await b.getByRole('button', { name: 'Entrar' }).click();
  await expect(b).toHaveURL(/\/mes\/\d{4}-\d{2}$/);

  await a.goto('/perfil/conta');
  await a.getByLabel('Senha atual').fill(senhaAntiga);
  await a.getByLabel('Nova senha').fill(senhaNova);
  await a.getByRole('button', { name: 'Trocar senha' }).click();
  await expect(a.getByTestId('senha-trocada')).toBeVisible();

  // Aparelho B: a próxima ação autenticada cai no login. No computador o Perfil já abre em Conta, cuja seção "Pix
  // para cobranças" carrega da API (já é uma); no celular, abrir Integrações (aplicativos conectados) é. O clique pode
  // nem acontecer: a página já foi para o login.
  await irPara(b, 'Perfil');
  await b
    .getByTestId('perfil-secao-integracoes')
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await expect(b).toHaveURL(/\/entrar/);

  // Aparelho A segue logado.
  await a.reload();
  await expect(a).toHaveURL(/\/perfil\/conta$/);

  await aparelhoA.close();
  await aparelhoB.close();
});
