import {DEFAULT_CATEGORIES, DEFAULT_WALLETS} from '../shared/defaults';
import type {Member, Mutation, PullResponse, SyncRecord} from '../shared/types';
import {isKind, validRecord, ID_PATTERN} from '../shared/validate';
import {HttpError, now} from './lib';

/** Statements that create a book with the default wallets and categories. */
export function createBookStatements(db: D1Database, bookId: string, ownerId: string, name: string): D1PreparedStatement[] {
  const time = now();
  const seed = [
    ...DEFAULT_WALLETS.map(wallet => ['wallet', wallet.id, wallet] as const),
    ...DEFAULT_CATEGORIES.map(category => ['category', category.id, category] as const),
  ];
  return [
    db.prepare('INSERT INTO books (id, name, owner_id, version, created_at) VALUES (?, ?, ?, 1, ?)').bind(bookId, name, ownerId, time),
    ...seed.map(([kind, id, data]) => db.prepare(
      'INSERT INTO records (book_id, kind, id, data, version, updated_at, updated_by) VALUES (?, ?, ?, ?, 1, ?, ?)',
    ).bind(bookId, kind, id, JSON.stringify(data), time, ownerId)),
  ];
}

export function checkMutations(input: unknown): Mutation[] {
  if (!Array.isArray(input) || input.length > 500) throw new HttpError(400, 'Danh sách thay đổi không hợp lệ.');
  return input.map(item => {
    const mutation = item as Mutation;
    if (!mutation || !isKind(mutation.kind) || typeof mutation.id !== 'string' || !ID_PATTERN.test(mutation.id)) {
      throw new HttpError(400, 'Thay đổi không hợp lệ.');
    }
    if (mutation.data !== null && !validRecord(mutation.kind, mutation.id, mutation.data)) {
      throw new HttpError(400, `Dữ liệu ${mutation.kind} không hợp lệ.`);
    }
    const size = mutation.data === null ? 0 : JSON.stringify(mutation.data).length;
    if (size > 64_000) throw new HttpError(413, 'Một mục dữ liệu quá lớn.');
    return {kind: mutation.kind, id: mutation.id, data: mutation.data};
  });
}

/** Applies mutations atomically under a single new book version. Last write wins. */
export async function applyMutations(db: D1Database, bookId: string, userId: string, mutations: Mutation[]): Promise<number> {
  if (!mutations.length) {
    const row = await db.prepare('SELECT version FROM books WHERE id = ?').bind(bookId).first<{version: number}>();
    return row?.version ?? 0;
  }
  const time = now();
  const statements = [
    db.prepare('UPDATE books SET version = version + 1 WHERE id = ?').bind(bookId),
    ...mutations.map(mutation => db.prepare(`INSERT INTO records (book_id, kind, id, data, version, updated_at, updated_by)
      VALUES (?, ?, ?, ?, (SELECT version FROM books WHERE id = ?), ?, ?)
      ON CONFLICT(book_id, kind, id) DO UPDATE SET data = excluded.data, version = excluded.version,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(bookId, mutation.kind, mutation.id, mutation.data === null ? null : JSON.stringify(mutation.data), bookId, time, userId)),
    db.prepare('SELECT version FROM books WHERE id = ?').bind(bookId),
  ];
  const results = await db.batch<{version: number}>(statements);
  return results[results.length - 1].results[0]?.version ?? 0;
}

export async function listMembers(db: D1Database, bookId: string): Promise<Member[]> {
  const book = await db.prepare('SELECT owner_id FROM books WHERE id = ?').bind(bookId).first<{owner_id: string}>();
  const {results} = await db.prepare('SELECT id, name, email, avatar FROM users WHERE book_id = ? ORDER BY created_at')
    .bind(bookId).all<{id: string; name: string; email: string; avatar: string | null}>();
  return results.map(user => ({id: user.id, name: user.name, email: user.email, avatar: user.avatar, owner: user.id === book?.owner_id}));
}

export async function pull(db: D1Database, bookId: string, since: number): Promise<PullResponse> {
  const book = await db.prepare('SELECT id, name, owner_id, version FROM books WHERE id = ?').bind(bookId)
    .first<{id: string; name: string; owner_id: string; version: number}>();
  if (!book) throw new HttpError(404, 'Không tìm thấy sổ.');
  // A cursor from another book (after joining a family) or from the future means a full reload.
  const full = since <= 0 || since > book.version;
  const query = full
    ? db.prepare('SELECT kind, id, data, version, updated_at, updated_by FROM records WHERE book_id = ? AND data IS NOT NULL').bind(bookId)
    : db.prepare('SELECT kind, id, data, version, updated_at, updated_by FROM records WHERE book_id = ? AND version > ?').bind(bookId, since);
  const {results} = await query.all<{kind: string; id: string; data: string | null; version: number; updated_at: number; updated_by: string | null}>();
  const records: SyncRecord[] = [];
  for (const row of results) {
    if (!isKind(row.kind)) continue;
    let data = null;
    try { data = row.data === null ? null : JSON.parse(row.data); } catch { continue; }
    records.push({kind: row.kind, id: row.id, data, version: row.version, updatedAt: row.updated_at, updatedBy: row.updated_by ?? undefined});
  }
  return {
    version: book.version,
    records,
    members: await listMembers(db, bookId),
    book: {id: book.id, name: book.name, ownerId: book.owner_id},
    full,
  };
}
