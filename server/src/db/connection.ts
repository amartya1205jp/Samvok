import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LATEST_VERSION, migrate } from './migrations';

export type Db = DatabaseSync;

/**
 * Opens (creating if necessary) the SQLite database and applies pending migrations.
 * A new database is empty: no store, products or orders until the owner sets it up.
 */
export function openDatabase(databasePath: string): Db {
  if (databasePath !== ':memory:') fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (databasePath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (databasePath !== ':memory:' && version > 0 && version < LATEST_VERSION) backupBeforeUpgrade(db, databasePath, version);
  migrate(db);
  return db;
}

/**
 * Copies an existing database before it is upgraded, next to it in ./backups/. Migrations are
 * transactional, so a failed one changes nothing; this copy also covers a mistake in one that succeeds.
 * If the copy cannot be written the upgrade does not run.
 */
function backupBeforeUpgrade(db: Db, databasePath: string, from: number): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(path.dirname(databasePath), 'backups', `before-upgrade-v${from}-to-v${LATEST_VERSION}-${stamp}.db`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  console.log(`[samvok] database backup before upgrade (v${from} → v${LATEST_VERSION}): ${target}`);
}

let savepointCounter = 0;

/**
 * Runs `fn` atomically. Uses SAVEPOINTs so calls may nest safely.
 * node:sqlite is synchronous, so `fn` must be synchronous too.
 */
export function transaction<T>(db: Db, fn: () => T): T {
  const name = `sp_${++savepointCounter}`;
  db.exec(`SAVEPOINT ${name}`);
  try {
    const result = fn();
    db.exec(`RELEASE ${name}`);
    return result;
  } catch (err) {
    db.exec(`ROLLBACK TO ${name}`);
    db.exec(`RELEASE ${name}`);
    throw err;
  }
}
