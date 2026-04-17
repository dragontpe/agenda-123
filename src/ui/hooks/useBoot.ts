import { useEffect, useState } from 'react';
import { TauriSqlAdapter } from '../../engine/adapters/tauri-sql.js';
import { createEngine, type RuleEngine } from '../../engine/index.js';
import type { DBAdapter } from '../../engine/db-adapter.js';
import { seedIfEmpty } from '../seed.js';

interface BootReady {
  db: DBAdapter;
  engine: RuleEngine;
  seeded: boolean;
}

export type BootStatus =
  | { kind: 'loading' }
  | ({ kind: 'ready' } & BootReady)
  | { kind: 'error'; message: string };

// Module-level singleton — ensures boot runs exactly once even when React 18
// StrictMode double-invokes useEffect in dev. Two concurrent `Database.load`
// calls on the same SQLite file race each other for the write lock during
// migration → "database is locked" (SQLITE_BUSY).
let bootPromise: Promise<BootReady> | null = null;

function bootOnce(): Promise<BootReady> {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const db = await TauriSqlAdapter.open('sqlite:agenda.db');
    const engine = createEngine(db, { defaultInitiative: 'partial' });
    const seeded = await seedIfEmpty(db);
    return { db, engine, seeded };
  })().catch((e) => {
    // Let a retry happen on next mount if boot failed — don't cache the error.
    bootPromise = null;
    throw e;
  });
  return bootPromise;
}

export function useBoot(): BootStatus {
  const [status, setStatus] = useState<BootStatus>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    bootOnce()
      .then((ready) => {
        if (!cancelled) setStatus({ kind: 'ready', ...ready });
      })
      .catch((e) => {
        if (!cancelled)
          setStatus({
            kind: 'error',
            message: e instanceof Error ? e.message : String(e),
          });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return status;
}
