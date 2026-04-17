// Agenda 123 — reverse query synthesis
// Source: SPEC.md §3.7 (v1 algorithm)

import type { DBAdapter } from './db-adapter.js';

/**
 * v1 algorithm: section category + every positive assignment filter.
 * No ambiguity resolution, no neighbor-context inference.
 */
export async function synthesizeReverseQueryAssignments(
  adapter: DBAdapter,
  viewId: number,
  sectionCategoryId: number | null
): Promise<number[]> {
  const out: number[] = [];
  const seen = new Set<number>();

  const push = (id: number | null): void => {
    if (id === null || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };

  push(sectionCategoryId);

  const filters = await adapter.select<{ category_id: number }>(
    `SELECT category_id FROM view_filters
      WHERE view_id = ? AND filter_type = 'assignment' AND include = 1`,
    [viewId]
  );

  for (const f of filters) push(f.category_id);

  return out;
}
