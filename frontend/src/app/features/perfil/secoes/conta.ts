import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TPipe, t } from '@/core/i18n';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { Icone } from '@/shared/ui/icone';
import { ApiClient } from '../../../core/api/api-client';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantDto, UserDto } from '../../../core/auth/session';
import { asProblem, mensagemDoCampo, problemMessage } from '../../../core/errors/problem-details';
import { mensagemDeCampo } from './mensagem-de-campo';
import { PixCobrancas } from './pix-cobrancas';

export const NOME_MAX = 60;
export const SENHA_MIN = 8;
export const SENHA_MAX = 128;

type CampoSenha = 'currentPassword' | 'newPassword';

/** Perfil › Conta (`/perfil/conta`, US5): e-mail, nome, Pix das cobranças, trocar senha e sair. */
@Component({
  selector: 'app-perfil-conta',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ZardButtonComponent, CampoDirective, ReactiveFormsModule, Icone, PixCobrancas],
  templateUrl: './conta.html',
  styleUrl: './secao.scss',
})
export class PerfilConta {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly email = this.auth.user()?.email ?? '';
  protected readonly nomeMax = NOME_MAX;
  protected readonly senhaMin = SENHA_MIN;
  protected readonly senhaMax = SENHA_MAX;

  protected readonly formNome = this.fb.group({
    name: [this.auth.user()?.name ?? '', [Validators.required, Validators.maxLength(NOME_MAX)]],
  });
  protected readonly formSenha = this.fb.group({
    currentPassword: ['', [Validators.required]],
    newPassword: ['', [Validators.required, Validators.minLength(SENHA_MIN)]],
  });

  protected readonly tentouNome = signal(false);
  protected readonly salvandoNome = signal(false);
  protected readonly nomeSalvo = signal(false);
  protected readonly erroNome = signal<string | null>(null);

  protected readonly tentouSenha = signal(false);
  protected readonly trocandoSenha = signal(false);
  protected readonly senhaTrocada = signal(false);
  protected readonly senhaVisivel = signal(false);
  protected readonly erroSenhaGeral = signal<string | null>(null);
  protected readonly errosSenhaServidor = signal<Partial<Record<CampoSenha, string>>>({});

  protected readonly saindo = signal(false);

  protected alternarSenha(): void {
    this.senhaVisivel.update((v) => !v);
  }

  protected erroNomeCampo(): string | null {
    const control = this.formNome.controls.name;
    if (!(this.tentouNome() || control.touched) || !control.errors) return null;
    if (control.errors['required']) return t('Informe seu nome.');
    return t('O nome pode ter até {n} caracteres.', { n: NOME_MAX });
  }

  protected erroSenha(campo: CampoSenha): string | null {
    const control = this.formSenha.controls[campo];
    if ((this.tentouSenha() || control.touched) && control.errors) {
      if (control.errors['required'])
        return campo === 'currentPassword'
          ? t('Informe sua senha atual.')
          : t('Informe a nova senha.');
      return t('A senha precisa ter pelo menos {n} caracteres.', { n: SENHA_MIN });
    }
    const doServidor = this.errosSenhaServidor()[campo];
    return doServidor ? mensagemDoCampo(doServidor) : null;
  }

  protected salvarNome(): void {
    this.tentouNome.set(true);
    this.erroNome.set(null);
    this.nomeSalvo.set(false);
    if (this.formNome.invalid || this.salvandoNome()) return;

    this.salvandoNome.set(true);
    this.api
      .patch<{ user: UserDto; tenant: TenantDto }>('/me', {
        name: this.formNome.getRawValue().name.trim(),
      })
      .subscribe({
        next: ({ user }) => {
          this.salvandoNome.set(false);
          this.auth.updateProfile({ user });
          this.formNome.reset({ name: user.name });
          this.tentouNome.set(false);
          this.nomeSalvo.set(true);
        },
        error: (error: unknown) => {
          this.salvandoNome.set(false);
          this.erroNome.set(mensagemDeCampo(error, 'name'));
        },
      });
  }

  protected trocarSenha(): void {
    this.tentouSenha.set(true);
    this.erroSenhaGeral.set(null);
    this.errosSenhaServidor.set({});
    this.senhaTrocada.set(false);
    if (this.formSenha.invalid || this.trocandoSenha()) return;

    this.trocandoSenha.set(true);
    this.api.post<void>('/me/password', this.formSenha.getRawValue()).subscribe({
      next: () => {
        this.trocandoSenha.set(false);
        this.formSenha.reset();
        this.tentouSenha.set(false);
        this.senhaTrocada.set(true);
      },
      error: (error: unknown) => {
        this.trocandoSenha.set(false);
        const problem = asProblem(error);
        if (problem?.code === 'current_password_incorrect') {
          this.errosSenhaServidor.set({
            currentPassword: problemMessage(error) || t('A senha atual está incorreta.'),
          });
          return;
        }
        const campos: Partial<Record<CampoSenha, string>> = {};
        for (const [chave, mensagens] of Object.entries(problem?.errors ?? {})) {
          const campo = (chave.charAt(0).toLowerCase() + chave.slice(1)) as CampoSenha;
          if (campo in this.formSenha.controls && mensagens[0]) campos[campo] = mensagens[0];
        }
        if (Object.keys(campos).length > 0) this.errosSenhaServidor.set(campos);
        else this.erroSenhaGeral.set(problemMessage(error));
      },
    });
  }

  protected sair(): void {
    if (this.saindo()) return;
    this.saindo.set(true);
    // `logout()` descarta a sessão local e vai para `/entrar` mesmo se a API falhar.
    this.auth.logout().subscribe({ error: () => undefined });
  }
}
