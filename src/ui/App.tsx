import { useBoot } from './hooks/useBoot.js';
import { MainView } from './MainView.js';

export function App() {
  const boot = useBoot();

  if (boot.kind === 'error') {
    return (
      <div className="fatal">
        <div className="fatal-title">Boot failed</div>
        <pre>{boot.message}</pre>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="titlebar">
        <span className="brand">Agenda 123</span>
        <span className="status">
          {boot.kind === 'loading'
            ? 'loading…'
            : boot.seeded
            ? 'sample data seeded'
            : 'ready'}
        </span>
      </header>
      <main className="main">
        {boot.kind === 'ready' ? (
          <MainView db={boot.db} engine={boot.engine} />
        ) : (
          <div className="placeholder">Loading database…</div>
        )}
      </main>
    </div>
  );
}
