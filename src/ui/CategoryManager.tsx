import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { DBAdapter } from '../engine/db-adapter.js';
import type { RuleEngine } from '../engine/index.js';
import { RulePanel } from './RulePanel.js';
import {
  createCategoryRecord,
  deleteCategoryRecord,
  listActiveItemIds,
  listCategoryRecords,
  updateCategoryRecord,
  type CategoryRecord,
  type CategoryUpdate,
} from './view-queries.js';

interface Props {
  db: DBAdapter;
  engine: RuleEngine;
  onClose: () => void;
  onChanged: () => void;
}

interface TreeNode extends CategoryRecord {
  depth: number;
}

function buildTree(cats: CategoryRecord[]): TreeNode[] {
  const byParent = new Map<number | null, CategoryRecord[]>();
  for (const c of cats) {
    let arr = byParent.get(c.parent_id);
    if (!arr) {
      arr = [];
      byParent.set(c.parent_id, arr);
    }
    arr.push(c);
  }
  const out: TreeNode[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const c of byParent.get(parent) ?? []) {
      out.push({ ...c, depth });
      walk(c.id, depth + 1);
    }
  };
  // Tree visible to user: skip MAIN (id 1) and other system roots
  walk(1, 0);
  return out;
}

export function CategoryManager({ db, engine, onClose, onChanged }: Props) {
  const [cats, setCats] = useState<CategoryRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<CategoryUpdate>({});
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<
    'standard' | 'numeric' | 'date' | 'unindexed'
  >('standard');
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const fresh = await listCategoryRecords(db);
    setCats(fresh);
  }, [db]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const tree = useMemo(() => buildTree(cats), [cats]);
  const selected = useMemo(
    () => cats.find((c) => c.id === selectedId) ?? null,
    [cats, selectedId]
  );

  // Reset the draft whenever selection changes
  useEffect(() => {
    if (selected) {
      setDraft({
        name: selected.name,
        short_name: selected.short_name,
        also_match: selected.also_match,
        match_name: selected.match_name,
        match_short: selected.match_short,
        exclusive: selected.exclusive,
        initiative_override: selected.initiative_override,
      });
      // Focus name input for quick editing
      setTimeout(() => nameInputRef.current?.focus(), 20);
    } else {
      setDraft({});
    }
  }, [selected]);

  // Escape to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const triggerRecompute = async () => {
    await engine.rebuildDependencyIndex();
    const ids = await listActiveItemIds(db);
    if (ids.length > 0) {
      await engine.batchProcess(ids, [{ kind: 'text' }]);
    }
  };

  const handleSave = async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await updateCategoryRecord(db, selected.id, draft);
      await triggerRecompute();
      await refresh();
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!selected || selected.is_system || busy) return;
    if (selected.item_count > 0 || selected.child_count > 0) {
      const confirmed = confirm(
        `Delete "${selected.name}"? ${selected.item_count} item assignment(s) and ${selected.child_count} child categor(y|ies) will be removed.`
      );
      if (!confirmed) return;
    }
    setBusy(true);
    try {
      await deleteCategoryRecord(db, selected.id);
      setSelectedId(null);
      await triggerRecompute();
      await refresh();
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    const parentId = selected?.id ?? 1; // under selected, else under MAIN
    setBusy(true);
    try {
      const newId = await createCategoryRecord(db, {
        name,
        parent_id: parentId,
        type: newType,
      });
      setNewName('');
      setNewType('standard');
      await triggerRecompute();
      await refresh();
      onChanged();
      setSelectedId(newId);
    } finally {
      setBusy(false);
    }
  };

  const onAddKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleAdd();
    }
  };

  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div
        className="manager-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Category Manager"
      >
        <header className="picker-header">
          <span className="picker-item-text">Categories</span>
          <button className="picker-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="manager-body">
          <aside className="manager-tree">
            <ul className="tree-list">
              {tree.map((node) => (
                <li
                  key={node.id}
                  className={`tree-row ${
                    node.id === selectedId ? 'active' : ''
                  } ${node.is_system ? 'system' : ''}`}
                  style={{ paddingLeft: `${10 + node.depth * 14}px` }}
                  onClick={() => setSelectedId(node.id)}
                >
                  <span className="tree-name">{node.name}</span>
                  {node.exclusive && (
                    <span className="tree-flag" title="exclusive children">
                      excl
                    </span>
                  )}
                  {node.item_count > 0 && (
                    <span className="tree-count">{node.item_count}</span>
                  )}
                </li>
              ))}
            </ul>

            <div className="manager-add">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={onAddKey}
                placeholder={
                  selected
                    ? `add under ${selected.name}…`
                    : 'add top-level category…'
                }
                disabled={busy}
              />
              <select
                value={newType}
                onChange={(e) =>
                  setNewType(
                    e.target.value as
                      | 'standard'
                      | 'numeric'
                      | 'date'
                      | 'unindexed'
                  )
                }
                title="Category type"
              >
                <option value="standard">std</option>
                <option value="numeric">#</option>
                <option value="date">@</option>
                <option value="unindexed">txt</option>
              </select>
              <button
                onClick={() => void handleAdd()}
                disabled={busy || !newName.trim()}
              >
                +
              </button>
            </div>
          </aside>

          <section className="manager-editor">
            {!selected ? (
              <p className="manager-empty">Select a category to edit.</p>
            ) : selected.is_system ? (
              <p className="manager-empty">
                <strong>{selected.name}</strong> is a system category and cannot
                be edited.
              </p>
            ) : (
              <>
                <label className="field">
                  <span>Name</span>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draft.name ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, name: e.target.value }))
                    }
                  />
                </label>

                <label className="field">
                  <span>Short name</span>
                  <input
                    type="text"
                    value={draft.short_name ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        short_name: e.target.value || null,
                      }))
                    }
                    placeholder="optional alias"
                  />
                </label>

                <label className="field">
                  <span>Also match</span>
                  <input
                    type="text"
                    value={draft.also_match ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        also_match: e.target.value || null,
                      }))
                    }
                    placeholder="synonyms; separated; by; semicolons"
                  />
                </label>

                <div className="field-inline">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={draft.match_name ?? false}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, match_name: e.target.checked }))
                      }
                    />
                    match name
                  </label>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={draft.match_short ?? false}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          match_short: e.target.checked,
                        }))
                      }
                    />
                    match short
                  </label>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={draft.exclusive ?? false}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, exclusive: e.target.checked }))
                      }
                    />
                    exclusive children
                  </label>
                </div>

                <label className="field">
                  <span>Initiative</span>
                  <select
                    value={draft.initiative_override ?? ''}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        initiative_override:
                          (e.target.value as
                            | 'exact'
                            | 'partial'
                            | 'minimal'
                            | '') || null,
                      }))
                    }
                  >
                    <option value="">default (partial)</option>
                    <option value="exact">exact</option>
                    <option value="partial">partial</option>
                    <option value="minimal">minimal</option>
                  </select>
                </label>

                <p className="manager-meta">
                  type: {selected.type} · {selected.item_count} item
                  {selected.item_count === 1 ? '' : 's'} · {selected.child_count}{' '}
                  child categor{selected.child_count === 1 ? 'y' : 'ies'}
                </p>

                <div className="manager-actions">
                  <button
                    className="manager-delete"
                    onClick={() => void handleDelete()}
                    disabled={busy}
                  >
                    Delete
                  </button>
                  <button
                    className="manager-save"
                    onClick={() => void handleSave()}
                    disabled={busy}
                  >
                    {busy ? 'saving…' : 'Save'}
                  </button>
                </div>

                <RulePanel
                  db={db}
                  engine={engine}
                  category={selected}
                  onChanged={onChanged}
                />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
