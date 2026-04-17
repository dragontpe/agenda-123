// Agenda 123 — exclusive sibling enforcement
// Source: SPEC.md §3.6

import type { DB } from './db.js';

const NOT_IMPLEMENTED = 'exclusive: not yet implemented';

/**
 * For each exclusive parent, if the item is assigned to more than one child,
 * keep only the most recently-added explicit assignment. Conditional
 * assignments lose to explicit; among equals, latest wins.
 */
export function enforceExclusiveSiblings(
  _db: DB,
  _itemId: number
): void {
  throw new Error(NOT_IMPLEMENTED);
}
