// Minimal D1 stand-in backed by node:sqlite, covering the calls the worker makes.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';

type Value = string | number | null | Uint8Array | bigint;

export function createD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const dir = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(dir).filter(file => file.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(name, dir), 'utf8'));
  }
  const convert = (value: unknown): Value => {
    if (value === undefined) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    return value as Value;
  };
  class Statement {
    constructor(public sql: string, public args: Value[] = []) {}
    bind(...args: unknown[]) { return new Statement(this.sql, args.map(convert)); }
    async first<T>(column?: string): Promise<T | null> {
      const row = sqlite.prepare(this.sql).get(...this.args) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (column ? row[column] : {...row}) as T;
    }
    async all<T>() { return {results: sqlite.prepare(this.sql).all(...this.args).map(row => ({...row})) as T[], success: true, meta: {}}; }
    async run() { const info = sqlite.prepare(this.sql).run(...this.args); return {results: [], success: true, meta: {changes: Number(info.changes)}}; }
    execute() {
      const statement = sqlite.prepare(this.sql);
      if (statement.columns().length) return {results: statement.all(...this.args).map(row => ({...row})), success: true, meta: {}};
      statement.run(...this.args);
      return {results: [], success: true, meta: {}};
    }
  }
  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    sqlite,
  };
  return db as unknown as D1Database & {sqlite: DatabaseSync};
}

export function createR2() {
  const objects = new Map<string, {body: Uint8Array; contentType?: string}>();
  return {
    objects,
    async put(key: string, body: Uint8Array, options?: {httpMetadata?: {contentType?: string}}) {
      objects.set(key, {body: new Uint8Array(body), contentType: options?.httpMetadata?.contentType});
    },
    async get(key: string) {
      const object = objects.get(key);
      return object ? {body: object.body} : null;
    },
    async delete(key: string) { objects.delete(key); },
  } as unknown as R2Bucket & {objects: Map<string, {body: Uint8Array}>};
}
