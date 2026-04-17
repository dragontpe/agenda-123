import { useState, type KeyboardEvent } from 'react';
import { ItemRow } from './ItemRow.js';
import type { ItemWithAssignments } from './view-queries.js';

interface Props {
  label: string;
  categoryId: number | null;
  items: ItemWithAssignments[];
  showHeader: boolean;
  busy: boolean;
  onSubmit: (text: string, sectionCategoryId: number | null) => Promise<void>;
  onEdit: (item: ItemWithAssignments) => void;
  onToggleDone: (id: number, done: boolean) => void;
  onTrash: (id: number) => void;
}

export function Section({
  label,
  categoryId,
  items,
  showHeader,
  busy,
  onSubmit,
  onEdit,
  onToggleDone,
  onTrash,
}: Props) {
  const [draft, setDraft] = useState('');

  const submit = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    await onSubmit(text, categoryId);
    setDraft('');
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <section className="section-block">
      {showHeader && (
        <h2 className="section-header">
          <span className="section-label">{label}</span>
          <span className="section-filler" aria-hidden="true" />
          <span className="section-count">{items.length}</span>
        </h2>
      )}
      <ul className="item-list">
        {items.map((it) => (
          <ItemRow
            key={it.id}
            item={it}
            onEdit={onEdit}
            onToggleDone={onToggleDone}
            onTrash={onTrash}
          />
        ))}
        <li className="section-entry">
          <span className="entry-prompt" aria-hidden="true">
            ›
          </span>
          <input
            className="entry-input section-input"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={
              categoryId !== null
                ? `add to ${label}…`
                : showHeader
                ? 'add to Other…'
                : 'Type an item and press Enter (e.g. Call Dave about budget)'
            }
            disabled={busy}
          />
        </li>
      </ul>
    </section>
  );
}
