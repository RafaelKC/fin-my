import { AppAndroid } from './app-android';
import { ConectarClaude } from './conectar-claude';
import { NotificacoesBanco } from './notificacoes-banco';
import { MAX_NA_BARRA, NavegacaoService } from '../../core/navegacao/navegacao.service';
import { ACENTOS, AcentoService, iconeDoAcento } from '../../core/tema/acento.service';
import { EDarkModes, ZardDarkMode } from '@/shared/services/dark-mode';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Icone } from '@/shared/ui/icone';
import { ApiClient } from '../../core/api/api-client';
import { DevicePrefsService, HomeScreen } from '../../core/prefs/device-prefs.service';
import { AuthService } from '../../core/auth/auth.service';
import { TenantDto, UserDto } from '../../core/auth/session';
import { asProblem, mensagemDoCampo, problemMessage } from '../../core/errors/problem-details';
import { AplicativosConectados } from './aplicativos-conectados';
import { ExportarLancamentos } from './exportar-lancamentos';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { FORMATOS_DATA, FormatoData, Preferencias, TPipe, t, traduzivel } from '@/core/i18n';
import { PreferenciasService } from '../../core/i18n/preferencias.service';
import { dicaFormato } from '@/shared/campo-data/formato-data';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';

export const NOME_MAX = 60;
export const SENHA_MIN = 8;
export const SENHA_MAX = 128;

type CampoSenha = 'currentPassword' | 'newPassword';

/** Tela `/perfil` (US5, contracts/ui-rotas.md): nome, nome do Espaço, trocar senha e sair. */
@Component({
  selector: 'app-perfil-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ZardNativeSelectDirective,TPipe, 
    ConectarClaude,
    AppAndroid,
    ZardButtonComponent,
    CampoDirective,
    ReactiveFormsModule,
    Icone,
    AplicativosConectados,
    ExportarLancamentos,
    NotificacoesBanco,
  ],
  templateUrl: './perfil.page.html',
  styleUrl: './perfil.page.scss',
})
export class PerfilPage {
  protected readonly acento = inject(AcentoService);
  protected readonly navegacao = inject(NavegacaoService);
  protected readonly maxNaBarra = MAX_NA_BARRA;
  protected readonly acentos = ACENTOS;
  protected readonly iconeDoAcento = iconeDoAcento;
  /** Tema claro/escuro/sistema (Zard), guardado no aparelho. */
  protected readonly tema = inject(ZardDarkMode);
  protected readonly temas = [
    { valor: EDarkModes.SYSTEM, rotulo: traduzivel('Do sistema') },
    { valor: EDarkModes.LIGHT, rotulo: traduzivel('Claro') },
    { valor: EDarkModes.DARK, rotulo: traduzivel('Escuro') },
  ] as const;

  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly prefs = inject(DevicePrefsService);

  protected readonly email = this.auth.user()?.email ?? '';
  protected readonly nomeMax = NOME_MAX;
  protected readonly senhaMin = SENHA_MIN;
  protected readonly senhaMax = SENHA_MAX;

  protected readonly formNome = this.fb.group({
    name: [this.auth.user()?.name ?? '', [Validators.required, Validators.maxLength(NOME_MAX)]],
  });
  protected readonly formEspaco = this.fb.group({
    name: [this.auth.tenant()?.name ?? '', [Validators.required, Validators.maxLength(NOME_MAX)]],
  });
  protected readonly formSenha = this.fb.group({
    currentPassword: ['', [Validators.required]],
    newPassword: ['', [Validators.required, Validators.minLength(SENHA_MIN)]],
  });

  protected readonly tentouNome = signal(false);
  protected readonly salvandoNome = signal(false);
  protected readonly nomeSalvo = signal(false);
  protected readonly erroNome = signal<string | null>(null);

  protected readonly tentouEspaco = signal(false);
  protected readonly salvandoEspaco = signal(false);
  protected readonly espacoSalvo = signal(false);
  protected readonly erroEspaco = signal<string | null>(null);

