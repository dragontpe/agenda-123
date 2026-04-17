// Agenda 123 — test harness CRUD helpers
//
// Thin wrappers over DBAdapter for the test suite. Production code in the
// React/Tauri app won't use these — it will call the adapter directly or go
// through feature-specific query modules.

import type { DBAdapter } from './db-adapter.js';
import type {
  Assignment,
  Category,
  Condition,
  Action,
  Item,
} from './types.js';

// ── Item access ────────────────────────────────────────────────────────────

export async function createItem(
  adapter: DBAdapter,
  text: string,
  note: string | null = null
): Promise<number> {
  const r = await adapter.execute(
    'INSERT INTO items (text, note, entry_date) VALUES (?, ?, unixepoch())',
    [text, note]
  );
  return r.lastInsertId;
}

export async function getItem(
  adapter: DBAdapter,
  id: number
): Promise<Item | null> {
  const rows = await adapter.select<Item>('SELECT * FROM items WHERE id = ?', [
    id,
  ]);
  return rows[0] ?? null;
}

export async function updateItemText(
  adapter: DBAdapter,
  id: number,
  text: string
): Promise<void> {
  await adapter.execute(
    'UPDATE items SET text = ?, updated_at = unixepoch() WHERE id = ?',
    [text, id]
  );
}

// ── Category access ────────────────────────────────────────────────────────

export interface CreateCategoryOpts {
  name: string;
  parent_id?: number;
  short_name?: string;
  also_match?: string;
  type?: 'standard' | 'unindexed' | 'numeric' | 'date';
  match_name?: boolean;
  match_short?: boolean;
  exclusive?: boolean;
  initiative_override?: 'exact' | 'partial' | 'minimal';
}

