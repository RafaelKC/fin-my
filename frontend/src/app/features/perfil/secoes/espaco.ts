import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TPipe, t } from '@/core/i18n';
import { ZardButtonComponent } from '@/shared/components/button';
import { CampoDirective } from '@/shared/ui/campo.directive';
import { ApiClient } from '../../../core/api/api-client';
import { AuthService } from '../../../core/auth/auth.service';
import { TenantDto } from '../../../core/auth/session';
import { ExportarLancamentos } from '../exportar-lancamentos';
import { NOME_MAX } from './conta';
import { mensagemDeCampo } from './mensagem-de-campo';

/** Perfil › Espaço (`/perfil/espaco`): nome do Espaço (aparece no topo) e exportar os lançamentos em CSV. */
@Component({
  selector: 'app-perfil-espaco',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ZardButtonComponent, CampoDirective, ReactiveFormsModule, ExportarLancamentos],
  templateUrl: './espaco.html',
  styleUrl: './secao.scss',
})
export class PerfilEspaco {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);

  protected readonly nomeMax = NOME_MAX;
  protected readonly formEspaco = inject(FormBuilder).nonNullable.group({
    name: [this.auth.tenant()?.name ?? '', [Validators.required, Validators.maxLength(NOME_MAX)]],
  });

  protected readonly tentouEspaco = signal(false);
  protected readonly salvandoEspaco = signal(false);
  protected readonly espacoSalvo = signal(false);
  protected readonly erroEspaco = signal<string | null>(null);

  protected erroNomeCampo(): string | null {
    const control = this.formEspaco.controls.name;
    if (!(this.tentouEspaco() || control.touched) || !control.errors) return null;
    if (control.errors['required']) return t('Informe o nome do Espaço.');
    return t('O nome do Espaço pode ter até {n} caracteres.', { n: NOME_MAX });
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
}
