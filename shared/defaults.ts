import type {Category, Wallet} from './types';

export const DEFAULT_WALLETS: Wallet[] = [
  {id: 'wallet-cash', name: 'Tiền mặt', icon: 'wallet', color: '#30D158', opening: 0, order: 0},
  {id: 'wallet-bank', name: 'Ngân hàng', icon: 'bank', color: '#0A84FF', opening: 0, isDefault: true, order: 1},
];

export const DEFAULT_CATEGORIES: Category[] = ([
  ['cat-food', 'Ăn uống', '🍜', 'expense', '#34C759'],
  ['cat-coffee', 'Cà phê', '☕', 'expense', '#A2845E'],
  ['cat-market', 'Đi chợ', '🛒', 'expense', '#FF9F0A'],
  ['cat-transport', 'Di chuyển', '🛵', 'expense', '#0A84FF'],
  ['cat-shopping', 'Mua sắm', '🛍️', 'expense', '#FF375F'],
  ['cat-bill', 'Hóa đơn', '💡', 'expense', '#FFD60A'],
  ['cat-home', 'Nhà cửa', '🏡', 'expense', '#64D2FF'],
  ['cat-health', 'Sức khỏe', '💊', 'expense', '#FF453A'],
  ['cat-fun', 'Giải trí', '🎬', 'expense', '#BF5AF2'],
  ['cat-kids', 'Con cái', '🧸', 'expense', '#FF9F9F'],
  ['cat-gift', 'Quà tặng', '🎁', 'expense', '#FF6482'],
  ['cat-other', 'Khác', '✨', 'expense', '#8E8E93'],
  ['cat-salary', 'Lương', '💰', 'income', '#30D158'],
  ['cat-bonus', 'Thưởng', '🎉', 'income', '#FFD60A'],
  ['cat-other-income', 'Thu khác', '🌱', 'income', '#63E6BE'],
] as const).map(([id, name, emoji, type, color], order) => ({id, name, emoji, type, color, order}));
