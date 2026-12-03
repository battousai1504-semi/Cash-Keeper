import {openDB, deleteDB, type DBSchema, type IDBPDatabase} from 'idb';
import {KINDS, type Category, type Entry, type Kind, type Member, type Mutation, type Profile, type PullResponse, type RecordMap, type Wallet} from '../../shared/types';
import {localize} from '../i18n';
import {dueRecurring} from '../../shared/recurring';
import {api, ApiError} from '../lib/api';

interface LocalRecord {kind: Kind; id: string; data: unknown; updatedAt: number; updatedBy?: string}
interface PendingPhoto {id: string; full?: Blob; thumb?: Blob; pending: ('full' | 'thumb')[]}
interface Schema extends DBSchema {
  records: {key: [string, string]; value: LocalRecord};
  outbox: {key: number; value: Mutation};
  meta: {key: string; value: unknown};
  photos: {key: string; value: PendingPhoto};
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';
type Data = {[K in Kind]: Map<string, RecordMap[K]>};
export interface Change {kind: Kind; id: string; data: unknown | null}

const dbName = (userId: string) => `cashkeeper-${userId}`;

export class Store {
  data = Object.fromEntries(KINDS.map(kind => [kind, new Map()])) as Data;
  info = new Map<string, {updatedAt: number; updatedBy?: string}>();
  members: Member[] = [];
  book: PullResponse['book'] | null = null;
  version = 0;
  revision = 0;
  status: SyncStatus = 'idle';
  error = '';
  pending = 0;
  lastSyncAt = 0;
  loaded = false;
  private kindRevision = Object.fromEntries(KINDS.map(kind => [kind, 0])) as Record<Kind, number>;
  private listCache = new Map<Kind, {revision: number; items: unknown[]}>();
  private listeners = new Set<() => void>();
  private syncing: Promise<void> | null = null;
  private again = false;
  private localPhotoUrls = new Map<string, {full?: string; thumb?: string}>();
  onUnauthorized: () => void = () => {};
  /** Called with the recurring transactions this device just wrote, so the user hears about them. */
  onRecurring: (entries: Entry[]) => void = () => {};

  private constructor(public user: Profile, private db: IDBPDatabase<Schema>) {}

  static async open(user: Profile): Promise<Store> {
    const db = await openDB<Schema>(dbName(user.id), 1, {
      upgrade(database) {
        database.createObjectStore('records', {keyPath: ['kind', 'id']});
        database.createObjectStore('outbox', {autoIncrement: true});
        database.createObjectStore('meta');
        database.createObjectStore('photos', {keyPath: 'id'});
      },
    });
    const store = new Store(user, db);
    const [records, outbox, meta, photos] = await Promise.all([
      db.getAll('records'), db.getAll('outbox'), Promise.all(['version', 'members', 'book', 'bookId', 'lastSyncAt'].map(key => db.get('meta', key))),
      db.getAll('photos'),
    ]);
    const [version, members, book, bookId, lastSyncAt] = meta as [number, Member[], PullResponse['book'], string, number];
    // A different book id means the user moved to another family book: start from a full pull,
    // and drop unsent edits so they are not written into the new book.
    if (bookId && bookId !== user.bookId) {
      await db.clear('outbox');
      outbox.length = 0;
    }
    if (bookId === user.bookId) {
      for (const record of records) store.setLocal(record.kind, record.id, record.data, record);
      for (const mutation of outbox) store.setLocal(mutation.kind, mutation.id, mutation.data);
      store.version = version || 0;
      store.members = members || [];
      store.book = book || null;
      store.lastSyncAt = lastSyncAt || 0;
      store.loaded = records.length > 0;
    }
    store.pending = outbox.length;
    for (const photo of photos) {
      store.localPhotoUrls.set(photo.id, {
        full: photo.full && URL.createObjectURL(photo.full), thumb: photo.thumb && URL.createObjectURL(photo.thumb),
      });
    }
    return store;
  }

