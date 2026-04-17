// Agenda 123 — tauri-plugin-sql adapter (production)
//
// Used by the Tauri frontend. Talks to the Rust-side SQLite via the plugin.
// Schema migrations are run by the Rust side (see src-tauri/src/lib.rs),
// so `exec()` here is just a passthrough for runtime DDL that we do NOT
// expect to use in normal operation.

import Database from '@tauri-apps/plugin-sql';
import type { DBAdapter } from '../db-adapter.js';

export class TauriSqlAdapter implements DBAdapter {
  private constructor(private db: Database) {}

  static async open(path: string = 'sqlite:agenda.db'): Promise<TauriSqlAdapter> {
    const db = await Database.load(path);
    return new TauriSqlAdapter(db);
  }

  async exec(sql: string): Promise<void> {
    await this.db.execute(sql);
  }

  async execute(
    sql: string,
    params: unknown[] = []
  ): Promise<{ lastInsertId: number; rowsAffected: number }> {
    const result = await this.db.execute(sql, params);
    return {
      lastInsertId: Number(result.lastInsertId ?? 0),
      rowsAffected: result.rowsAffected,
    };
  }

  async select<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    return this.db.select<T[]>(sql, params);
  }
}
