import type {Bindings} from './lib';
import {HttpError, now} from './lib';

export type Variant = 'full' | 'thumb';
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
// D1 rows cannot hold much more than 2 MB, so the fallback store keeps photos below that.
const MAX_D1_PHOTO_BYTES = 1_900_000;

export function photoVariant(value: string | undefined): Variant {
  return value === 'thumb' ? 'thumb' : 'full';
}

export function sniffType(bytes: Uint8Array, declared = ''): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  const brand = String.fromCharCode(...bytes.slice(8, 12));
  if (String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp' && /^(heic|heix|mif1|msf1|heif)$/.test(brand)) return 'image/heic';
  const type = declared.split(';')[0].trim().toLowerCase();
  return TYPES.has(type) ? type : '';
}

export async function storePhoto(env: Bindings, bookId: string, id: string, variant: Variant, bytes: Uint8Array, declared = '') {
  if (!bytes.byteLength) throw new HttpError(400, 'Ảnh trống.');
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new HttpError(413, 'Ảnh lớn hơn 15 MB.');
  const contentType = sniffType(bytes, declared);
  if (!contentType) throw new HttpError(415, 'Chỉ nhận ảnh JPEG, PNG, WebP hoặc HEIC.');
  const owner = await env.DB.prepare('SELECT book_id FROM photos WHERE id = ? LIMIT 1').bind(id).first<{book_id: string}>();
  if (owner && owner.book_id !== bookId) throw new HttpError(409, 'Mã ảnh đã được dùng.');
  let data: Uint8Array | null = null;
  if (env.PHOTOS) {
    await env.PHOTOS.put(`${bookId}/${id}/${variant}`, bytes, {httpMetadata: {contentType}});
  } else {
    if (bytes.byteLength > MAX_D1_PHOTO_BYTES) throw new HttpError(413, 'Ảnh quá lớn cho bộ nhớ D1. Hãy bật R2 hoặc giảm kích thước ảnh.');
    data = bytes;
  }
  await env.DB.prepare(`INSERT INTO photos (id, variant, book_id, content_type, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id, variant) DO UPDATE SET content_type = excluded.content_type, size = excluded.size, data = excluded.data`)
    .bind(id, variant, bookId, contentType, bytes.byteLength, data, now()).run();
}

export async function loadPhoto(env: Bindings, bookId: string, id: string, variant: Variant): Promise<Response | null> {
  const {results} = await env.DB.prepare('SELECT variant, content_type, data FROM photos WHERE id = ? AND book_id = ?')
    .bind(id, bookId).all<{variant: Variant; content_type: string; data: ArrayBuffer | number[] | Uint8Array | null}>();
  const row = results.find(item => item.variant === variant) ?? results.find(item => item.variant === 'full');
  if (!row) return null;
  let body: BodyInit | null = null;
  if (row.data) {
    body = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data as ArrayBuffer);
  } else if (env.PHOTOS) {
    const object = await env.PHOTOS.get(`${bookId}/${id}/${row.variant}`);
    if (object) body = object.body;
  }
  if (!body) return null;
  return new Response(body, {headers: {
    'Content-Type': row.content_type,
    // Photo ids never change content, except a thumbnail added later. A day keeps that short.
    'Cache-Control': row.variant === variant ? 'private, max-age=31536000, immutable' : 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
  }});
}

export async function deletePhoto(env: Bindings, bookId: string, id: string) {
  const {results} = await env.DB.prepare('SELECT variant FROM photos WHERE id = ? AND book_id = ?').bind(id, bookId).all<{variant: string}>();
  if (env.PHOTOS) await Promise.all(results.map(row => env.PHOTOS!.delete(`${bookId}/${id}/${row.variant}`)));
  await env.DB.prepare('DELETE FROM photos WHERE id = ? AND book_id = ?').bind(id, bookId).run();
}
