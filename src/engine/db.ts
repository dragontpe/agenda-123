// Agenda 123 — DB access helpers
// Wraps better-sqlite3 for the test harness. In Tauri we'll swap this for tauri-plugin-sql.

import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type {
  Assignment,
  Category,
  Condition,
  Action,
  Item,
} from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export type DB = Database.Database;

export function createTestDB(): DB {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  return db;
}

// ── Item access ────────────────────────────────────────────────────────────

export function createItem(
  db: DB,
  text: string,
  note: string | null = null
): number {
  const stmt = db.prepare(
    'INSERT INTO items (text, note, entry_date) VALUES (?, ?, unixepoch())'
  );
  const result = stmt.run(text, note);
  return Number(result.lastInsertRowid);
}

export function getItem(db: DB, id: number): Item | null {
  const row = db.prepare('SELECT * FROM items WHERE id = ?').get(id) as
    | (Item & Record<string, unknown>)
    | undefined;
  return row ?? null;
}

export function updateItemText(db: DB, id: number, text: string): void {
  db.prepare(
    'UPDATE items SET text = ?, updated_at = unixepoch() WHERE id = ?'
  ).run(text, id);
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

export function createCategory(db: DB, opts: CreateCategoryOpts): number {
  const stmt = db.prepare(`
    INSERT INTO categories (name, short_name, also_match, parent_id, type,
                            match_name, match_short, exclusive, initiative_override)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    opts.name,
    opts.short_name ?? null,
    opts.also_match ?? null,
    opts.parent_id ?? 1, // default under MAIN
    opts.type ?? 'standard',
    opts.match_name === false ? 0 : 1,
    opts.match_short === false ? 0 : 1,
    opts.exclusive ? 1 : 0,
    opts.initiative_override ?? null
  );
  return Number(result.lastInsertRowid);
}

export function getCategory(db: DB, id: number): Category | null {
  const row = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return rowToCategory(row);
}

export function listCategories(db: DB): Category[] {
  const rows = db
    .prepare('SELECT * FROM categories ORDER BY sort_order, id')
    .all() as Record<string, unknown>[];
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

export function getAssignments(db: DB, itemId: number): Assignment[] {
  const rows = db
    .prepare('SELECT * FROM assignments WHERE item_id = ?')
    .all(itemId) as Record<string, unknown>[];
  return rows.map((r) => ({
    item_id: r.item_id as number,
    category_id: r.category_id as number,
    explicit: Boolean(r.explicit),
    value_text: (r.value_text as string | null) ?? null,
    value_number: (r.value_number as number | null) ?? null,
    value_date: (r.value_date as number | null) ?? null,
  }));
}

export function getAssignmentsWithNames(
  db: DB,
  itemId: number
): (Assignment & { categoryName: string })[] {
  const rows = db
    .prepare(
      `SELECT a.*, c.name as categoryName
       FROM assignments a JOIN categories c ON c.id = a.category_id
       WHERE a.item_id = ?`
    )
    .all(itemId) as Record<string, unknown>[];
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

export function isAssigned(
  db: DB,
  itemId: number,
  categoryId: number
): boolean {
  const row = db
    .prepare(
      'SELECT 1 FROM assignments WHERE item_id = ? AND category_id = ?'
    )
    .get(itemId, categoryId);
  return row !== undefined;
}

export function addAssignment(
  db: DB,
  itemId: number,
  categoryId: number,
  explicit: boolean
): void {
  db.prepare(
    `INSERT INTO assignments (item_id, category_id, explicit)
     VALUES (?, ?, ?)
     ON CONFLICT(item_id, category_id) DO UPDATE SET
       explicit = CASE WHEN excluded.explicit = 1 THEN 1 ELSE assignments.explicit END`
  ).run(itemId, categoryId, explicit ? 1 : 0);
}

export function removeAssignment(
  db: DB,
  itemId: number,
  categoryId: number
): void {
  db.prepare(
    'DELETE FROM assignments WHERE item_id = ? AND category_id = ?'
  ).run(itemId, categoryId);
}

// Returns ancestor IDs of a category (not including the category itself), rootward
export function getAncestors(db: DB, categoryId: number): number[] {
  const rows = db
    .prepare(
      `WITH RECURSIVE ancestors(id, parent_id) AS (
         SELECT id, parent_id FROM categories WHERE id = ?
         UNION ALL
         SELECT c.id, c.parent_id FROM categories c
           JOIN ancestors a ON c.id = a.parent_id
       )
       SELECT id FROM ancestors WHERE id != ?`
    )
    .all(categoryId, categoryId) as { id: number }[];
  return rows.map((r) => r.id);
}

// ── Condition / Action access ──────────────────────────────────────────────

export function listConditionsForCategory(
  db: DB,
  categoryId: number
): Condition[] {
  const rows = db
    .prepare(
      'SELECT * FROM conditions WHERE target_category_id = ? ORDER BY sort_order, id'
    )
    .all(categoryId) as Record<string, unknown>[];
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
    test_operator:
      (row.test_operator as Condition['test_operator']) ?? null,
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

export function addProfileCondition(
  db: DB,
  opts: {
    target_category_id: number;
    test_category_id: number;
    test_operator: 'assigned' | 'not_assigned';
  }
): number {
  const result = db
    .prepare(
      `INSERT INTO conditions (target_category_id, condition_type,
                               test_category_id, test_operator)
       VALUES (?, 'assignment', ?, ?)`
    )
    .run(opts.target_category_id, opts.test_category_id, opts.test_operator);
  return Number(result.lastInsertRowid);
}

export function listActionsForCategory(
  db: DB,
  sourceCategoryId: number
): Action[] {
  const rows = db
    .prepare(
      'SELECT * FROM actions WHERE source_category_id = ? ORDER BY sort_order, id'
    )
    .all(sourceCategoryId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as number,
    source_category_id: r.source_category_id as number,
    action_type: r.action_type as Action['action_type'],
    target_category_id: (r.target_category_id as number | null) ?? null,
    value_date: (r.value_date as string | null) ?? null,
    value_number: (r.value_number as number | null) ?? null,
  }));
}

export function addAssignAction(
  db: DB,
  sourceCategoryId: number,
  targetCategoryId: number
): number {
  const result = db
    .prepare(
      `INSERT INTO actions (source_category_id, action_type, target_category_id)
       VALUES (?, 'assign', ?)`
    )
    .run(sourceCategoryId, targetCategoryId);
  return Number(result.lastInsertRowid);
}

// ── View access (minimal, for Phase 0 reverse-query test) ──────────────────

export function createView(
  db: DB,
  opts: {
    name: string;
    filters?: { category_id: number; include?: boolean }[];
    sections?: { category_id: number }[];
  }
): number {
  const result = db
    .prepare(`INSERT INTO views (name, type) VALUES (?, 'standard')`)
    .run(opts.name);
  const viewId = Number(result.lastInsertRowid);

  if (opts.filters) {
    for (const f of opts.filters) {
      db.prepare(
        `INSERT INTO view_filters (view_id, category_id, include, filter_type)
         VALUES (?, ?, ?, 'assignment')`
      ).run(viewId, f.category_id, f.include === false ? 0 : 1);
    }
  }

  if (opts.sections) {
    for (const s of opts.sections) {
      db.prepare(
        `INSERT INTO view_sections (view_id, category_id) VALUES (?, ?)`
      ).run(viewId, s.category_id);
    }
  }

  return viewId;
}

export function getViewFilters(
  db: DB,
  viewId: number
): { category_id: number; include: boolean }[] {
  const rows = db
    .prepare(
      `SELECT category_id, include FROM view_filters
       WHERE view_id = ? AND filter_type = 'assignment'`
    )
    .all(viewId) as Record<string, unknown>[];
  return rows.map((r) => ({
    category_id: r.category_id as number,
    include: Boolean(r.include),
  }));
}
