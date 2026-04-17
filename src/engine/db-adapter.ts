// Agenda 123 — DB adapter interface
//
// The engine talks to SQLite through this async interface. In tests we use
// BetterSqlite3Adapter (wraps sync calls). In production (Tauri) we use
// TauriSqlAdapter (wraps @tauri-apps/plugin-sql). The engine never imports
// either driver directly.
//
// The shape mirrors tauri-plugin-sql's API so the production adapter is a
// thin pass-through.

export interface DBAdapter {
  /** Execute raw DDL / multi-statement SQL (schema migrations, etc.) */
  exec(sql: string): Promise<void>;

  /** Execute a DML statement; returns rowid of last insert and affected count. */
  execute(
    sql: string,
    params?: unknown[]
  ): Promise<{ lastInsertId: number; rowsAffected: number }>;

  /** Run a SELECT and return typed rows. */
  select<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T[]>;
}
