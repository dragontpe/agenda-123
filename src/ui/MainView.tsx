import { useCallback, useEffect, useState } from 'react';
import type { DBAdapter } from '../engine/db-adapter.js';
import type { RuleEngine } from '../engine/index.js';
import { Section } from './Section.js';
import {
  createItemInView,
  getSectionedView,
  listViews,
  trashItem,
  type SectionedView,
  type ViewMeta,
} from './view-queries.js';
import { ViewSwitcher } from './ViewSwitcher.js';

interface Props {
  db: DBAdapter;
  engine: RuleEngine;
}

export function MainView({ db, engine }: Props) {
  const [views, setViews] = useState<ViewMeta[]>([]);
  const [currentViewId, setCurrentViewId] = useState<number | null>(null);
  const [view, setView] = useState<SectionedView | null>(null);
  const [busy, setBusy] = useState(false);

  // Load available views once
  useEffect(() => {
    (async () => {
      const vs = await listViews(db);
      setViews(vs);
      if (vs.length > 0 && currentViewId === null) {
        setCurrentViewId(vs[0]!.id);
      }
    })();
  }, [db, currentViewId]);

  // Refresh current view whenever the view ID changes
  const refresh = useCallback(async () => {
    if (currentViewId === null) return;
    const v = await getSectionedView(db, currentViewId);
    setView(v);
  }, [db, currentViewId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSubmit = async (
    text: string,
    sectionCategoryId: number | null
  ) => {
    if (currentViewId === null) return;
    setBusy(true);
    try {
      await createItemInView(
        db,
        (id, changes) => engine.processItem(id, changes),
        text,
        currentViewId,
        sectionCategoryId
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleTrash = async (id: number) => {
    await trashItem(db, id);
    await refresh();
  };

  return (
    <div className="main-view">
      <ViewSwitcher
        views={views}
        currentId={currentViewId}
        onSelect={setCurrentViewId}
      />
      <div className="view-body">
        {view === null ? (
          <p className="empty-state">Loading view…</p>
        ) : view.sections.length === 0 ? (
          <p className="empty-state">No items or sections.</p>
        ) : (
          view.sections.map((s, i) => (
            <Section
              key={s.category_id ?? `_other_${i}`}
              label={s.label}
              categoryId={s.category_id}
              items={s.items}
              showHeader={view.sections.length > 1 || s.category_id !== null}
              busy={busy}
              onSubmit={handleSubmit}
              onTrash={handleTrash}
            />
          ))
        )}
      </div>
    </div>
  );
}
