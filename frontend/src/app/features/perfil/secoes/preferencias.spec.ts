import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { problema, sessao } from '../../../core/auth/testing';
import { redefinirPreferenciasParaTeste } from '../../../core/i18n/preferencias';
import { PerfilPreferencias } from './preferencias';

describe('PerfilPreferencias', () => {
  let fixture: ComponentFixture<PerfilPreferencias>;
  let http: HttpTestingController;
  let auth: AuthService;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PerfilPreferencias],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    auth.startSession(sessao());
    fixture = TestBed.createComponent(PerfilPreferencias);
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    http.match((r) => r.url.startsWith('/api/v1/categories'));
    http.verify();
    // A preferência de tela inicial grava em localStorage; não deixa vazar para outros testes.
    localStorage.clear();
    redefinirPreferenciasParaTeste();
  });

  it('idioma e formatos: mostra o padrão e trocar o idioma grava em PATCH /me e traduz na hora', () => {
    const idioma = el.querySelector<HTMLSelectElement>('[data-testid="pref-idioma"]')!;
    expect(idioma.value).toBe('pt-BR');
    expect(el.querySelector<HTMLSelectElement>('[data-testid="pref-data"]')!.value).toBe(
      'dd/MM/yyyy',
    );
    expect(el.querySelector<HTMLSelectElement>('[data-testid="pref-decimal"]')!.value).toBe(
      'comma',
    );

    idioma.value = 'en';
    idioma.dispatchEvent(new Event('change'));
    const req = http.expectOne('/api/v1/me');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ language: 'en' });
    req.flush({
      user: {
        ...sessao().user,
        preferences: { language: 'en', dateFormat: 'dd/MM/yyyy', decimalSeparator: 'comma' },
      },
      tenant: sessao().tenant,
    });
    fixture.detectChanges();

    expect(el.querySelector('#titulo-idioma')!.textContent).toContain('Language and formats');
    expect(auth.user()?.preferences?.language).toBe('en');
  });

  it('idioma e formatos: erro da API mostra a mensagem e mantém a escolha anterior', () => {
    const decimal = el.querySelector<HTMLSelectElement>('[data-testid="pref-decimal"]')!;
    decimal.value = 'dot';
    decimal.dispatchEvent(new Event('change'));
    const { body, opts } = problema(
      422,
      'validation_failed',
      'Separador decimal inválido. Use comma ou dot.',
    );
    http.expectOne('/api/v1/me').flush(body, opts);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="erro-preferencias"]')!.textContent).toContain(
      'Separador decimal inválido',
    );
    expect(decimal.value).toBe('comma');
  });

  it('tela inicial: Mês por padrão; escolher Painel grava a preferência do aparelho (FR-006)', () => {
    localStorage.removeItem('finmy.prefs.v1');
    const mes = el.querySelector<HTMLInputElement>('[data-testid="tela-inicial-mes"]')!;
    const painel = el.querySelector<HTMLInputElement>('[data-testid="tela-inicial-painel"]')!;
    expect(mes.checked).toBe(true);
    painel.click();
    fixture.detectChanges();
    expect(painel.checked).toBe(true);
    expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!).homeScreen).toBe('painel');
    mes.click();
    expect(JSON.parse(localStorage.getItem('finmy.prefs.v1')!).homeScreen).toBe('mes');
  });

  it('tema e cor de destaque ficam juntos em Aparência', () => {
    expect(el.querySelector('#titulo-tema')!.textContent).toContain('Aparência');
    expect(el.querySelector('[data-testid="tema-dark"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="nav-lista"]')).not.toBeNull();
  });
});
