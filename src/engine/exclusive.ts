// Agenda 123 — exclusive sibling enforcement
// Source: SPEC.md §3.6
//
// For each exclusive parent, if the item has >1 child assigned, keep only
// the winner. Rule: explicit beats conditional; among equals, latest (highest
// assignments.rowid) wins.

import type { DB } from './db.js';

interface Row {
  category_id: number;
  explicit: number;
  _rowid: number;
  parent_id: number | null;
  exclusive: number;
}

export function enforceExclusiveSiblings(db: DB, itemId: number): void {
  const rows = db
    .prepare(
      `SELECT a.category_id, a.explicit, a.rowid as _rowid,
              c.parent_id, COALESCE(p.exclusive, 0) as exclusive
         FROM assignments a
         JOIN categories c ON c.id = a.category_id
         LEFT JOIN categories p ON p.id = c.parent_id
        WHERE a.item_id = ?`
    )
    .all(itemId) as Row[];

  const byParent = new Map<number, Row[]>();
  for (const r of rows) {
    if (r.parent_id === null || r.exclusive !== 1) continue;
    let arr = byParent.get(r.parent_id);
    if (!arr) {
      arr = [];
      byParent.set(r.parent_id, arr);
    }
    arr.push(r);
  }

  const del = db.prepare(
    'DELETE FROM assignments WHERE item_id = ? AND category_id = ?'
  );

  for (const [, siblings] of byParent) {
    if (siblings.length <= 1) continue;
    siblings.sort((a, b) => {
      if (a.explicit !== b.explicit) return a.explicit ? -1 : 1;
      return b._rowid - a._rowid;
    });
    for (let i = 1; i < siblings.length; i++) {
      del.run(itemId, siblings[i]!.category_id);
    }
  }
}
