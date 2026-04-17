import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import type { DBAdapter } from '../engine/db-adapter.js';
import type { RuleEngine } from '../engine/index.js';
import { ItemRow } from './ItemRow.js';
import {
  createItemAndProcess,
  getAllActiveItems,
  trashItem,
  type ItemWithAssignments,
} from './view-queries.js';

interface Props {
  db: DBAdapter;
  engine: RuleEngine;
}

export function MainView({ db, engine }: Props) {
  const [items, setItems] = useState<ItemWithAssignments[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const rows = await getAllActiveItems(db);
    setItems(rows);
  }, [db]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await createItemAndProcess(
        db,
        (id, changes) => engine.processItem(id, changes),
        text
      );
      setDraft('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const handleTrash = async (id: number) => {
    await trashItem(db, id);
    await refresh();
  };

  return (
    <section className="main-view">
      <div className="entry">
        <span className="entry-prompt" aria-hidden="true">
          ›
        </span>
        <input
          className="entry-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder="Type an item and press Enter (e.g. Call Dave about budget)"
          autoFocus
          disabled={busy}
        />
      </div>
      <div className="view-body">
        {items.length === 0 ? (
          <p className="empty-state">
            No items yet. Try: <em>Call Dave about budget</em>
          </p>
        ) : (
          <ul className="item-list">
            {items.map((it) => (
              <ItemRow key={it.id} item={it} onTrash={handleTrash} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
