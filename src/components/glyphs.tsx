import {
  Banknote, Briefcase, Building2, ClipboardList, CreditCard, Gem, Landmark, PiggyBank, Smartphone, Star, Wallet, LayoutGrid, type LucideIcon,
} from 'lucide-react';
import {t} from '../i18n';

export const WALLET_ICONS: Record<string, {icon: LucideIcon; label: string}> = {
  wallet: {icon: ClipboardList, label: t('Ví')},
  cash: {icon: Banknote, label: t('Tiền mặt')},
  bank: {icon: Landmark, label: t('Ngân hàng')},
  card: {icon: CreditCard, label: t('Thẻ')},
  ewallet: {icon: Smartphone, label: t('Ví điện tử')},
  star: {icon: Star, label: t('Ngôi sao')},
  work: {icon: Briefcase, label: t('Công việc')},
  saving: {icon: PiggyBank, label: t('Tiết kiệm')},
  company: {icon: Building2, label: t('Công ty')},
  gem: {icon: Gem, label: t('Tài sản')},
  plain: {icon: Wallet, label: t('Ví thường')},
};

export function WalletGlyph({icon, size = 20}: {icon: string; size?: number}) {
  const Icon = icon === 'all' ? LayoutGrid : WALLET_ICONS[icon]?.icon ?? ClipboardList;
  return <Icon size={size} strokeWidth={2.2} aria-hidden="true" />;
}

export const PALETTE = [
  '#30D158', '#34C759', '#0A84FF', '#2F8BFF', '#64D2FF', '#5E5CE6', '#BF5AF2', '#FF375F',
  '#FF453A', '#FF9F0A', '#FFD60A', '#A2845E', '#63E6BE', '#FF6482', '#8E8E93', '#AC8E68',
];

export const STICKERS = [
  '🍜', '🍚', '🍔', '🍕', '🥗', '🍰', '🧋', '☕', '🍺', '🛒', '🛍️', '👗', '👟', '💄', '🛵', '🚗', '⛽', '🚌', '✈️', '🏨',
  '💡', '💧', '📱', '🌐', '🏡', '🛋️', '🧹', '🔧', '💊', '🏥', '💪', '🧘', '🎬', '🎮', '🎵', '📚', '🎓', '🧸', '👶', '🐶',
  '🐱', '🎁', '🎉', '💐', '❤️', '🙏', '💰', '💵', '💳', '🏦', '📈', '🐷', '🌱', '✨', '🧾', '💼', '🏋️', '⚽', '💇', '🚕',
];
