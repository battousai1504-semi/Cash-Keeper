import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';

export function localDatabase(filename) {
  const database = new DatabaseSync(filename);
  database.exec(`PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS local_auth_migrations (name TEXT PRIMARY KEY);`);
  const migrations = new URL('../drizzle/',import.meta.url);
  for (const name of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort()) {
    database.exec('BEGIN IMMEDIATE');
    try {
      if (!database.prepare('SELECT 1 FROM local_auth_migrations WHERE name = ?').get(name)) {
        database.exec(readFileSync(new URL(name,migrations),'utf-8'));
        database.prepare('INSERT INTO local_auth_migrations VALUES (?)').run(name);
      }
      database.exec('COMMIT');
    } catch(error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
  const db = {
    prepare(sql) {
      return {
        // Match the D1 calls the auth routes use, including RETURNING queries in a batch.
        bind(...args) {
          return {
            execute() {
              const statement = database.prepare(sql);
              if (statement.columns().length) return {results:statement.all(...args)};
              statement.run(...args);
              return {results:[]};
            },
            first() {return database.prepare(sql).get(...args) || null;},
            run() {return database.prepare(sql).run(...args);}
          };
        }
      };
    },
    batch(statements) {
      database.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(statement=>statement.execute());
        database.exec('COMMIT');
        return results;
      } catch(error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    close() {database.close();}
  };
  return db;
}
