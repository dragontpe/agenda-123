// Agenda 123 — read-path queries for views
//
// Phase 1b scope: list all non-trashed items with their assignments.
// Phase 2 will add view filter/section application.

import type { DBAdapter } from '../engine/db-adapter.js';
import { SYSTEM_CATEGORIES } from '../engine/types.js';

export interface ItemAssignment {
  category_id: number;
  category_name: string;
  explicit: boolean;
}

export interface ItemWithAssignments {
  id: number;
  text: string;
  note: string | null;
  entry_date: number | null;
  when_date: number | null;
  done_date: number | null;
  assignments: ItemAssignment[];
}

export async function getAllActiveItems(
  db: DBAdapter
): Promise<ItemWithAssignments[]> {
  const items = await db.select<{
    id: number;
    text: string;
    note: string | null;
    entry_date: number | null;
    when_date: number | null;
    done_date: number | null;
  }>(
    `SELECT i.id, i.text, i.note, i.entry_date, i.when_date, i.done_date
       FROM items i
      WHERE NOT EXISTS (
              SELECT 1 FROM assignments
               WHERE item_id = i.id AND category_id = ?)
      ORDER BY i.entry_date DESC, i.id DESC`,
    [SYSTEM_CATEGORIES.TRASH]
  );

  if (items.length === 0) return [];

  const ids = items.map((i) => i.id);
  const placeholders = ids.map(() => '?').join(',');
  const rows = await db.select<{
    item_id: number;
    category_id: number;
    category_name: string;
    explicit: number;
  }>(
    `SELECT a.item_id, a.category_id, c.name as category_name, a.explicit
       FROM assignments a
       JOIN categories c ON c.id = a.category_id
      WHERE a.item_id IN (${placeholders})
        AND c.is_system = 0
      ORDER BY a.rowid`,
    ids
  );

  const byItem = new Map<number, ItemAssignment[]>();
  for (const r of rows) {
    let arr = byItem.get(r.item_id);
    if (!arr) {
      arr = [];
      byItem.set(r.item_id, arr);
    }
    arr.push({
      category_id: r.category_id,
      category_name: r.category_name,
      explicit: r.explicit === 1,
    });
  }

  return items.map((it) => ({
    ...it,
    assignments: byItem.get(it.id) ?? [],
  }));
}

export async function createItemAndProcess(
  db: DBAdapter,
  processItem: (id: number, changes: { kind: 'text' }[]) => Promise<void>,
  text: string
): Promise<number> {
  const result = await db.execute(
    'INSERT INTO items (text, entry_date) VALUES (?, unixepoch())',
    [text]
  );
  const id = result.lastInsertId;
  await processItem(id, [{ kind: 'text' }]);
  return id;
}

export async function trashItem(db: DBAdapter, itemId: number): Promise<void> {
  await db.execute(
    `INSERT INTO assignments (item_id, category_id, explicit)
     VALUES (?, ?, 1)
     ON CONFLICT(item_id, category_id) DO UPDATE SET explicit = 1`,
    [itemId, SYSTEM_CATEGORIES.TRASH]
  );
}