  // ---------- reading ----------
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getRevision = () => this.revision;
  private emit() {
    this.revision++;
    for (const listener of this.listeners) listener();
  }
  list<K extends Kind>(kind: K): RecordMap[K][] {
    const cached = this.listCache.get(kind);
    if (cached && cached.revision === this.kindRevision[kind]) return cached.items as RecordMap[K][];
    const raw = [...this.data[kind].values()] as RecordMap[K][];
    const items = kind === 'category' || kind === 'wallet' ? raw.map(item => localize(item as Category | Wallet) as RecordMap[K]) : raw;
    this.listCache.set(kind, {revision: this.kindRevision[kind], items});
    return items;
  }
  get<K extends Kind>(kind: K, id: string | undefined): RecordMap[K] | undefined {
    const item = id ? this.data[kind].get(id) as RecordMap[K] | undefined : undefined;
    return item && (kind === 'category' || kind === 'wallet') ? localize(item as Category | Wallet) as RecordMap[K] : item;
  }
  meta(kind: Kind, id: string) {
    return this.info.get(`${kind}:${id}`);
  }
  member(id: string | undefined): Member | undefined {
    return this.members.find(member => member.id === id);
  }

  private setLocal(kind: Kind, id: string, data: unknown, meta?: {updatedAt?: number; updatedBy?: string}) {
    const map = this.data[kind] as Map<string, unknown>;
    if (data === null || data === undefined) map.delete(id);
    else map.set(id, data);
    if (meta?.updatedAt) this.info.set(`${kind}:${id}`, {updatedAt: meta.updatedAt, updatedBy: meta.updatedBy});
    this.kindRevision[kind]++;
  }

  // ---------- writing ----------
  async commit(changes: Change[]): Promise<void> {
    if (!changes.length) return;
    const time = Date.now();
    for (const change of changes) this.setLocal(change.kind, change.id, change.data, {updatedAt: time, updatedBy: this.user.id});
    this.pending += changes.length;
    this.emit();
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite');
    for (const change of changes) {
      if (change.data === null) await tx.objectStore('records').delete([change.kind, change.id]);
      else await tx.objectStore('records').put({kind: change.kind, id: change.id, data: change.data, updatedAt: time, updatedBy: this.user.id});
      await tx.objectStore('outbox').add({kind: change.kind, id: change.id, data: change.data});
    }
    await tx.done;
    void this.sync();
  }
  put<K extends Kind>(kind: K, data: RecordMap[K]) {
    return this.commit([{kind, id: (data as {id: string}).id, data}]);
  }
  remove(kind: Kind, id: string) {
    return this.commit([{kind, id, data: null}]);
  }

  // ---------- photos ----------
  async addPhoto(id: string, full: Blob, thumb: Blob) {
    await this.db.put('photos', {id, full, thumb, pending: ['full', 'thumb']});
    this.localPhotoUrls.set(id, {full: URL.createObjectURL(full), thumb: URL.createObjectURL(thumb)});
    void this.sync();
  }
  photoUrl(id: string | undefined, variant: 'full' | 'thumb' = 'thumb'): string | undefined {
    if (!id) return undefined;
    const local = this.localPhotoUrls.get(id);
    return local?.[variant] || local?.full || `/api/photos/${encodeURIComponent(id)}?v=${variant}`;
  }
  async photoBlob(id: string): Promise<Blob | null> {
    const local = await this.db.get('photos', id);
    if (local?.full) return local.full;
    const response = await fetch(`/api/photos/${encodeURIComponent(id)}?v=full`, {credentials: 'same-origin'}).catch(() => null);
    return response?.ok ? response.blob() : null;
  }
  deletePhoto(id: string | undefined) {
    if (!id) return;
    void this.db.delete('photos', id);
    api(`/api/photos/${encodeURIComponent(id)}`, {method: 'DELETE'}).catch(() => {});
  }
  private async uploadPhotos() {
    for (const photo of await this.db.getAll('photos')) {
      for (const variant of [...photo.pending]) {
        const blob = photo[variant];
        if (blob) {
          await api(`/api/photos/${encodeURIComponent(photo.id)}?v=${variant}`, {method: 'PUT', body: blob, headers: {'content-type': blob.type || 'image/jpeg'}, timeout: 60000});
        }
        photo.pending = photo.pending.filter(item => item !== variant);
        await this.db.put('photos', photo);
      }
      if (!photo.pending.length) await this.db.delete('photos', photo.id);
    }
  }

