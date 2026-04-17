import type { ViewMeta } from './view-queries.js';

interface Props {
  views: ViewMeta[];
  currentId: number | null;
  onSelect: (id: number) => void;
}

export function ViewSwitcher({ views, currentId, onSelect }: Props) {
  if (views.length === 0) return null;
  return (
    <nav className="view-switcher" aria-label="Views">
      {views.map((v) => (
        <button
          key={v.id}
          className={`view-tab ${v.id === currentId ? 'active' : ''}`}
          onClick={() => onSelect(v.id)}
        >
          {v.name}
        </button>
      ))}
    </nav>
  );
}
