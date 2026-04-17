import { useCallback, useEffect, useState } from 'react';
import type { DBAdapter } from '../engine/db-adapter.js';
import type { RuleEngine } from '../engine/index.js';
import { CategoryPicker } from './CategoryPicker.js';
import { Section } from './Section.js';
import {
  createItemInView,
  getSectionedView,
  listCategoriesFlat,
  listViews,
  setItemAssignment,
  setItemValue,
  toggleDone,
  trashItem,
  type ItemWithAssignments,
  type PickerCategory,
  type SectionedView,
  type ViewMeta,
} from './view-queries.js';
import { ViewSwitcher } from './ViewSwitcher.js';

interface Props {
  db: DBAdapter;
  engine: RuleEngine;
  onMode?: (mode: 'READY' | 'EDIT' | 'WAIT') => void;
  onViewMeta?: (viewName: string | null, itemCount: number, categoryCount: number) => void;
}

export function MainView({ db, engine, onMode, onViewMeta }: Props) {
  const [views, setViews] = useState<ViewMeta[]>([]);
  const [currentViewId, setCurrentViewId] = useState<number | null>(null);
  const [view, setView] = useState<SectionedView | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ItemWithAssignments | null>(null);
  const [pickerCategories, setPickerCategories] = useState<PickerCategory[]>([]);

  // Load available views once
  useEffect(() => {
    (async () => {
      const vs = await listViews(db);
      setViews(vs);
      if (vs.length > 0 && currentViewId === null) {
        setCurrentViewId(vs[0]!.id);
      }
      // Report counts up even if no views — status bar would otherwise go stale
      if (vs.length === 0) {
        onViewMeta?.(null, 0, 0);
      }
    })();
  }, [db, currentViewId, onViewMeta]);

  // Refresh current view whenever the view ID changes
  const refresh = useCallback(async () => {
    if (currentViewId === null) return;
    const v = await getSectionedView(db, currentViewId);
    setView(v);
  }, [db, currentViewId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Surface mode + view meta up to the titlebar/status bar
  useEffect(() => {
    onMode?.(busy ? 'WAIT' : 'READY');
  }, [busy, onMode]);

  useEffect(() => {
    if (!view) return;
    const itemCount = view.sections.reduce((n, s) => n + s.items.length, 0);
    onViewMeta?.(view.view.name, itemCount, pickerCategories.length);
  }, [view, pickerCategories.length, onViewMeta]);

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

  const handleToggleDone = async (id: number, done: boolean) => {
    await toggleDone(db, id, done);
    await refresh();
  };

  // Keep picker categories fresh (also powers status-bar cat count)
  useEffect(() => {
    (async () => {
      const cats = await listCategoriesFlat(db);
      setPickerCategories(cats);
    })();
  }, [db]);

  const openPicker = async (item: ItemWithAssignments) => {
    if (pickerCategories.length === 0) {
      const cats = await listCategoriesFlat(db);
      setPickerCategories(cats);
    }
    setEditing(item);
  };

  const handleToggle = async (categoryId: number, assign: boolean) => {
    if (!editing) return;
    await setItemAssignment(
      db,
      (id, changes) => engine.processItem(id, changes),
      editing.id,
      categoryId,
      assign
    );
    await refreshAfterEdit();
  };

  const handleSetValue = async (
    categoryId: number,
    field: 'value_number' | 'value_date',
    value: number | string | null
  ) => {
    if (!editing) return;
    await setItemValue(
      db,
      (id, changes) => engine.processItem(id, changes),
      editing.id,
      categoryId,
      field,
      value
    );
    await refreshAfterEdit();
  };

  const refreshAfterEdit = async () => {
    if (currentViewId === null) return;
    const v = await getSectionedView(db, currentViewId);
    setView(v);
    if (editing) {
      const fresh = v?.sections
        .flatMap((s) => s.items)
        .find((it) => it.id === editing.id);
      if (fresh) setEditing(fresh);
    }
  };

  return (
    <div className="main-view">
      <ViewSwitcher
        views={views}
        currentId={currentViewId}
        onSelect={setCurrentViewId}
      />
      <div className="view-body">
        {views.length === 0 ? (
          <div className="empty-view">
            <p className="empty-view-title">NO VIEWS YET</p>
            <p className="empty-view-body">
              You started empty — no categories or views exist. Use{' '}
              <strong>Cats (⌘⇧C)</strong> to add categories, or{' '}
              <strong>Reset (⌘⇧R) → Reset to sample data</strong> to bring back
              the starter set.
            </p>
          </div>
        ) : view === null ? (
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
              onEdit={openPicker}
              onToggleDone={handleToggleDone}
              onTrash={handleTrash}
            />
          ))
        )}
      </div>
      {editing && (
        <CategoryPicker
          item={editing}
          categories={pickerCategories}
          onToggle={handleToggle}
          onSetValue={handleSetValue}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
