import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TPipe, t } from '@/core/i18n';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { AuthService } from '../../../core/auth/auth.service';
import { asProblem, mensagemDoCampo, problemMessage } from '../../../core/errors/problem-details';
import { SettlementsService } from '../../acertos/settlements.service';
import { PixConfig } from '../../acertos/cobranca/pix';

export const PIX_CHAVE_MAX = 77;
export const PIX_NOME_MAX = 25;
export const PIX_CIDADE_MAX = 15;

type CampoPix = 'key' | 'name' | 'city';

/**
 * Perfil › Conta › Pix para cobranças: chave, nome e cidade que vão no QR Code (e no Pix copia e cola) do extrato da
 * cobrança dos acertos, já com o valor. Chave vazia remove o Pix.
 */
@Component({
  selector: 'app-pix-cobrancas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ZardButtonComponent, CampoDirective, ReactiveFormsModule],
  styleUrl: './secao.scss',
  template: `
    <section class="secao" aria-labelledby="titulo-pix">
      <h2 id="titulo-pix">{{ 'Pix para cobranças' | t }}</h2>
      <p class="ajuda">
        {{
          'Vai no QR Code e no Pix copia e cola do extrato da cobrança, em Acertos, já com o valor.'
            | t
        }}
      </p>
      @if (carregando()) {
        <p role="status">{{ 'Carregando…' | t }}</p>
      } @else {
        <form class="form" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
          @if (erro(); as mensagem) {
            <div class="aviso" role="alert" data-testid="erro-pix">{{ mensagem | t }}</div>
          }
          @if (salvo()) {
            <div class="confirmacao" role="status" data-testid="pix-salvo">
              <p>{{ (form.getRawValue().key.trim() ? 'Pix salvo.' : 'Pix removido.') | t }}</p>
            </div>
          }
          <div class="campo">
            <label for="pix-chave">{{ 'Chave Pix' | t }}</label>
            <input
              appCampo
              id="pix-chave"
              type="text"
              formControlName="key"
              autocomplete="off"
              data-testid="pix-chave"
              [attr.maxlength]="chaveMax"
              [attr.aria-invalid]="erroCampo('key') ? 'true' : null"
              aria-describedby="pix-chave-ajuda pix-chave-erro"
            />
            <span class="ajuda" id="pix-chave-ajuda">{{
              'CPF, CNPJ, e-mail, telefone com +55 e DDD, ou chave aleatória.' | t
            }}</span>
            @if (erroCampo('key'); as mensagem) {
              <span class="erro" id="pix-chave-erro">{{ mensagem | t }}</span>
            }
          </div>
          <div class="campo">
            <label for="pix-nome">{{ 'Nome de quem recebe' | t }}</label>
            <input
              appCampo
              id="pix-nome"
              type="text"
              formControlName="name"
              autocomplete="name"
              data-testid="pix-nome"
              [attr.maxlength]="nomeMax"
              [attr.aria-invalid]="erroCampo('name') ? 'true' : null"
              [attr.aria-describedby]="erroCampo('name') ? 'pix-nome-erro' : null"
            />
            @if (erroCampo('name'); as mensagem) {
              <span class="erro" id="pix-nome-erro">{{ mensagem | t }}</span>
            }
          </div>
          <div class="campo">
            <label for="pix-cidade">{{ 'Cidade' | t }}</label>
            <input
              appCampo
              id="pix-cidade"
              type="text"
              formControlName="city"
              autocomplete="address-level2"
              data-testid="pix-cidade"
              [attr.maxlength]="cidadeMax"
              [attr.aria-invalid]="erroCampo('city') ? 'true' : null"
              [attr.aria-describedby]="erroCampo('city') ? 'pix-cidade-erro' : null"
            />
            @if (erroCampo('city'); as mensagem) {
              <span class="erro" id="pix-cidade-erro">{{ mensagem | t }}</span>
            }
          </div>
          <button
            z-button
            type="submit"
            class="enviar"
            data-testid="salvar-pix"
            [disabled]="salvando()"
          >
            {{ salvando() ? ('Salvando…' | t) : ('Salvar Pix' | t) }}
          </button>
        </form>
      }
    </section>
  `,
})
export class PixCobrancas {
  private readonly service = inject(SettlementsService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly chaveMax = PIX_CHAVE_MAX;
  protected readonly nomeMax = PIX_NOME_MAX;
  protected readonly cidadeMax = PIX_CIDADE_MAX;

  protected readonly form = this.fb.group({ key: '', name: '', city: '' });
  protected readonly carregando = signal(true);
  protected readonly salvando = signal(false);
  protected readonly salvo = signal(false);
  protected readonly tentou = signal(false);
  protected readonly erro = signal<string | null>(null);
  private readonly errosServidor = signal<Partial<Record<CampoPix, string>>>({});

  constructor() {
    this.service.pix().subscribe({
      next: (pix) => {
        this.preencher(pix);
        this.carregando.set(false);
      },
      error: () => {
        this.preencher({ key: null, name: null, city: null });
        this.carregando.set(false);
      },
    });
  }

  protected erroCampo(campo: CampoPix): string | null {
    const { key, name, city } = this.form.getRawValue();
    if (this.tentou() && key.trim() !== '') {
      if (campo === 'name' && name.trim() === '') return t('Informe o nome de quem recebe');
      if (campo === 'city' && city.trim() === '') return t('Informe a cidade de quem recebe');
    }
    const doServidor = this.errosServidor()[campo];
    return doServidor ? mensagemDoCampo(doServidor) : null;
  }

  protected salvar(): void {
    this.tentou.set(true);
    this.erro.set(null);
    this.salvo.set(false);
    this.errosServidor.set({});
    if (this.salvando() || this.erroCampo('name') || this.erroCampo('city')) return;

    const { key, name, city } = this.form.getRawValue();
    this.salvando.set(true);
    this.service
      .salvarPix({ key: key.trim() || null, name: name.trim(), city: city.trim() })
      .subscribe({
        next: (pix) => {
          this.salvando.set(false);
          this.tentou.set(false);
          this.preencher(pix);
          this.salvo.set(true);
        },
        error: (error: unknown) => {
          this.salvando.set(false);
          const campos: Partial<Record<CampoPix, string>> = {};
          for (const [chave, mensagens] of Object.entries(asProblem(error)?.errors ?? {})) {
            if ((chave === 'key' || chave === 'name' || chave === 'city') && mensagens[0])
              campos[chave] = mensagens[0];
          }
          if (Object.keys(campos).length > 0) this.errosServidor.set(campos);
          else this.erro.set(problemMessage(error));
        },
      });
  }

  /** Sem Pix salvo, o nome começa com o da conta (cortado no limite do Pix). */
  private preencher(pix: PixConfig): void {
    this.form.reset({
      key: pix.key ?? '',
      name: pix.name ?? (pix.key ? '' : (this.auth.user()?.name ?? '').slice(0, PIX_NOME_MAX)),
      city: pix.city ?? '',
    });
  }
}
