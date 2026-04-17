// Agenda 123 — text matching
// Source: SPEC.md §3.1
//
// Phase 0: implements ; , ! ~ ? * ( ) and Initiative levels.
// Phase 0 DEFERS: "skip text" operator, ^ (no-op without suffix stripping),
//                 suffix stripping itself.

import type { Initiative } from './types.js';

const NOT_IMPLEMENTED = 'text-matcher: not yet implemented';

/**
 * Evaluate whether item text matches a pattern string.
 *
 * Pattern syntax (see SPEC.md §3.1):
 *   ;  — OR between synonym expressions
 *   ,  — AND between sub-expressions (must co-occur)
 *   !  — NOT (before a word or phrase)
 *   ~  — case-sensitive match (before word or phrase)
 *   ?  — wildcard: any single character
 *   *  — wildcard: zero or more characters
 *   ( )— phrase match (word order matters)
 *
 * Initiative levels control required match density:
 *   exact   — 100% of pattern words must match
 *   partial — 50% of pattern words must match
 *   minimal — at least one pattern word matches
 */
export function evaluateTextMatch(
  _text: string,
  _pattern: string,
  _initiative: Initiative
): boolean {
  throw new Error(NOT_IMPLEMENTED);
}
