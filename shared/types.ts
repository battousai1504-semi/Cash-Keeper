// Record kinds synced between devices of the same family book.
export type EntryType = 'expense' | 'income';

export interface Wallet {
  id: string;
  name: string;
  icon: string;          // key of WALLET_ICONS on the client
  color: string;         // #rrggbb
  opening: number;       // opening balance, may be negative
  isDefault?: boolean;
  order?: number;
}

export interface Category {
  id: string;
  name: string;
  type: EntryType;
  emoji: string;
  color: string;
  stickerPhotoId?: string; // optional custom sticker image
  order?: number;
}

export interface Entry {
  id: string;
  type: EntryType;
  amount: number;        // VND, positive integer
  categoryId: string;
  walletId: string;
  date: string;          // YYYY-MM-DD
  time: string;          // HH:mm or ''
  note: string;
  photoId?: string;
  createdBy?: string;
  createdAt: number;
  recurringId?: string;
}

export interface Transfer {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: string;
  time: string;
  note: string;
  createdBy?: string;
  createdAt: number;
}

export interface Budget {
  id: string;
  month: string;          // YYYY-MM, applies from this month until a newer budget exists
  categoryId: string;     // '' means the whole month
  amount: number;
}

export interface Movement { id: string; amount: number; date: string; note: string }

export interface Saving {
  id: string;
  name: string;
  emoji: string;
  target: number;
  due: string;
  deposits: Movement[];
}

export interface Debt {
  id: string;
  name: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  date: string;
  due: string;
  note: string;
  payments: Movement[];
}

export type Cadence = 'daily' | 'weekly' | 'monthly' | 'yearly';
export interface Recurring {
  id: string;
  name: string;
  type: EntryType;
  amount: number;
  categoryId: string;
  walletId: string;
  cadence: Cadence;
  startDate: string;
  nextDate: string;
  active: boolean;
}

export interface Investment {
  id: string;
  name: string;
  asset: 'stock' | 'gold' | 'crypto' | 'other';
  quantity: number;
  cost: number;
  price: number;
}

// A screenshot or photo captured by the iOS shortcut, waiting to be classified.
export interface Inbox {
  id: string;
  photoId?: string;
  text: string;
  amount: number | null;
  date: string;
  time: string;
  note: string;
  createdBy?: string;
  createdAt: number;
}

export interface RecordMap {
  wallet: Wallet;
  category: Category;
  entry: Entry;
  transfer: Transfer;
  budget: Budget;
  saving: Saving;
  debt: Debt;
  recurring: Recurring;
  investment: Investment;
  inbox: Inbox;
}
export type Kind = keyof RecordMap;
export const KINDS: Kind[] = ['wallet','category','entry','transfer','budget','saving','debt','recurring','investment','inbox'];

export interface SyncRecord<K extends Kind = Kind> {
  kind: K;
  id: string;
  data: RecordMap[K] | null; // null for deleted records
  version: number;
  updatedAt: number;
  updatedBy?: string;
}

export interface Mutation {
  kind: Kind;
  id: string;
  data: unknown | null; // null deletes
}

export interface Member { id: string; name: string; email: string; avatar?: string | null; owner: boolean }

export interface Profile { id: string; name: string; email: string; avatar?: string | null; bookId: string; hasRecovery?: boolean; /** Photos may be read by the AI model. */ aiScan?: boolean }

/** What the AI model read from a payment photo; amount is null when the photo shows no payment. */
export interface AiReading { amount: number | null; type: EntryType; date: string; time: string; note: string; counterparty: string }

export interface PullResponse {
  version: number;
  records: SyncRecord[];
  members: Member[];
  book: {id: string; name: string; ownerId: string};
  full: boolean;
}
