import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideShoppingCart,
  lucideUtensils,
  lucideCar,
  lucideHouse,
  lucideHeartPulse,
  lucideGraduationCap,
  lucidePlane,
  lucideGift,
  lucideWallet,
  lucideBriefcase,
  lucideDumbbell,
  lucidePawPrint,
  lucideShirt,
  lucideGamepad2,
  lucideFuel,
  lucideBus,
  lucideReceipt,
  lucidePiggyBank,
  lucideBaby,
  lucideSmartphone,
  lucideTrendingUp,
  lucideTrendingDown,
  lucideTag,
  lucideCoffee,
  lucidePizza,
  lucideBeer,
  lucideFilm,
  lucideMusic,
  lucideBook,
  lucideWifi,
  lucideZap,
  lucideDroplet,
  lucideFlame,
  lucideWrench,
  lucideStethoscope,
  lucidePill,
  lucideScissors,
  lucideSparkles,
  lucideLandmark,
  lucideBanknote,
  lucideCreditCard,
  lucideHandCoins,
  lucideCoins,
  lucidePercent,
  lucideBuilding2,
  lucideTrain,
  lucideBike,
  lucideTv,
  lucideLaptop,
  lucideSofa,
  lucideSprout,
  lucideHeart,
  lucideUsers,
  lucideTicket,
  lucideUmbrella,
  lucideShieldCheck,
  lucideFileText,
  lucideChartLine,
  lucideStore,
  lucidePackage,
} from '@ng-icons/lucide';

/** Ícones que dá para escolher numa categoria (nome Lucide em kebab-case, igual ao guardado na API). */
const SVGS: Record<string, string> = {
  'shopping-cart': lucideShoppingCart,
  utensils: lucideUtensils,
  car: lucideCar,
  house: lucideHouse,
  'heart-pulse': lucideHeartPulse,
  'graduation-cap': lucideGraduationCap,
  plane: lucidePlane,
  gift: lucideGift,
  wallet: lucideWallet,
  briefcase: lucideBriefcase,
  dumbbell: lucideDumbbell,
  'paw-print': lucidePawPrint,
  shirt: lucideShirt,
  'gamepad-2': lucideGamepad2,
  fuel: lucideFuel,
  bus: lucideBus,
  receipt: lucideReceipt,
  'piggy-bank': lucidePiggyBank,
  baby: lucideBaby,
  smartphone: lucideSmartphone,
  'trending-up': lucideTrendingUp,
  'trending-down': lucideTrendingDown,
  tag: lucideTag,
  coffee: lucideCoffee,
  pizza: lucidePizza,
  beer: lucideBeer,
  film: lucideFilm,
  music: lucideMusic,
  book: lucideBook,
  wifi: lucideWifi,
  zap: lucideZap,
  droplet: lucideDroplet,
  flame: lucideFlame,
  wrench: lucideWrench,
  stethoscope: lucideStethoscope,
  pill: lucidePill,
  scissors: lucideScissors,
  sparkles: lucideSparkles,
  landmark: lucideLandmark,
  banknote: lucideBanknote,
  'credit-card': lucideCreditCard,
  'hand-coins': lucideHandCoins,
  coins: lucideCoins,
  percent: lucidePercent,
  'building-2': lucideBuilding2,
  train: lucideTrain,
  bike: lucideBike,
  tv: lucideTv,
  laptop: lucideLaptop,
  sofa: lucideSofa,
  sprout: lucideSprout,
  heart: lucideHeart,
  users: lucideUsers,
  ticket: lucideTicket,
  umbrella: lucideUmbrella,
  'shield-check': lucideShieldCheck,
  'file-text': lucideFileText,
  'chart-line': lucideChartLine,
  store: lucideStore,
  package: lucidePackage,
};

export const ICONES_CATEGORIA: readonly string[] = Object.keys(SVGS);

const PROVIDERS = Object.fromEntries(Object.entries(SVGS).map(([nome, svg]) => [chave(nome), svg]));

function chave(nome: string): string {
  return 'cat-' + nome;
}

/** Ícone de categoria; nome desconhecido cai em `tag`. */
@Component({
  selector: 'app-icone-categoria',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon],
  viewProviders: [provideIcons(PROVIDERS)],
  template: `<ng-icon
    [name]="nome()"
    [size]="tamanho() + 'px'"
    aria-hidden="true"
    [attr.data-icone]="icone()"
  />`,
  styles: `
    :host {
      display: inline-flex;
      line-height: 0;
    }
  `,
})
export class IconeCategoria {
  readonly icone = input<string | null | undefined>('tag');
  readonly tamanho = input(18);
  protected readonly nome = computed(() => chave(SVGS[this.icone() ?? ''] ? this.icone()! : 'tag'));
}
