// Agenda 123 — dependency index
// Source: SPEC.md §3.4 (Building the dependency index)

import type { DB } from './db.js';

export interface DependencyIndex {
  // Categories with text conditions (name/short/also_match/text condition row)
  byTextChange: Set<number>;

  // Categories with text conditions whose scope includes note
  byNoteChange: Set<number>;

  // test_cat → target categories that depend on assignment to test_cat
  byAssignmentChange: Map<number, Set<number>>;

  // source_cat → target categories its actions may affect (for enqueue)
  byActionSource: Map<number, Set<number>>;

  // date_field → target categories with date conditions on that field
  byDateField: Map<string, Set<number>>;

  // numeric_category_id → target categories with numeric conditions on it
  byNumericCategory: Map<number, Set<number>>;
}

const NOT_IMPLEMENTED = 'dependency-index: not yet implemented';

export function buildDependencyIndex(_db: DB): DependencyIndex {
  throw new Error(NOT_IMPLEMENTED);
}
