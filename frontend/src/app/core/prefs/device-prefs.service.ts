import { Injectable } from '@angular/core';

/** Tipos que o formulário rápido grava por aparelho (FR-009; `card` = aba Cartão, 003 FR-010). */
export type LancamentoKind = 'card' | 'expense' | 'income' | 'transfer';

/** Tela inicial do aparelho (006 FR-006, research R6). */
export type HomeScreen = 'mes' | 'painel';

/**
 * Como a visão do mês mostra os itens: extrato em ordem de data, listas por tipo (issue #247) ou a
 * visão avançada com gráficos e categorias (issue #274).
 */
export type MonthLayout = 'extrato' | 'tipo' | 'analise';

/** Leitura do saldo acumulado do extrato: Previsto ou Realizado. */
export type MonthReading = 'planned' | 'actual';

const PREFS_KEY = 'finmy.prefs.v1';
const DRAFT_KEY = 'finmy.draft.lancamento';

interface Prefs {
  lastKind?: LancamentoKind;
  lastWalletByKind?: Partial<Record<LancamentoKind, string>>;
  /** Último cartão usado na aba Cartão (research R9). */
  lastCardId?: string;
  /** Tela inicial escolhida no Perfil (006 R6). */
  homeScreen?: HomeScreen;
  /** Visão do mês escolhida neste aparelho (issue #247). */
  monthLayout?: MonthLayout;
  /** Leitura do saldo no extrato do mês. */
  monthReading?: MonthReading;
  /** "Detalhes do mês" (tabela Previsto | Realizado) aberto neste aparelho. */
  monthDetailsOpen?: boolean;
}

function isKind(value: unknown): value is LancamentoKind {
  return value === 'card' || value === 'expense' || value === 'income' || value === 'transfer';
}

/**
 * Preferências e rascunhos do aparelho em `localStorage` (research R12, arquitetura §9): último
 * tipo e última carteira por tipo (FR-009, FR-010) e o rascunho do formulário rápido. Nada aqui
 * vai ao servidor; se o armazenamento estiver bloqueado, tudo vira no-op.
 */
@Injectable({ providedIn: 'root' })
export class DevicePrefsService {
  /** Último tipo salvo neste aparelho; no primeiro uso, Cartão (003 FR-010). */
  lastKind(): LancamentoKind {
    const kind = this.readPrefs().lastKind;
    return isKind(kind) ? kind : 'card';
  }

  /** Último cartão usado, ou `null` se nunca houve uso. */
  lastCardId(): string | null {
    const id = this.readPrefs().lastCardId;
    return typeof id === 'string' && id !== '' ? id : null;
  }

  /** Última carteira usada no tipo, ou `null` se nunca houve uso. */
  lastWalletId(kind: LancamentoKind): string | null {
    const id = this.readPrefs().lastWalletByKind?.[kind];
    return typeof id === 'string' && id !== '' ? id : null;
  }

  /** Registra o tipo e a carteira de um lançamento salvo (no tipo Cartão, o id é o do cartão). */
  rememberSaved(kind: LancamentoKind, walletId: string): void {
    const prefs = this.readPrefs();
    if (kind === 'card') {
      this.write(PREFS_KEY, { ...prefs, lastKind: kind, lastCardId: walletId });
      return;
    }
    this.write(PREFS_KEY, {
      ...prefs,
      lastKind: kind,
      lastWalletByKind: { ...prefs.lastWalletByKind, [kind]: walletId },
    });
  }

  /** Tela inicial deste aparelho; sem escolha, a visão do mês (FR-006). */
  homeScreen(): HomeScreen {
    return this.readPrefs().homeScreen === 'painel' ? 'painel' : 'mes';
  }

  setHomeScreen(homeScreen: HomeScreen): void {
    this.write(PREFS_KEY, { ...this.readPrefs(), homeScreen });
  }

  /** Visão do mês deste aparelho; sem escolha, o extrato (issue #247). */
  monthLayout(): MonthLayout {
    const layout = this.readPrefs().monthLayout;
    return layout === 'tipo' || layout === 'analise' ? layout : 'extrato';
  }

  setMonthLayout(monthLayout: MonthLayout): void {
    this.write(PREFS_KEY, { ...this.readPrefs(), monthLayout });
  }

  /** Leitura do saldo do extrato; sem escolha, o Previsto. */
  monthReading(): MonthReading {
    return this.readPrefs().monthReading === 'actual' ? 'actual' : 'planned';
  }

  setMonthReading(monthReading: MonthReading): void {
    this.write(PREFS_KEY, { ...this.readPrefs(), monthReading });
  }

  /** Tabela de detalhes do mês aberta; sem escolha, recolhida. */
  monthDetailsOpen(): boolean {
    return this.readPrefs().monthDetailsOpen === true;
  }

  setMonthDetailsOpen(monthDetailsOpen: boolean): void {
    this.write(PREFS_KEY, { ...this.readPrefs(), monthDetailsOpen });
  }

  readDraft<T>(): T | null {
    return this.read<T>(DRAFT_KEY);
  }

  saveDraft(draft: unknown): void {
    this.write(DRAFT_KEY, draft);
  }

  clearDraft(): void {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // armazenamento indisponível: sem rascunho
    }
  }

  private readPrefs(): Prefs {
    const prefs = this.read<Prefs>(PREFS_KEY);
    return prefs !== null && typeof prefs === 'object' ? prefs : {};
  }

  private read<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // armazenamento cheio ou bloqueado: segue sem persistir
    }
  }
}
