import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { TPipe, t } from '@/core/i18n';
import { ZardButtonComponent } from '@/shared/components/button';
import { ZardDialogFooterComponent, ZardDialogTitleComponent } from '@/shared/components/dialog';
import { Avisos } from '@/shared/ui/avisos';
import { DADOS_DIALOGO, DialogoRef } from '@/shared/ui/dialogo';
import { Icone } from '@/shared/ui/icone';
import { problemMessage } from '../../../core/errors/problem-details';
import { BrlPipe, formatBrl, monthLabel, today } from '../../../core/money';
import { formatarData } from '../../mes/mes-logic';
import { PendingChargeItem, SettlementRow } from '../settlement.models';
import { SettlementsService } from '../settlements.service';
import {
  agruparPorMes,
  chaveItem,
  intervaloDeMeses,
  selecionados,
  totalCentavos,
} from './cobranca-logic';
import { CompartilharService } from './compartilhar.service';
import { DadosExtrato, desenharExtrato } from './extrato-imagem';
import { PixConfig, pixCompleto, pixCopiaECola } from './pix';

export interface CobrancaData {
  row: SettlementRow;
  /** Mês aberto nos Acertos (`AAAA-MM`): pendentes até ele. */
  month: string;
}

/**
 * `null` = fechou sem lançar; `itens` = lançar a cobrança desses gastos; `[]` = lançar sem vínculo (não havia gastos
 * pendentes para escolher, como nas cobranças de antes do extrato).
 */
export type CobrancaResultado = { itens: PendingChargeItem[] } | null;

/**
 * "Gerar cobrança" dos Acertos: lista os gastos ainda não cobrados da tag (o mês aberto e meses anteriores com A cobrar),
 * todos marcados. Com os marcados, compartilha o extrato (imagem com o QR Code do Pix já com o valor e o Pix copia e cola
 * como texto), copia o Pix ou lança a cobrança, que fica ligada a esses gastos.
 */
@Component({
  selector: 'app-cobranca-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TPipe,
    BrlPipe,
    Icone,
    RouterLink,
    ZardButtonComponent,
    ZardDialogFooterComponent,
    ZardDialogTitleComponent,
  ],
  styleUrl: './cobranca.dialog.scss',
  template: `
    <h2 z-dialog-title>{{ 'Cobrar {nome}' | t: { nome: data.row.tagName } }}</h2>
    <div class="dialogo-corpo">
      @if (erro(); as mensagem) {
        <p class="erro" role="alert" data-testid="cobranca-erro">{{ mensagem | t }}</p>
      } @else if (itens() === null) {
        <p role="status">{{ 'Carregando…' | t }}</p>
      } @else if (itens()!.length === 0) {
        <p data-testid="cobranca-sem-itens">
          {{
            'Não há gastos pendentes para escolher. Você pode lançar a cobrança de {valor} mesmo assim.'
              | t: { valor: (data.row.toChargeCents | brl) }
          }}
        </p>
      } @else {
        <p class="ajuda">
          {{ 'Desmarque o que não vai cobrar agora. O que ficar de fora continua pendente.' | t }}
        </p>
        <div class="barra">
          <span data-testid="cobranca-contagem">{{
            '{n} de {total} marcados' | t: { n: marcados().size, total: itens()!.length }
          }}</span>
          <button type="button" class="link" data-testid="cobranca-todos" (click)="alternarTodos()">
            {{ (todosMarcados() ? 'Desmarcar todos' : 'Marcar todos') | t }}
          </button>
        </div>
        @for (g of grupos(); track g.month) {
          <section class="grupo" [attr.data-mes]="g.month">
            <h3>{{ rotuloMes(g.month) }}</h3>
            <ul>
              @for (i of g.itens; track chave(i)) {
                <li>
                  <label data-testid="cobranca-item">
                    <input
                      type="checkbox"
                      [checked]="marcados().has(chave(i))"
                      (change)="alternar(i)"
                    />
                    <span class="textos">
                      <span class="descricao">{{ i.description }}</span>
                      <span class="data">{{ formatarData(i.date) }}</span>
                    </span>
                    <strong class="valor" [class.credito]="i.signedCents < 0">{{
                      i.signedCents | brl
                    }}</strong>
                  </label>
                </li>
              }
            </ul>
          </section>
        }
        <p class="total">
          <span>{{ 'Total' | t }}</span>
          <strong data-testid="cobranca-total">{{ total() | brl }}</strong>
        </p>
        @if (pix() === null) {
          <p class="nota" data-testid="cobranca-sem-pix">
            {{ 'Cadastre sua chave Pix em' | t }}
            <a routerLink="/perfil/conta" (click)="ref.close(null)">{{ 'Perfil › Conta' | t }}</a>
            {{ 'para o QR Code e o Pix copia e cola irem junto com o extrato.' | t }}
          </p>
        }
      }
    </div>
    <footer z-dialog-footer class="acoes">
      @if (itens()?.length) {
        <button
          z-button
          zType="outline"
          type="button"
          class="botao"
          data-testid="cobranca-compartilhar"
          [disabled]="total() <= 0 || gerando()"
          (click)="compartilhar()"
        >
          <app-icone nome="share" />
          {{ (gerando() ? 'Gerando…' : 'Compartilhar extrato') | t }}
        </button>
        @if (pix() !== null) {
          <button
            z-button
            zType="outline"
            type="button"
            class="botao"
            data-testid="cobranca-copiar-pix"
            [disabled]="total() <= 0"
            (click)="copiarPix()"
          >
            <app-icone nome="content_copy" />
            {{ 'Copiar Pix' | t }}
          </button>
        }
      }
      <button
        z-button
        type="button"
        class="botao principal"
        data-testid="cobranca-lancar"
        [disabled]="itens() === null || (itens()!.length > 0 && total() <= 0)"
        (click)="lancar()"
      >
        {{ 'Lançar cobrança' | t }}
      </button>
    </footer>
  `,
})
export class CobrancaDialog {
  protected readonly data = inject<CobrancaData>(DADOS_DIALOGO);
  protected readonly ref = inject<DialogoRef<CobrancaDialog, CobrancaResultado>>(DialogoRef);
  private readonly service = inject(SettlementsService);
  private readonly compartilhamento = inject(CompartilharService);
  private readonly avisos = inject(Avisos);

