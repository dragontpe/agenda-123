import { useEffect, useState } from 'react';
import { CategoryManager } from './CategoryManager.js';
import { useBoot } from './hooks/useBoot.js';
import { MainView } from './MainView.js';
import { seedIfEmpty } from './seed.js';
import { SplashScreen } from './SplashScreen.js';
import { StatusBar } from './StatusBar.js';
import { wipeUserData } from './view-queries.js';

export function App() {
  const boot = useBoot();
  const [managerOpen, setManagerOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [mode, setMode] = useState<'READY' | 'EDIT' | 'WAIT'>('READY');
  const [viewName, setViewName] = useState<string | null>(null);
  const [itemCount, setItemCount] = useState(0);
  const [categoryCount, setCategoryCount] = useState(0);
  const [splashDismissed, setSplashDismissed] = useState(false);

  // Cmd+Shift+C opens the Category Manager
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setManagerOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
            onClick={async () => {
              if (
                !confirm(
                  'Reset all data? All items, categories, and views will be restored to the sample defaults.'
                )
              )
                return;
              setMode('WAIT');
              await wipeUserData(boot.db);
              await seedIfEmpty(boot.db);
              await boot.engine.rebuildDependencyIndex();
              setRefreshKey((k) => k + 1);
              setMode('READY');
            }}
            title="Reset all data to sample defaults"
          >
            Reset
          </button>
        </div>
      </header>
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
    </div>
  );
}
