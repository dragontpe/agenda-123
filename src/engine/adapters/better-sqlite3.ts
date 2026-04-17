// Agenda 123 — better-sqlite3 adapter (tests only)
//
// Wraps the synchronous better-sqlite3 API in Promises so the engine — which
// is async end-to-end — can drive it transparently. Not used in the Tauri
// production build.

import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { DBAdapter } from '../db-adapter.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export class BetterSqlite3Adapter implements DBAdapter {
  constructor(private db: Database.Database) {}

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  async execute(
    sql: string,
    params: unknown[] = []
  ): Promise<{ lastInsertId: number; rowsAffected: number }> {
    const result = this.db.prepare(sql).run(...(params as never[]));
    return {
      lastInsertId: Number(result.lastInsertRowid),
      rowsAffected: result.changes,
    };
  }

  async select<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }
}

/** Build a fresh in-memory test adapter preloaded with the schema. */
export async function createTestAdapter(): Promise<DBAdapter> {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const adapter = new BetterSqlite3Adapter(db);
  const schema = readFileSync(join(__dirname, '..', 'schema.sql'), 'utf8');
  await adapter.exec(schema);
  return adapter;
}
