import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { problema, sessao } from '../../../core/auth/testing';
import { redefinirPreferenciasParaTeste } from '../../../core/i18n/preferencias';
import { PerfilConta } from './conta';

describe('PerfilConta', () => {
  let fixture: ComponentFixture<PerfilConta>;
  let http: HttpTestingController;
  let auth: AuthService;
  let el: HTMLElement;

  const preencher = (id: string, valor: string) => {
    const campo = el.querySelector<HTMLInputElement>(id)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
  };
  const enviar = (formulario: string) => {
    el.querySelector<HTMLFormElement>(formulario)!
      .querySelector<HTMLButtonElement>('button[type="submit"]')!
      .click();
    fixture.detectChanges();
  };
  const ids = (id: string) => `section[aria-labelledby="${id}"] form`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PerfilConta],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    auth.startSession(sessao());
    fixture = TestBed.createComponent(PerfilConta);
    el = fixture.nativeElement;
    fixture.detectChanges();
    // Seção "Pix para cobranças" (pix-cobrancas.spec.ts cobre o resto).
    http.expectOne('/api/v1/me/pix').flush({ key: null, name: null, city: null });
    fixture.detectChanges();
  });

  afterEach(() => {
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
    // A preferência de tela inicial grava em localStorage; não deixa vazar para outros testes.
    localStorage.clear();
    redefinirPreferenciasParaTeste();
  });

  it('mostra o e-mail e preenche o nome atual', () => {
    expect(el.querySelector('[data-testid="email-da-conta"]')!.textContent).toContain(
      'ana@example.com',
    );
    expect(el.querySelector<HTMLInputElement>('#nome')!.value).toBe('Ana');
  });

  it('nome vazio explica o problema e não chama a API', () => {
    preencher('#nome', '   ');
    el.querySelector<HTMLInputElement>('#nome')!.value = '';
    el.querySelector('#nome')!.dispatchEvent(new Event('input'));
    enviar(ids('titulo-nome'));

    expect(el.textContent).toContain('Informe seu nome.');
    http.expectNone('/api/v1/me');
  });

  it('salva o nome (PATCH /me) e reflete na sessão', () => {
    preencher('#nome', ' Ana Souza ');
    enviar(ids('titulo-nome'));

    const req = http.expectOne('/api/v1/me');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ name: 'Ana Souza' });
    req.flush({
      user: { id: 'u1', name: 'Ana Souza', email: 'ana@example.com' },
      tenant: sessao().tenant,
    });
    fixture.detectChanges();

    expect(auth.user()?.name).toBe('Ana Souza');
    expect(el.querySelector('[data-testid="nome-salvo"]')).not.toBeNull();
  });

  it('erro de validação (422) do nome aparece e a sessão não muda', () => {
    preencher('#nome', 'Outra');
    enviar(ids('titulo-nome'));
    const { body, opts } = problema(422, 'validation_failed', 'Dados inválidos.');
    http.expectOne('/api/v1/me').flush({ ...body, errors: { name: ['Nome inválido.'] } }, opts);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="erro-nome"]')!.textContent).toContain('Nome inválido.');
    expect(auth.user()?.name).toBe('Ana');
  });

  it('senha nova curta não chama a API', () => {
    preencher('#senha-atual', 'senha-antiga');
    preencher('#senha-nova', '1234567');
    enviar(ids('titulo-senha'));

    expect(el.textContent).toContain('A senha precisa ter pelo menos 8 caracteres.');
    http.expectNone('/api/v1/me/password');
  });

  it('troca a senha (204), limpa os campos e confirma', () => {
    preencher('#senha-atual', 'senha-antiga');
    preencher('#senha-nova', 'senha-nova-1');
    enviar(ids('titulo-senha'));

    const req = http.expectOne('/api/v1/me/password');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      currentPassword: 'senha-antiga',
      newPassword: 'senha-nova-1',
    });
    req.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="senha-trocada"]')!.textContent).toContain(
      'outras sessões foram encerradas',
    );
    expect(el.querySelector<HTMLInputElement>('#senha-atual')!.value).toBe('');
    expect(el.querySelector<HTMLInputElement>('#senha-nova')!.value).toBe('');
  });

  it('senha atual errada (422 current_password_incorrect) aparece junto do campo', () => {
    preencher('#senha-atual', 'errada-123');
    preencher('#senha-nova', 'senha-nova-1');
    enviar(ids('titulo-senha'));
    const { body, opts } = problema(422, 'current_password_incorrect', 'Senha atual incorreta.');
    http.expectOne('/api/v1/me/password').flush(body, opts);
    fixture.detectChanges();

    expect(el.querySelector('#senha-atual-erro')!.textContent).toContain('Senha atual incorreta.');
    expect(el.querySelector('[data-testid="senha-trocada"]')).toBeNull();
  });

  it('Sair chama /auth/logout e leva para /entrar', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    el.querySelector<HTMLButtonElement>('button.sair')!.click();

    http.expectOne('/api/v1/auth/logout').flush(null, { status: 204, statusText: 'No Content' });

    expect(auth.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/entrar']);
  });
});
