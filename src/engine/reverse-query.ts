// Agenda 123 — reverse query synthesis
// Source: SPEC.md §3.7 (v1 algorithm)

import type { DB } from './db.js';

/**
 * Synthesize the list of category IDs that should be applied as EXPLICIT
 * assignments to a new item entered into (viewId, sectionCategoryId).
 *
 * v1 algorithm:
 *   1. Include the section category (if any)
 *   2. Include every POSITIVE assignment filter (filter_type='assignment', include=1)
 *   3. No ambiguity resolution, no neighbor-context inference
 */
export function synthesizeReverseQueryAssignments(
  db: DB,
  viewId: number,
  sectionCategoryId: number | null
): number[] {
  const out: number[] = [];
  const seen = new Set<number>();

  const push = (id: number | null): void => {
    if (id === null || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };

  push(sectionCategoryId);

  const filters = db
    .prepare(
      `SELECT category_id FROM view_filters
        WHERE view_id = ? AND filter_type = 'assignment' AND include = 1`
    )
    .all(viewId) as { category_id: number }[];

  for (const f of filters) push(f.category_id);

  return out;
}