export async function createCategory(
  adapter: DBAdapter,
  opts: CreateCategoryOpts
): Promise<number> {
  const r = await adapter.execute(
    `INSERT INTO categories (name, short_name, also_match, parent_id, type,
                             match_name, match_short, exclusive, initiative_override)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.name,
      opts.short_name ?? null,
      opts.also_match ?? null,
      opts.parent_id ?? 1, // default under MAIN
      opts.type ?? 'standard',
      opts.match_name === false ? 0 : 1,
      opts.match_short === false ? 0 : 1,
      opts.exclusive ? 1 : 0,
      opts.initiative_override ?? null,
    ]
  );
  return r.lastInsertId;
}

export async function getCategory(
  adapter: DBAdapter,
  id: number
): Promise<Category | null> {
  const rows = await adapter.select<Record<string, unknown>>(
    'SELECT * FROM categories WHERE id = ?',
    [id]
  );
  const row = rows[0];
  if (!row) return null;
  return rowToCategory(row);
}

export async function listCategories(
  adapter: DBAdapter
): Promise<Category[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    'SELECT * FROM categories ORDER BY sort_order, id'
  );
  return rows.map(rowToCategory);
}

function rowToCategory(row: Record<string, unknown>): Category {
  return {
    id: row.id as number,
    name: row.name as string,
    short_name: (row.short_name as string | null) ?? null,
    also_match: (row.also_match as string | null) ?? null,
    parent_id: (row.parent_id as number | null) ?? null,
    type: row.type as Category['type'],
    match_name: Boolean(row.match_name),
    match_short: Boolean(row.match_short),
    exclusive: Boolean(row.exclusive),
    is_system: Boolean(row.is_system),
    apply_conditions: row.apply_conditions as Category['apply_conditions'],
    initiative_override:
      (row.initiative_override as Category['initiative_override']) ?? null,
  };
}

// ── Assignment access ──────────────────────────────────────────────────────

export async function getAssignments(
  adapter: DBAdapter,
  itemId: number
): Promise<Assignment[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    'SELECT * FROM assignments WHERE item_id = ?',
    [itemId]
  );
  return rows.map((r) => ({
    item_id: r.item_id as number,
    category_id: r.category_id as number,
    explicit: Boolean(r.explicit),
    value_text: (r.value_text as string | null) ?? null,
    value_number: (r.value_number as number | null) ?? null,
    value_date: (r.value_date as number | null) ?? null,
  }));
}

export async function getAssignmentsWithNames(
  adapter: DBAdapter,
  itemId: number
): Promise<(Assignment & { categoryName: string })[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    `SELECT a.*, c.name as categoryName
       FROM assignments a JOIN categories c ON c.id = a.category_id
      WHERE a.item_id = ?`,
    [itemId]
  );
  return rows.map((r) => ({
    item_id: r.item_id as number,
    category_id: r.category_id as number,
    explicit: Boolean(r.explicit),
    value_text: (r.value_text as string | null) ?? null,
    value_number: (r.value_number as number | null) ?? null,
    value_date: (r.value_date as number | null) ?? null,
    categoryName: r.categoryName as string,
  }));
}

export async function isAssigned(
  adapter: DBAdapter,
  itemId: number,
  categoryId: number
): Promise<boolean> {
  const rows = await adapter.select(
    'SELECT 1 as ok FROM assignments WHERE item_id = ? AND category_id = ?',
    [itemId, categoryId]
  );
  return rows.length > 0;
}

export async function addAssignment(
  adapter: DBAdapter,
  itemId: number,
  categoryId: number,
  explicit: boolean
): Promise<void> {
  await adapter.execute(
    `INSERT INTO assignments (item_id, category_id, explicit)
     VALUES (?, ?, ?)
     ON CONFLICT(item_id, category_id) DO UPDATE SET
       explicit = CASE WHEN excluded.explicit = 1 THEN 1 ELSE assignments.explicit END`,
    [itemId, categoryId, explicit ? 1 : 0]
  );
}

export async function removeAssignment(
  adapter: DBAdapter,
  itemId: number,
  categoryId: number
): Promise<void> {
  await adapter.execute(
    'DELETE FROM assignments WHERE item_id = ? AND category_id = ?',
    [itemId, categoryId]
  );
}

/** Returns ancestor IDs of a category (not including itself), rootward. */
export async function getAncestors(
  adapter: DBAdapter,
  categoryId: number
): Promise<number[]> {
  const rows = await adapter.select<{ id: number }>(
    `WITH RECURSIVE ancestors(id, parent_id) AS (
       SELECT id, parent_id FROM categories WHERE id = ?
       UNION ALL
       SELECT c.id, c.parent_id FROM categories c
         JOIN ancestors a ON c.id = a.parent_id
     )
     SELECT id FROM ancestors WHERE id != ?`,
    [categoryId, categoryId]
  );
  return rows.map((r) => r.id);
}

// ── Condition / Action access ──────────────────────────────────────────────

export async function listConditionsForCategory(
  adapter: DBAdapter,
  categoryId: number
): Promise<Condition[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    'SELECT * FROM conditions WHERE target_category_id = ? ORDER BY sort_order, id',
    [categoryId]
  );
  return rows.map(rowToCondition);
}

function rowToCondition(row: Record<string, unknown>): Condition {
  return {
    id: row.id as number,
    target_category_id: row.target_category_id as number,
    condition_type: row.condition_type as Condition['condition_type'],
    pattern: (row.pattern as string | null) ?? null,
    scope: (row.scope as Condition['scope']) ?? 'item',
    initiative_override:
      (row.initiative_override as Condition['initiative_override']) ?? null,
    test_category_id: (row.test_category_id as number | null) ?? null,
    test_operator: (row.test_operator as Condition['test_operator']) ?? null,
    date_field: (row.date_field as Condition['date_field']) ?? null,
    date_category_id: (row.date_category_id as number | null) ?? null,
    range_start: (row.range_start as string | null) ?? null,
    range_end: (row.range_end as string | null) ?? null,
    range_inside: Boolean(row.range_inside),
    numeric_category_id: (row.numeric_category_id as number | null) ?? null,
    num_min: (row.num_min as number | null) ?? null,
    num_max: (row.num_max as number | null) ?? null,
    num_inside: Boolean(row.num_inside),
  };
}

export async function addProfileCondition(
  adapter: DBAdapter,
  opts: {
    target_category_id: number;
    test_category_id: number;
    test_operator: 'assigned' | 'not_assigned';
  }
): Promise<number> {
  const r = await adapter.execute(
    `INSERT INTO conditions (target_category_id, condition_type,
                             test_category_id, test_operator)
     VALUES (?, 'assignment', ?, ?)`,
    [opts.target_category_id, opts.test_category_id, opts.test_operator]
  );
  return r.lastInsertId;
}

export async function listActionsForCategory(
  adapter: DBAdapter,
  sourceCategoryId: number
): Promise<Action[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    'SELECT * FROM actions WHERE source_category_id = ? ORDER BY sort_order, id',
    [sourceCategoryId]
  );
  return rows.map((r) => ({
    id: r.id as number,
    source_category_id: r.source_category_id as number,
    action_type: r.action_type as Action['action_type'],
    target_category_id: (r.target_category_id as number | null) ?? null,
    value_date: (r.value_date as string | null) ?? null,
    value_number: (r.value_number as number | null) ?? null,
  }));
}

export async function addAssignAction(
  adapter: DBAdapter,
  sourceCategoryId: number,
  targetCategoryId: number
): Promise<number> {
  const r = await adapter.execute(
    `INSERT INTO actions (source_category_id, action_type, target_category_id)
     VALUES (?, 'assign', ?)`,
    [sourceCategoryId, targetCategoryId]
  );
  return r.lastInsertId;
}

// ── View access (minimal, for Phase 0 reverse-query test) ──────────────────

export async function createView(
  adapter: DBAdapter,
  opts: {
    name: string;
    filters?: { category_id: number; include?: boolean }[];
    sections?: { category_id: number }[];
  }
): Promise<number> {
  const r = await adapter.execute(
    `INSERT INTO views (name, type) VALUES (?, 'standard')`,
    [opts.name]
  );
  const viewId = r.lastInsertId;

  for (const f of opts.filters ?? []) {
    await adapter.execute(
      `INSERT INTO view_filters (view_id, category_id, include, filter_type)
       VALUES (?, ?, ?, 'assignment')`,
      [viewId, f.category_id, f.include === false ? 0 : 1]
    );
  }

  for (const s of opts.sections ?? []) {
    await adapter.execute(
      `INSERT INTO view_sections (view_id, category_id) VALUES (?, ?)`,
      [viewId, s.category_id]
    );
  }

  return viewId;
}

export async function getViewFilters(
  adapter: DBAdapter,
  viewId: number
): Promise<{ category_id: number; include: boolean }[]> {
  const rows = await adapter.select<Record<string, unknown>>(
    `SELECT category_id, include FROM view_filters
      WHERE view_id = ? AND filter_type = 'assignment'`,
    [viewId]
  );
  return rows.map((r) => ({
    category_id: r.category_id as number,
    include: Boolean(r.include),
  }));
}
