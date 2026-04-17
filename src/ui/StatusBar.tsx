import { useEffect, useState } from 'react';

interface Props {
  mode: 'READY' | 'EDIT' | 'WAIT';
  viewName: string | null;
  itemCount: number;
  categoryCount: number;
}

export function StatusBar({ mode, viewName, itemCount, categoryCount }: Props) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const day = now.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const time = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <footer className="statusbar">
      <span className="statusbar-mode">{mode}</span>
      {viewName && (
        <span className="statusbar-segment">
          view: <strong>{viewName}</strong>
        </span>
      )}
      <span className="statusbar-segment">
        items: <strong>{itemCount}</strong>
      </span>
      <span className="statusbar-segment">
        cats: <strong>{categoryCount}</strong>
      </span>
      <span className="statusbar-spacer" />
      <span className="statusbar-segment">
        {day} {time}
      </span>
    </footer>
  );
}
