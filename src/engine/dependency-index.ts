// Agenda 123 — dependency index
// Source: SPEC.md §3.4 "Building the dependency index"
//
// Maps "what changed" → "which target categories need re-evaluation."

import type { DBAdapter } from './db-adapter.js';

export interface DependencyIndex {
  /** Categories whose text patterns examine item.text. */
  byTextChange: Set<number>;
  /** Categories with text conditions scoped to item.note. */
  byNoteChange: Set<number>;
  /** test_category_id → set of target category IDs whose conditions test it. */
  byAssignmentChange: Map<number, Set<number>>;
  /** source_category_id → set of target category IDs its actions can touch. */
  byActionSource: Map<number, Set<number>>;
  /** date field name → target categories with date conditions on it. */
  byDateField: Map<string, Set<number>>;
  /** numeric_category_id → target categories with numeric conditions on it. */
  byNumericCategory: Map<number, Set<number>>;
}

function add<K>(map: Map<K, Set<number>>, key: K, value: number): void {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
}

export async function buildDependencyIndex(
  adapter: DBAdapter
): Promise<DependencyIndex> {
  const index: DependencyIndex = {
    byTextChange: new Set(),
    byNoteChange: new Set(),
    byAssignmentChange: new Map(),
    byActionSource: new Map(),
    byDateField: new Map(),
    byNumericCategory: new Map(),
  };

  const cats = await adapter.select<{
    id: number;
    match_name: number;
    match_short: number;
    name: string;
    short_name: string | null;
    also_match: string | null;
  }>(
    `SELECT id, match_name, match_short, name, short_name, also_match
       FROM categories`
  );

  for (const c of cats) {
    const hasNameMatch = c.match_name === 1 && c.name.length > 0;
    const hasShortMatch = c.match_short === 1 && !!c.short_name;
    const hasAlsoMatch = !!c.also_match;
    if (hasNameMatch || hasShortMatch || hasAlsoMatch) {
      index.byTextChange.add(c.id);
    }
  }

  const conds = await adapter.select<{
    id: number;
    target_category_id: number;
    condition_type: 'text' | 'assignment' | 'date' | 'numeric';
    scope: 'item' | 'note' | 'both' | null;
    test_category_id: number | null;
    date_field: string | null;
    date_category_id: number | null;
    numeric_category_id: number | null;
  }>(
    `SELECT id, target_category_id, condition_type, scope,
            test_category_id, date_field, date_category_id, numeric_category_id
       FROM conditions`
  );

  for (const k of conds) {
    if (k.condition_type === 'text') {
      const scope = k.scope ?? 'item';
      if (scope === 'item' || scope === 'both') index.byTextChange.add(k.target_category_id);
      if (scope === 'note' || scope === 'both') index.byNoteChange.add(k.target_category_id);
    } else if (k.condition_type === 'assignment' && k.test_category_id !== null) {
      add(index.byAssignmentChange, k.test_category_id, k.target_category_id);
    } else if (k.condition_type === 'date') {
      const field = k.date_field ?? 'when';
      add(index.byDateField, field, k.target_category_id);
    } else if (k.condition_type === 'numeric' && k.numeric_category_id !== null) {
      add(index.byNumericCategory, k.numeric_category_id, k.target_category_id);
    }
  }

  const actions = await adapter.select<{
    source_category_id: number;
    target_category_id: number;
  }>(
    `SELECT source_category_id, target_category_id FROM actions
      WHERE target_category_id IS NOT NULL`
  );

  for (const a of actions) {
    add(index.byActionSource, a.source_category_id, a.target_category_id);
  }

  return index;
}