  // ---------- sync ----------
  sync(): Promise<void> {
    if (this.syncing) {
      this.again = true;
      return this.syncing;
    }
    this.syncing = (async () => {
      do {
        this.again = false;
        await this.runSync();
      } while (this.again);
    })().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  private async runSync() {
    this.status = 'syncing';
    this.emit();
    try {
      await this.uploadPhotos();
      await this.push();
      await this.pull();
      if (await this.catchUpRecurring()) await this.push();
      this.status = 'idle';
      this.error = '';
      this.lastSyncAt = Date.now();
      await this.db.put('meta', this.lastSyncAt, 'lastSyncAt');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.onUnauthorized();
        return;
      }
      this.status = error instanceof ApiError && error.offline ? 'offline' : 'error';
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.emit();
    }
  }

  private async push() {
    for (;;) {
      const tx = this.db.transaction('outbox');
      const keys = (await tx.store.getAllKeys(undefined, 300));
      const items = await Promise.all(keys.map(key => tx.store.get(key)));
      await tx.done;
      if (!keys.length) break;
      // Several edits of one record only need the latest.
      const latest = new Map<string, Mutation>();
      for (const item of items) if (item) latest.set(`${item.kind}:${item.id}`, item);
      await api('/api/sync', {json: {mutations: [...latest.values()]}, timeout: 30000});
      const del = this.db.transaction('outbox', 'readwrite');
      await Promise.all(keys.map(key => del.store.delete(key)));
      await del.done;
      this.pending = await this.db.count('outbox');
    }
  }

  private async pull() {
    const response = await api<PullResponse>(`/api/sync?since=${this.version}`, {timeout: 30000});
    const outbox = await this.db.getAll('outbox');
    const tx = this.db.transaction(['records', 'meta'], 'readwrite');
    if (response.full) {
      await tx.objectStore('records').clear();
      for (const kind of KINDS) {
        this.data[kind].clear();
        this.kindRevision[kind]++;
      }
      this.info.clear();
    }
    for (const record of response.records) {
      const meta = {updatedAt: record.updatedAt, updatedBy: record.updatedBy};
      this.setLocal(record.kind, record.id, record.data, meta);
      if (record.data === null) await tx.objectStore('records').delete([record.kind, record.id]);
      else await tx.objectStore('records').put({kind: record.kind, id: record.id, data: record.data, ...meta});
    }
    // Local edits made while the request was in flight win until they are pushed.
    for (const mutation of outbox) this.setLocal(mutation.kind, mutation.id, mutation.data);
    this.version = response.version;
    this.members = response.members;
    this.book = response.book;
    this.loaded = true;
    await Promise.all([
      tx.objectStore('meta').put(response.version, 'version'),
      tx.objectStore('meta').put(response.members, 'members'),
      tx.objectStore('meta').put(response.book, 'book'),
      tx.objectStore('meta').put(response.book.id, 'bookId'),
    ]);
    await tx.done;
  }

  /** Writes recurring transactions that came due. Returns true when something was queued. */
  private async catchUpRecurring(): Promise<boolean> {
    const {entries, rules} = dueRecurring(this.list('recurring'));
    if (!rules.length) return false;
    const existing = this.data.entry;
    const fresh = entries.filter(entry => !existing.has(entry.id)).map(entry => ({...entry, createdBy: this.user.id}));
    await this.commit([
      ...fresh.map(entry => ({kind: 'entry' as const, id: entry.id, data: entry})),
      ...rules.map(rule => ({kind: 'recurring' as const, id: rule.id, data: rule})),
    ]);
    if (fresh.length) this.onRecurring(fresh);
    return true;
  }
  async destroy() {
    this.db.close();
    for (const urls of this.localPhotoUrls.values()) {
      if (urls.full) URL.revokeObjectURL(urls.full);
      if (urls.thumb) URL.revokeObjectURL(urls.thumb);
    }
  }
  static async wipe(userId: string) {
    await deleteDB(dbName(userId));
    if ('caches' in window) await caches.delete('photos').catch(() => false);
  }
}