  protected readonly tentouSenha = signal(false);
  protected readonly trocandoSenha = signal(false);
  protected readonly senhaTrocada = signal(false);
  protected readonly senhaVisivel = signal(false);
  protected readonly erroSenhaGeral = signal<string | null>(null);
  protected readonly errosSenhaServidor = signal<Partial<Record<CampoSenha, string>>>({});

  protected readonly saindo = signal(false);

  /** Idioma, formato de data e separador decimal: da conta (servidor), valem em todos os aparelhos. */
  private readonly prefsConta = inject(PreferenciasService);
  protected readonly preferencias = this.prefsConta.atuais;
  protected readonly formatosData = FORMATOS_DATA;
  protected readonly salvandoPreferencias = signal(false);
  protected readonly erroPreferencias = signal<string | null>(null);

  /** `dd/mm/aaaa (31/12/2026)`: o formato e um exemplo. */
  protected rotuloFormatoData(formato: FormatoData): string {
    const exemplo = { 'dd/MM/yyyy': '31/12/2026', 'MM/dd/yyyy': '12/31/2026', 'yyyy-MM-dd': '2026-12-31' }[
      formato
    ];
    return `${dicaFormato(formato)} (${exemplo})`;
  }

  protected escolherPreferencia(campo: keyof Preferencias, evento: Event): void {
    const valor = (evento.target as HTMLSelectElement).value;
    if (valor === this.preferencias()[campo]) return;
    this.salvandoPreferencias.set(true);
    this.erroPreferencias.set(null);
    this.prefsConta.salvar({ [campo]: valor } as Partial<Preferencias>).subscribe({
      next: () => this.salvandoPreferencias.set(false),
      error: (error: unknown) => {
        this.salvandoPreferencias.set(false);
        this.erroPreferencias.set(problemMessage(error));
        // Volta o select para o valor que continua valendo.
        (evento.target as HTMLSelectElement).value = this.preferencias()[campo];
      },
    });
  }

  /** Tela inicial do aparelho (006 FR-006): fica só neste aparelho. */
  protected readonly telaInicial = signal<HomeScreen>(this.prefs.homeScreen());

  protected escolherTelaInicial(tela: HomeScreen): void {
    this.prefs.setHomeScreen(tela);
    this.telaInicial.set(tela);
  }

  protected alternarSenha(): void {
    this.senhaVisivel.update((v) => !v);
  }

  protected erroNomeCampo(form: 'nome' | 'espaco'): string | null {
    const [grupo, tentou] =
      form === 'nome'
        ? [this.formNome, this.tentouNome()]
        : [this.formEspaco, this.tentouEspaco()];
    const control = grupo.controls.name;
    if (!(tentou || control.touched) || !control.errors) return null;
    if (control.errors['required']) {
      return form === 'nome' ? t('Informe seu nome.') : t('Informe o nome do Espaço.');
    }
    return form === 'nome'
      ? t('O nome pode ter até {n} caracteres.', { n: NOME_MAX })
      : t('O nome do Espaço pode ter até {n} caracteres.', { n: NOME_MAX });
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

  protected salvarEspaco(): void {
    this.tentouEspaco.set(true);
    this.erroEspaco.set(null);
    this.espacoSalvo.set(false);
    if (this.formEspaco.invalid || this.salvandoEspaco()) return;

    this.salvandoEspaco.set(true);
    this.api
      .patch<TenantDto>('/tenant', { name: this.formEspaco.getRawValue().name.trim() })
      .subscribe({
        next: (tenant) => {
          this.salvandoEspaco.set(false);
          this.auth.updateProfile({ tenant });
          this.formEspaco.reset({ name: tenant.name });
          this.tentouEspaco.set(false);
          this.espacoSalvo.set(true);
        },
        error: (error: unknown) => {
          this.salvandoEspaco.set(false);
          this.erroEspaco.set(mensagemDeCampo(error, 'name'));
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

function mensagemDeCampo(error: unknown, campo: string): string {
  const mensagens = asProblem(error)?.errors?.[campo];
  return mensagens?.[0] ? mensagemDoCampo(mensagens[0]) : problemMessage(error);
}
