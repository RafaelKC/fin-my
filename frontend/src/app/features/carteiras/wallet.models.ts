import { traduzivel } from '@/core/i18n';
export type WalletType = 'checking' | 'digital' | 'savings' | 'cash' | 'meal_voucher' | 'other';

/** `Wallet` do contrato (contracts/openapi.yaml). */
export interface Wallet {
  id: string;
  name: string;
  type: WalletType;
  color: string;
  /** Banco (código COMPE, ou `ben:<emissor>` para VR/VA) para o logo; `null` = sem banco. */
  bank?: string | null;
  initialBalanceCents: number;
  initialBalanceDate: string;
  isPrimary: boolean;
  archived: boolean;
  currentBalanceCents: number;
  hasEntries: boolean;
  version: number;
  /** Fora do saldo total (ex.: VR/VA): saldo e lançamentos normais, mas não soma no total (#272). */
  excludeFromTotal?: boolean;
}

/** `WalletInput` do contrato; `initialBalance` é uma expressão (RT-05) enviada como digitada. */
export interface WalletInput {
  name: string;
  type: WalletType;
  color: string;
  /** Banco (código COMPE) para o logo; `null` = sem banco. */
  bank?: string | null;
  initialBalance: string;
  initialBalanceDate: string;
  /** Fora do saldo total (ex.: VR/VA). */
  excludeFromTotal?: boolean;
}

export const WALLET_TYPES: readonly { value: WalletType; label: string }[] = [
  { value: 'checking', label: traduzivel('Conta corrente') },
  { value: 'digital', label: traduzivel('Conta digital') },
  { value: 'savings', label: traduzivel('Poupança') },
  { value: 'cash', label: traduzivel('Dinheiro') },
  { value: 'meal_voucher', label: traduzivel('Vale-refeição/alimentação') },
  { value: 'other', label: traduzivel('Outro') },
];

/** Paleta fixa de 10 cores (FR-001). */
export const WALLET_COLORS: readonly { value: string; label: string }[] = [
  { value: '#1E88E5', label: traduzivel('Azul') },
  { value: '#43A047', label: traduzivel('Verde') },
  { value: '#E53935', label: traduzivel('Vermelho') },
  { value: '#FB8C00', label: traduzivel('Laranja') },
  { value: '#FDD835', label: traduzivel('Amarelo') },
  { value: '#8E24AA', label: traduzivel('Roxo') },
  { value: '#D81B60', label: traduzivel('Rosa') },
  { value: '#00ACC1', label: traduzivel('Turquesa') },
  { value: '#6D4C41', label: traduzivel('Marrom') },
  { value: '#546E7A', label: traduzivel('Cinza') },
];

export const NOME_CARTEIRA_MAX = 40;
