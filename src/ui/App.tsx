import { useEffect, useState } from 'react';
import { TauriSqlAdapter } from '../engine/adapters/tauri-sql.js';
import { createEngine, type RuleEngine } from '../engine/index.js';
import type { DBAdapter } from '../engine/db-adapter.js';

interface BootState {
  db: DBAdapter;
  engine: RuleEngine;
  categoryCount: number;
}

export function App() {
  const [boot, setBoot] = useState<BootState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const db = await TauriSqlAdapter.open('sqlite:agenda.db');
        const engine = createEngine(db, { defaultInitiative: 'partial' });
        const rows = await db.select<{ n: number }>(
          'SELECT COUNT(*) as n FROM categories'
        );
        setBoot({ db, engine, categoryCount: rows[0]?.n ?? 0 });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  if (error) {
    return <div className="fatal">DB init failed: {error}</div>;
  }

  return (
    <div className="app">
      <header className="titlebar">
        <span className="brand">Agenda 123</span>
        <span className="status">
          {boot ? `${boot.categoryCount} categories loaded` : 'loading…'}
        </span>
      </header>
      <main className="main">
        <div className="placeholder">
          <p>Phase 1a scaffold — rule engine + Tauri shell wired up.</p>
          <p>Next: Main View, Category Manager, sample data.</p>
        </div>
      </main>
    </div>
  );
}
