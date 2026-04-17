import { useEffect, useState } from 'react';
import { TauriSqlAdapter } from '../../engine/adapters/tauri-sql.js';
import { createEngine, type RuleEngine } from '../../engine/index.js';
import type { DBAdapter } from '../../engine/db-adapter.js';
import { seedIfEmpty } from '../seed.js';

export type BootStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; db: DBAdapter; engine: RuleEngine; seeded: boolean }
  | { kind: 'error'; message: string };

export function useBoot(): BootStatus {
  const [status, setStatus] = useState<BootStatus>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = await TauriSqlAdapter.open('sqlite:agenda.db');
        const engine = createEngine(db, { defaultInitiative: 'partial' });
        const seeded = await seedIfEmpty(db);
        if (cancelled) return;
        setStatus({ kind: 'ready', db, engine, seeded });
      } catch (e) {
        if (cancelled) return;
        setStatus({
          kind: 'error',
          message: e instanceof Error ? e.message : String(e),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return status;
}
