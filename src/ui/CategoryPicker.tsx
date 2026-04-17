import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import type { ItemWithAssignments } from './view-queries.js';
import type { PickerCategory } from './view-queries.js';

interface Props {
  item: ItemWithAssignments;
  categories: PickerCategory[];
  onToggle: (categoryId: number, assign: boolean) => Promise<void>;
  onSetValue?: (
    categoryId: number,
    field: 'value_number' | 'value_date',
    value: number | string | null
  ) => Promise<void>;
  onClose: () => void;
}

export function CategoryPicker({
  item,
  categories,
  onToggle,
  onSetValue,
  onClose,
}: Props) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pending, setPending] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Map current assignment state per-category for the item
  const assignmentMap = useMemo(() => {
    const m = new Map<number, { assigned: boolean; explicit: boolean }>();
    for (const a of item.assignments) {
      m.set(a.category_id, { assigned: true, explicit: a.explicit });
    }
    return m;
  }, [item]);

  // Inline value editor for numeric / date categories
  const handleValueChange = async (
    categoryId: number,
    kind: 'numeric' | 'date',
    raw: string
  ): Promise<void> => {
    if (!onSetValue) return;
    if (raw === '') {
      await onSetValue(categoryId, kind === 'numeric' ? 'value_number' : 'value_date', null);
      return;
    }
    if (kind === 'numeric') {
      const num = Number(raw);
      if (Number.isNaN(num)) return;
      await onSetValue(categoryId, 'value_number', num);
    } else {
      // date input value is YYYY-MM-DD; convert to epoch seconds (local noon)
      const d = new Date(raw + 'T12:00:00');
      if (Number.isNaN(d.getTime())) return;
      await onSetValue(categoryId, 'value_date', Math.floor(d.getTime() / 1000));
    }
  };

  const filtered = useMemo(() => {
    if (!query.trim()) return categories;
    const q = query.toLowerCase();
    return categories.filter((c) => c.name.toLowerCase().includes(q));
  }, [categories, query]);

  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, activeIndex]);

  const toggleAt = useCallback(
    async (idx: number) => {
      const cat = filtered[idx];
      if (!cat) return;
      const cur = assignmentMap.get(cat.id);
      const nextAssign = !cur?.assigned;
      setPending(cat.id);
      try {
        await onToggle(cat.id, nextAssign);
      } finally {
        setPending(null);
      }
    },
    [filtered, assignmentMap, onToggle]
  );

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void toggleAt(activeIndex);
    }
  };

  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div
        className="picker-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Category picker"
      >
        <header className="picker-header">
          <span className="picker-item-text">{item.text}</span>
          <button className="picker-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <input
          ref={inputRef}
          className="picker-search"
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKey}
          placeholder="Filter categories… (↑↓ Enter ⎋)"
        />
        <ul className="picker-list">
          {filtered.length === 0 ? (
            <li className="picker-empty">No categories match.</li>
          ) : (
            filtered.map((c, i) => {
              const state = assignmentMap.get(c.id);
              const assigned = state?.assigned ?? false;
              const explicit = state?.explicit ?? false;
              const isActive = i === activeIndex;
              const isPending = pending === c.id;
              const assignmentEntry = item.assignments.find(
                (a) => a.category_id === c.id
              );
              const numericValue =
                c.type === 'numeric' && assignmentEntry
                  ? (assignmentEntry as unknown as { value_number: number | null })
                      .value_number ?? null
                  : null;
              const dateValue =
                c.type === 'date' && assignmentEntry
                  ? (assignmentEntry as unknown as { value_date: number | null })
                      .value_date ?? null
                  : null;
              return (
                <li
                  key={c.id}
                  className={`picker-row ${isActive ? 'active' : ''} ${
                    isPending ? 'pending' : ''
                  }`}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={(e) => {
                    // Clicks on the value input shouldn't toggle
                    if ((e.target as HTMLElement).tagName === 'INPUT') return;
                    void toggleAt(i);
                  }}
                  style={{ paddingLeft: `${12 + c.depth * 16}px` }}
                >
                  <span
                    className={`picker-check ${
                      assigned ? (explicit ? 'explicit' : 'conditional') : 'off'
                    }`}
                    aria-hidden="true"
                  >
                    {assigned ? (explicit ? '✓' : '·') : ' '}
                  </span>
                  <span className="picker-name">
                    {c.name}
                    {c.type === 'numeric' && (
                      <span className="picker-type">#</span>
                    )}
                    {c.type === 'date' && (
                      <span className="picker-type">@</span>
                    )}
                  </span>
                  {c.type === 'numeric' && onSetValue && (
                    <input
                      className="picker-value"
                      type="number"
                      value={numericValue ?? ''}
                      onChange={(e) =>
                        void handleValueChange(c.id, 'numeric', e.target.value)
                      }
                      onClick={(e) => e.stopPropagation()}
                      placeholder="value"
                    />
                  )}
                  {c.type === 'date' && onSetValue && (
                    <input
                      className="picker-value"
                      type="date"
                      value={
                        dateValue !== null
                          ? new Date(dateValue * 1000)
                              .toISOString()
                              .slice(0, 10)
                          : ''
                      }
                      onChange={(e) =>
                        void handleValueChange(c.id, 'date', e.target.value)
                      }
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                  {assigned && !explicit && c.type === 'standard' && (
                    <span className="picker-hint">conditional</span>
                  )}
                </li>
              );
            })
          )}
        </ul>
        <footer className="picker-footer">
          <span className="picker-legend">
            <span className="legend-mark explicit">✓</span> explicit ·{' '}
            <span className="legend-mark conditional">·</span> conditional (rule)
          </span>
        </footer>
      </div>
    </div>
  );
}
