import { useEffect, useState } from 'react';
import { CategoryManager } from './CategoryManager.js';
import { useBoot } from './hooks/useBoot.js';
import { MainView } from './MainView.js';
import { ResetDialog } from './ResetDialog.js';
import { seedIfEmpty } from './seed.js';
import { SplashScreen } from './SplashScreen.js';
import { StatusBar } from './StatusBar.js';
import { wipeUserData } from './view-queries.js';

export function App() {
  const boot = useBoot();
  const [managerOpen, setManagerOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mode, setMode] = useState<'READY' | 'EDIT' | 'WAIT'>('READY');
  const [viewName, setViewName] = useState<string | null>(null);
  const [itemCount, setItemCount] = useState(0);
  const [categoryCount, setCategoryCount] = useState(0);
  const [splashDismissed, setSplashDismissed] = useState(false);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setManagerOpen((o) => !o);
      }
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setResetOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [resetReport, setResetReport] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  async function snapshot(): Promise<string> {
    if (boot.kind !== 'ready') return '';
    const rows = await boot.db.select<{
      items: number;
      cats: number;
      views: number;
      conds: number;
      acts: number;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM items) as items,
         (SELECT COUNT(*) FROM categories WHERE is_system = 0) as cats,
         (SELECT COUNT(*) FROM views) as views,
         (SELECT COUNT(*) FROM conditions) as conds,
         (SELECT COUNT(*) FROM actions) as acts`
    );
    const r = rows[0];
    if (!r) return '?';
    return `items=${r.items} cats=${r.cats} views=${r.views} cond=${r.conds} act=${r.acts}`;
  }

  const doReset = async (seed: boolean): Promise<void> => {
    if (boot.kind !== 'ready') return;
    setMode('WAIT');
    setResetOpen(false);
    setLastError(null);
    try {
      const before = await snapshot();
      await wipeUserData(boot.db);
      const afterWipe = await snapshot();
      if (seed) await seedIfEmpty(boot.db);
      const afterSeed = seed ? await snapshot() : afterWipe;
      await boot.engine.rebuildDependencyIndex();
      setRefreshKey((k) => k + 1);
      setResetReport(
        seed
          ? `before: ${before} · wiped: ${afterWipe} · seeded: ${afterSeed}`
          : `before: ${before} · emptied: ${afterWipe}`
      );
      setTimeout(() => setResetReport(null), 8000);
    } catch (e) {
      setLastError(
        'Reset failed: ' + (e instanceof Error ? e.message : String(e))
      );
    } finally {
      setMode('READY');
    }
  };

  // Any key / click dismisses the splash once boot is ready
  useEffect(() => {
    if (splashDismissed) return;
    const dismiss = () => setSplashDismissed(true);
    window.addEventListener('keydown', dismiss);
    window.addEventListener('mousedown', dismiss);
    return () => {
      window.removeEventListener('keydown', dismiss);
      window.removeEventListener('mousedown', dismiss);
    };
  }, [splashDismissed]);

  if (boot.kind === 'error') {
    return (
      <div className="fatal">
        <div className="fatal-title">Boot failed</div>
        <pre>{boot.message}</pre>
      </div>
    );
  }

  // Splash sticks around until (a) boot is ready AND (b) user presses a key / clicks.
  const showSplash = boot.kind === 'loading' || !splashDismissed;
  if (showSplash) {
    return (
      <SplashScreen
        message={
          boot.kind === 'loading' ? 'LOADING DATABASE…' : 'PRESS ANY KEY'
        }
        ready={boot.kind === 'ready'}
      />
    );
  }

  return (
    <div className="app">
      <header className="titlebar">
        <span className="brand">{viewName ?? 'Agenda 123'}</span>
        <div className="titlebar-right">
          <button
            className="titlebar-btn"
            onClick={() => setManagerOpen(true)}
            title="Categories (⌘⇧C)"
          >
            Cats
          </button>
          <button
            className="titlebar-btn titlebar-btn-subtle"
            onClick={() => setResetOpen(true)}
            title="Reset data (⌘⇧R)"
          >
            Reset
          </button>
        </div>
      </header>
      {(resetReport || lastError) && (
        <div
          className={`banner ${lastError ? 'banner-error' : 'banner-info'}`}
          onClick={() => {
            setResetReport(null);
            setLastError(null);
          }}
          title="Click to dismiss"
        >
          {lastError ?? resetReport}
        </div>
      )}
      <main className="main">
        <MainView
          key={refreshKey}
          db={boot.db}
          engine={boot.engine}
          onMode={setMode}
          onViewMeta={(name, items, cats) => {
            setViewName(name);
            setItemCount(items);
            setCategoryCount(cats);
          }}
        />
      </main>
      <StatusBar
        mode={mode}
        viewName={viewName}
        itemCount={itemCount}
        categoryCount={categoryCount}
      />
      {managerOpen && (
        <CategoryManager
          db={boot.db}
          engine={boot.engine}
          onClose={() => setManagerOpen(false)}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      )}
      {resetOpen && (
        <ResetDialog
          onReseedSamples={() => void doReset(true)}
          onEmpty={() => void doReset(false)}
          onClose={() => setResetOpen(false)}
        />
      )}
    </div>
  );
}
