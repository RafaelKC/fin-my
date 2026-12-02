import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FORMATOS_DATA, FormatoData, Preferencias, TPipe, traduzivel } from '@/core/i18n';
import { ZardNativeSelectDirective } from '@/shared/components/native-select';
import { dicaFormato } from '@/shared/campo-data/formato-data';
import { EDarkModes, ZardDarkMode } from '@/shared/services/dark-mode';
import { Icone } from '@/shared/ui/icone';
import { problemMessage } from '../../../core/errors/problem-details';
import { PreferenciasService } from '../../../core/i18n/preferencias.service';
import { MAX_NA_BARRA, NavegacaoService } from '../../../core/navegacao/navegacao.service';
import { DevicePrefsService, HomeScreen } from '../../../core/prefs/device-prefs.service';
import { ACENTOS, AcentoService, iconeDoAcento } from '../../../core/tema/acento.service';

/**
 * Perfil › Preferências (`/perfil/preferencias`): idioma e formatos (da conta, valem em todos os aparelhos) e, só neste
 * aparelho, aparência (tema e cor de destaque), tela inicial e barra de navegação.
 */
@Component({
  selector: 'app-perfil-preferencias',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TPipe, ZardNativeSelectDirective, Icone],
  templateUrl: './preferencias.html',
  styleUrl: './secao.scss',
})
export class PerfilPreferencias {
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

  private readonly prefs = inject(DevicePrefsService);

  /** Idioma, formato de data e separador decimal: da conta (servidor), valem em todos os aparelhos. */
  private readonly prefsConta = inject(PreferenciasService);
  protected readonly preferencias = this.prefsConta.atuais;
  protected readonly formatosData = FORMATOS_DATA;
  protected readonly salvandoPreferencias = signal(false);
  protected readonly erroPreferencias = signal<string | null>(null);

  /** `dd/mm/aaaa (31/12/2026)`: o formato e um exemplo. */
  protected rotuloFormatoData(formato: FormatoData): string {
    const exemplo = {
      'dd/MM/yyyy': '31/12/2026',
      'MM/dd/yyyy': '12/31/2026',
      'yyyy-MM-dd': '2026-12-31',
    }[formato];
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
}
