import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { sessao } from '../../../core/auth/testing';
import { PixCobrancas } from './pix-cobrancas';

describe('PixCobrancas', () => {
  let fixture: ComponentFixture<PixCobrancas>;
  let http: HttpTestingController;
  let el: HTMLElement;

  const campo = (id: string) => el.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  const preencher = (id: string, valor: string) => {
    campo(id).value = valor;
    campo(id).dispatchEvent(new Event('input'));
  };
  const salvar = () => {
    el.querySelector<HTMLButtonElement>('[data-testid="salvar-pix"]')!.click();
    fixture.detectChanges();
  };

  function abrir(
    pix = { key: null as string | null, name: null as string | null, city: null as string | null },
  ) {
    fixture = TestBed.createComponent(PixCobrancas);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/v1/me/pix').flush(pix);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PixCobrancas],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthService).startSession(sessao());
  });
  afterEach(() => http.verify());

  it('sem Pix salvo, o nome começa com o da conta', () => {
    abrir();
    expect(campo('pix-chave').value).toBe('');
    expect(campo('pix-nome').value).toBe('Ana');
  });

  it('com chave, pede a cidade antes de chamar a API', () => {
    abrir();
    preencher('pix-chave', 'ana@example.com');
    salvar();
    expect(el.textContent).toContain('Informe a cidade de quem recebe');
    http.expectNone('/api/v1/me/pix');
  });

  it('salva (PUT /me/pix) e confirma; chave vazia remove', () => {
    abrir({ key: 'ana@example.com', name: 'Ana', city: 'Curitiba' });
    expect(campo('pix-cidade').value).toBe('Curitiba');

    preencher('pix-cidade', ' Londrina ');
    salvar();
    const put = http.expectOne('/api/v1/me/pix');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ key: 'ana@example.com', name: 'Ana', city: 'Londrina' });
    put.flush({ key: 'ana@example.com', name: 'Ana', city: 'Londrina' });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="pix-salvo"]')!.textContent).toContain('Pix salvo.');

    preencher('pix-chave', '');
    salvar();
    const remover = http.expectOne('/api/v1/me/pix');
    expect(remover.request.body.key).toBeNull();
    remover.flush({ key: null, name: null, city: null });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="pix-salvo"]')!.textContent).toContain('Pix removido.');
  });
});
