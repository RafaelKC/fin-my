import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { sessao } from '../../../core/auth/testing';
import { redefinirPreferenciasParaTeste } from '../../../core/i18n/preferencias';
import { PerfilEspaco } from './espaco';

describe('PerfilEspaco', () => {
  let fixture: ComponentFixture<PerfilEspaco>;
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
      imports: [PerfilEspaco],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    auth.startSession(sessao());
    fixture = TestBed.createComponent(PerfilEspaco);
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

  it('renomeia o Espaço (PATCH /tenant) e o novo nome vai para a sessão (topo)', () => {
    preencher('#espaco', 'Casa da Ana');
    enviar(ids('titulo-espaco'));

    const req = http.expectOne('/api/v1/tenant');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ name: 'Casa da Ana' });
    req.flush({ id: 't1', name: 'Casa da Ana', role: 'owner' });
    fixture.detectChanges();

    expect(auth.tenant()?.name).toBe('Casa da Ana');
    expect(el.querySelector('[data-testid="espaco-salvo"]')).not.toBeNull();
  });

  it('nome do Espaço vazio explica o problema e não chama a API', () => {
    preencher('#espaco', '');
    enviar(ids('titulo-espaco'));

    expect(el.textContent).toContain('Informe o nome do Espaço.');
    http.expectNone('/api/v1/tenant');
  });

  it('preenche o nome atual e mostra a exportação em CSV', () => {
    expect(el.querySelector<HTMLInputElement>('#espaco')!.value).toBe('Espaço da Ana');
    expect(el.querySelector('#titulo-exportar')).not.toBeNull();
  });
});