  protected readonly itens = signal<PendingChargeItem[] | null>(null);
  protected readonly pix = signal<{ key: string; name: string; city: string } | null>(null);
  protected readonly marcados = signal<ReadonlySet<string>>(new Set());
  protected readonly erro = signal<string | null>(null);
  protected readonly gerando = signal(false);

  protected readonly grupos = computed(() => agruparPorMes(this.itens() ?? [], true));
  protected readonly escolhidos = computed(() => selecionados(this.itens() ?? [], this.marcados()));
  protected readonly total = computed(() => totalCentavos(this.escolhidos()));
  protected readonly todosMarcados = computed(
    () => this.marcados().size === (this.itens()?.length ?? 0),
  );

  protected readonly chave = chaveItem;
  protected readonly formatarData = formatarData;

  constructor() {
    forkJoin({
      itens: this.service.pending(this.data.month, this.data.row.tagId),
      pix: this.service.pix().pipe(catchError(() => of<PixConfig | null>(null))),
    }).subscribe({
      next: ({ itens, pix }) => {
        this.pix.set(pixCompleto(pix) ? pix : null);
        this.marcados.set(new Set(itens.map(chaveItem)));
        this.itens.set(itens);
      },
      error: (error: unknown) => this.erro.set(problemMessage(error)),
    });
  }

  protected rotuloMes(month: string): string {
    return monthLabel(month);
  }

  protected alternar(item: PendingChargeItem): void {
    const chave = chaveItem(item);
    this.marcados.update((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  protected alternarTodos(): void {
    this.marcados.set(
      this.todosMarcados() ? new Set() : new Set((this.itens() ?? []).map(chaveItem)),
    );
  }

  protected lancar(): void {
    this.ref.close({ itens: this.escolhidos() });
  }

  protected async copiarPix(): Promise<void> {
    const codigo = this.codigoPix();
    if (codigo === null) return;
    const ok = await this.compartilhamento.copiar(codigo);
    this.avisos.open(
      ok ? t('Pix copia e cola copiado.') : t('Não foi possível copiar o Pix.'),
      undefined,
      { tom: ok ? 'sucesso' : 'erro' },
    );
  }

  protected async compartilhar(): Promise<void> {
    if (this.gerando()) return;
    this.gerando.set(true);
    try {
      const codigo = this.codigoPix();
      const imagem = await desenharExtrato(this.dadosExtrato(codigo));
      const nome = `cobranca-${this.data.row.tagName}-${this.data.month}.png`;
      const resultado = await this.compartilhamento.compartilhar(
        imagem,
        nome,
        codigo ?? this.textoSemPix(),
        t('Cobrar {nome}', { nome: this.data.row.tagName }),
      );
      if (resultado === 'baixado') {
        this.avisos.open(
          codigo
            ? t('Imagem baixada e Pix copia e cola copiado. É só colar na conversa.')
            : t('Imagem baixada.'),
          undefined,
          { tom: 'sucesso' },
        );
      }
    } catch {
      this.avisos.open(t('Não foi possível gerar o extrato.'), undefined, { tom: 'erro' });
    } finally {
      this.gerando.set(false);
    }
  }

  private codigoPix(): string | null {
    const pix = this.pix();
    return pix === null || this.total() <= 0 ? null : pixCopiaECola(pix, this.total());
  }

  private textoSemPix(): string {
    return t('Cobrança {nome}: {valor}', {
      nome: this.data.row.tagName,
      valor: formatBrl(this.total()),
    });
  }

  private dadosExtrato(codigo: string | null): DadosExtrato {
    const escolhidos = this.escolhidos();
    const [de, ate] = intervaloDeMeses(escolhidos) ?? [this.data.month, this.data.month];
    const pix = this.pix();
    return {
      rotulo: t('Cobrança'),
      pessoa: this.data.row.tagName,
      cor: this.data.row.tagColor,
      periodo:
        de === ate
          ? monthLabel(de)
          : t('{de} a {ate}', { de: monthLabel(de), ate: monthLabel(ate) }),
      grupos: agruparPorMes(escolhidos).map((g) => ({
        titulo: monthLabel(g.month),
        subtotal: formatBrl(totalCentavos(g.itens)),
        linhas: g.itens.map((i) => ({
          descricao: i.description,
          data: formatarData(i.date),
          valor: formatBrl(i.signedCents),
          credito: i.signedCents < 0,
        })),
      })),
      rotuloTotal: t('Total'),
      total: formatBrl(this.total()),
      pix:
        codigo === null || pix === null
          ? null
          : {
              codigo,
              titulo: t('Pague com Pix'),
              instrucao: t('Aponte a câmera do app do banco ou use o Pix copia e cola.'),
              recebedor: t('Para: {nome}', { nome: pix.name }),
            },
      rodape: t('Gerado no Fin-My em {data}', { data: formatarData(today()) }),
    };
  }
}
