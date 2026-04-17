// Agenda 123 — reverse query synthesis
// Source: SPEC.md §3.7

import type { DB } from './db.js';

const NOT_IMPLEMENTED = 'reverse-query: not yet implemented';

/**
 * v1 algorithm: synthesize explicit assignments that satisfy the view's
 * filter + section context. No ambiguity resolution.
 *
 * Returns the ordered list of category IDs to apply as EXPLICIT assignments
 * to a new item being entered into this view/section.
 */
export function synthesizeReverseQueryAssignments(
  _db: DB,
  _viewId: number,
  _sectionCategoryId: number | null
): number[] {
  throw new Error(NOT_IMPLEMENTED);
}
