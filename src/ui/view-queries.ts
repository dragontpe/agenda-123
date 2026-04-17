// Agenda 123 — read-path queries for views
//
// Phase 2: view-aware queries. Filter + sections applied.

import type { DBAdapter } from '../engine/db-adapter.js';
import { SYSTEM_CATEGORIES } from '../engine/types.js';
import { synthesizeReverseQueryAssignments } from '../engine/reverse-query.js';

export interface ItemAssignment {
  category_id: number;
  category_name: string;
  explicit: boolean;
}

export interface ItemWithAssignments {
  id: number;
  text: string;
  note: string | null;
  entry_date: number | null;
  when_date: number | null;
  done_date: number | null;
  assignments: ItemAssignment[];
}

export interface ViewMeta {
  id: number;
  name: string;
  type: 'standard' | 'datebook';
}

export interface SectionData {
  /** null for the implicit "Other" catch-all section and for the fallback
   *  single-section view when no sections are defined. */
  category_id: number | null;
  label: string;
  items: ItemWithAssignments[];
}

export interface SectionedView {
  view: ViewMeta;
  sections: SectionData[];
}

// ─── View listing ──────────────────────────────────────────────────────────

export async function listViews(db: DBAdapter): Promise<ViewMeta[]> {
  const rows = await db.select<{
    id: number;
    name: string;
    type: 'standard' | 'datebook';
  }>('SELECT id, name, type FROM views ORDER BY sort_order, id');
  return rows;
}

// ─── Assignments fetch (shared helper) ─────────────────────────────────────

async function fetchAssignmentsForItems(
  db: DBAdapter,
  itemIds: number[]
): Promise<Map<number, ItemAssignment[]>> {
  const result = new Map<number, ItemAssignment[]>();
  if (itemIds.length === 0) return result;

  const placeholders = itemIds.map(() => '?').join(',');
  const rows = await db.select<{
    item_id: number;
    category_id: number;
    category_name: string;
    explicit: number;
  }>(
    `SELECT a.item_id, a.category_id, c.name as category_name, a.explicit
       FROM assignments a
       JOIN categories c ON c.id = a.category_id
      WHERE a.item_id IN (${placeholders})
        AND c.is_system = 0
      ORDER BY a.rowid`,
    itemIds
  );

  for (const r of rows) {
    let arr = result.get(r.item_id);
    if (!arr) {
      arr = [];
      result.set(r.item_id, arr);
    }
    arr.push({
      category_id: r.category_id,
      category_name: r.category_name,
      explicit: r.explicit === 1,
    });
  }
  return result;
}

// ─── Sectioned view query ──────────────────────────────────────────────────

export async function getSectionedView(
  db: DBAdapter,
  viewId: number
): Promise<SectionedView | null> {
  const views = await db.select<{
    id: number;
    name: string;
    type: 'standard' | 'datebook';
  }>('SELECT id, name, type FROM views WHERE id = ?', [viewId]);
  const view = views[0];
  if (!view) return null;

  // Filters
  const filters = await db.select<{
    category_id: number;
    include: number;
    filter_type: string;
  }>(
    `SELECT category_id, include, filter_type FROM view_filters
      WHERE view_id = ? AND filter_type = 'assignment'`,
    [viewId]
  );
  const positiveCats = filters.filter((f) => f.include === 1).map((f) => f.category_id);
  const negativeCats = filters.filter((f) => f.include === 0).map((f) => f.category_id);

  // Sections (in defined order)
  const sectionRows = await db.select<{
    id: number;
    category_id: number | null;
    label: string | null;
    sort_order: number;
  }>(
    `SELECT id, category_id, label, sort_order FROM view_sections
      WHERE view_id = ? ORDER BY sort_order, id`,
    [viewId]
  );

  // Build SQL to fetch matching items
  const conditions: string[] = [
    // Never show trashed
    `NOT EXISTS (SELECT 1 FROM assignments WHERE item_id = i.id AND category_id = ?)`,
  ];
  const params: unknown[] = [SYSTEM_CATEGORIES.TRASH];

  for (const cat of positiveCats) {
    conditions.push(
      `EXISTS (SELECT 1 FROM assignments WHERE item_id = i.id AND category_id = ?)`
    );
    params.push(cat);
  }
  for (const cat of negativeCats) {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM assignments WHERE item_id = i.id AND category_id = ?)`
    );
    params.push(cat);
  }

  const sql = `
    SELECT i.id, i.text, i.note, i.entry_date, i.when_date, i.done_date
      FROM items i
     WHERE ${conditions.join(' AND ')}
     ORDER BY i.entry_date DESC, i.id DESC
  `;
  const items = await db.select<{
    id: number;
    text: string;
    note: string | null;
    entry_date: number | null;
    when_date: number | null;
    done_date: number | null;
  }>(sql, params);

  const assignmentsByItem = await fetchAssignmentsForItems(
    db,
    items.map((i) => i.id)
  );

  const enriched: ItemWithAssignments[] = items.map((i) => ({
    ...i,
    assignments: assignmentsByItem.get(i.id) ?? [],
  }));

  // Group into sections
  const sections: SectionData[] = [];

  if (sectionRows.length === 0) {
    // No sections defined → single catch-all
    sections.push({
      category_id: null,
      label: 'All items',
      items: enriched,
    });
  } else {
    // Resolve labels via category names
    const catIds = sectionRows
      .map((s) => s.category_id)
      .filter((id): id is number => id !== null);
    const catNames = new Map<number, string>();
    if (catIds.length > 0) {
      const ph = catIds.map(() => '?').join(',');
      const rows = await db.select<{ id: number; name: string }>(
        `SELECT id, name FROM categories WHERE id IN (${ph})`,
        catIds
      );
      for (const r of rows) catNames.set(r.id, r.name);
    }

    const sectionCategoryIds = new Set<number>(catIds);

    for (const s of sectionRows) {
      const label =
        s.label ??
        (s.category_id !== null ? catNames.get(s.category_id) ?? '?' : 'Section');
      const members = enriched.filter(
        (it) =>
          s.category_id !== null &&
          it.assignments.some((a) => a.category_id === s.category_id)
      );
      sections.push({ category_id: s.category_id, label, items: members });
    }

    // "Other" — items that pass the filter but match NO defined section
    const other = enriched.filter(
      (it) => !it.assignments.some((a) => sectionCategoryIds.has(a.category_id))
    );
    if (other.length > 0) {
      sections.push({ category_id: null, label: 'Other', items: other });
    }
  }

  return {
    view: { id: view.id, name: view.name, type: view.type },
    sections,
  };
}

// ─── Item mutations ────────────────────────────────────────────────────────

export async function createItemInView(
  db: DBAdapter,
  processItem: (
    id: number,
    changes: { kind: 'text' | 'assigned'; categoryId?: number }[]
  ) => Promise<void>,
  text: string,
  viewId: number,
  sectionCategoryId: number | null
): Promise<number> {
  // 1. Insert item
  const r = await db.execute(
    'INSERT INTO items (text, entry_date) VALUES (?, unixepoch())',
    [text]
  );
  const id = r.lastInsertId;

  // 2. Reverse query — synthesize explicit assignments from view context
  const synthesized = await synthesizeReverseQueryAssignments(
    db,
    viewId,
    sectionCategoryId
  );

  const changeEvents: { kind: 'text' | 'assigned'; categoryId?: number }[] = [];
  for (const catId of synthesized) {
    await db.execute(
      `INSERT INTO assignments (item_id, category_id, explicit)
       VALUES (?, ?, 1)
       ON CONFLICT(item_id, category_id) DO UPDATE SET explicit = 1`,
      [id, catId]
    );
    changeEvents.push({ kind: 'assigned', categoryId: catId });
  }
  changeEvents.push({ kind: 'text' });

  // 3. Fire the engine with all the seeded changes
  await processItem(id, changeEvents);
  return id;
}

export async function trashItem(db: DBAdapter, itemId: number): Promise<void> {
  await db.execute(
    `INSERT INTO assignments (item_id, category_id, explicit)
     VALUES (?, ?, 1)
     ON CONFLICT(item_id, category_id) DO UPDATE SET explicit = 1`,
    [itemId, SYSTEM_CATEGORIES.TRASH]
  );
}

/** Toggle an item's done state. Sets done_date to now, or clears it. */
export async function toggleDone(
  db: DBAdapter,
  itemId: number,
  done: boolean
): Promise<void> {
  if (done) {
    await db.execute(
      'UPDATE items SET done_date = unixepoch(), updated_at = unixepoch() WHERE id = ?',
      [itemId]
    );
  } else {
    await db.execute(
      'UPDATE items SET done_date = NULL, updated_at = unixepoch() WHERE id = ?',
      [itemId]
    );
  }
}

// ─── Category picker support ───────────────────────────────────────────────

export interface PickerCategory {
  id: number;
  name: string;
  depth: number; // 0 = directly under MAIN
  parent_id: number | null;
}

/** List all non-system categories in depth-first tree order, skipping MAIN. */
export async function listCategoriesFlat(
  db: DBAdapter
): Promise<PickerCategory[]> {
  const rows = await db.select<{
    id: number;
    name: string;
    parent_id: number | null;
    sort_order: number;
  }>(
    `SELECT id, name, parent_id, sort_order
       FROM categories
      WHERE is_system = 0
      ORDER BY sort_order, id`
  );

  const byParent = new Map<number | null, typeof rows>();
  for (const r of rows) {
    let arr = byParent.get(r.parent_id);
    if (!arr) {
      arr = [];
      byParent.set(r.parent_id, arr);
    }
    arr.push(r);
  }

  const out: PickerCategory[] = [];
  const walk = (parent: number | null, depth: number): void => {
    const kids = byParent.get(parent) ?? [];
    for (const k of kids) {
      out.push({
        id: k.id,
        name: k.name,
        depth,
        parent_id: k.parent_id,
      });
      walk(k.id, depth + 1);
    }
  };
  // Start from children of MAIN (id = 1)
  walk(1, 0);
  return out;
}

// ─── Full category record (for the manager) ──────────────────────────────

export interface CategoryRecord {
  id: number;
  name: string;
  short_name: string | null;
  also_match: string | null;
  parent_id: number | null;
  type: 'standard' | 'unindexed' | 'numeric' | 'date';
  match_name: boolean;
  match_short: boolean;
  exclusive: boolean;
  is_system: boolean;
  initiative_override: 'exact' | 'partial' | 'minimal' | null;
  item_count: number;
  child_count: number;
}

export async function listCategoryRecords(
  db: DBAdapter
): Promise<CategoryRecord[]> {
  const rows = await db.select<{
    id: number;
    name: string;
    short_name: string | null;
    also_match: string | null;
    parent_id: number | null;
    type: string;
    match_name: number;
    match_short: number;
    exclusive: number;
    is_system: number;
    initiative_override: string | null;
    item_count: number;
    child_count: number;
  }>(
    `SELECT c.id, c.name, c.short_name, c.also_match, c.parent_id, c.type,
            c.match_name, c.match_short, c.exclusive, c.is_system,
            c.initiative_override,
            (SELECT COUNT(*) FROM assignments WHERE category_id = c.id) as item_count,
            (SELECT COUNT(*) FROM categories WHERE parent_id = c.id) as child_count
       FROM categories c
       ORDER BY c.sort_order, c.id`
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    short_name: r.short_name,
    also_match: r.also_match,
    parent_id: r.parent_id,
    type: r.type as CategoryRecord['type'],
    match_name: r.match_name === 1,
    match_short: r.match_short === 1,
    exclusive: r.exclusive === 1,
    is_system: r.is_system === 1,
    initiative_override:
      (r.initiative_override as CategoryRecord['initiative_override']) ?? null,
    item_count: r.item_count,
    child_count: r.child_count,
  }));
}

export interface CategoryCreate {
  name: string;
  parent_id: number;
  also_match?: string | null;
  match_name?: boolean;
  match_short?: boolean;
  exclusive?: boolean;
  initiative_override?: 'exact' | 'partial' | 'minimal' | null;
}

export async function createCategoryRecord(
  db: DBAdapter,
  opts: CategoryCreate
): Promise<number> {
  const r = await db.execute(
    `INSERT INTO categories (name, parent_id, type, match_name, match_short,
                             also_match, exclusive, initiative_override)
     VALUES (?, ?, 'standard', ?, 1, ?, ?, ?)`,
    [
      opts.name,
      opts.parent_id,
      opts.match_name === false ? 0 : 1,
      opts.also_match ?? null,
      opts.exclusive ? 1 : 0,
      opts.initiative_override ?? null,
    ]
  );
  return r.lastInsertId;
}

export interface CategoryUpdate {
  name?: string;
  short_name?: string | null;
  also_match?: string | null;
  match_name?: boolean;
  match_short?: boolean;
  exclusive?: boolean;
  initiative_override?: 'exact' | 'partial' | 'minimal' | null;
}

export async function updateCategoryRecord(
  db: DBAdapter,
  id: number,
  patch: CategoryUpdate
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    params.push(patch.name);
  }
  if (patch.short_name !== undefined) {
    sets.push('short_name = ?');
    params.push(patch.short_name);
  }
  if (patch.also_match !== undefined) {
    sets.push('also_match = ?');
    params.push(patch.also_match);
  }
  if (patch.match_name !== undefined) {
    sets.push('match_name = ?');
    params.push(patch.match_name ? 1 : 0);
  }
  if (patch.match_short !== undefined) {
    sets.push('match_short = ?');
    params.push(patch.match_short ? 1 : 0);
  }
  if (patch.exclusive !== undefined) {
    sets.push('exclusive = ?');
    params.push(patch.exclusive ? 1 : 0);
  }
  if (patch.initiative_override !== undefined) {
    sets.push('initiative_override = ?');
    params.push(patch.initiative_override);
  }
  if (sets.length === 0) return;
  params.push(id);
  await db.execute(
    `UPDATE categories SET ${sets.join(', ')} WHERE id = ? AND is_system = 0`,
    params
  );
}

export async function deleteCategoryRecord(
  db: DBAdapter,
  id: number
): Promise<void> {
  // Guard: refuse to delete system categories
  const rows = await db.select<{ is_system: number }>(
    'SELECT is_system FROM categories WHERE id = ?',
    [id]
  );
  if (!rows[0] || rows[0].is_system === 1) return;
  await db.execute('DELETE FROM categories WHERE id = ?', [id]);
}

/** Return every non-trashed item ID, for batch re-evaluation after category edits. */
export async function listActiveItemIds(db: DBAdapter): Promise<number[]> {
  const rows = await db.select<{ id: number }>(
    `SELECT id FROM items i
      WHERE NOT EXISTS (
        SELECT 1 FROM assignments WHERE item_id = i.id AND category_id = ?)`,
    [SYSTEM_CATEGORIES.TRASH]
  );
  return rows.map((r) => r.id);
}

// ─── Conditions & Actions CRUD (Category Manager) ─────────────────────────

export interface ConditionRecord {
  id: number;
  target_category_id: number;
  condition_type: 'text' | 'assignment' | 'date' | 'numeric';
  pattern: string | null;
  scope: 'item' | 'note' | 'both';
  test_category_id: number | null;
  test_category_name: string | null;
  test_operator: 'assigned' | 'not_assigned' | null;
}

export async function listConditionsFor(
  db: DBAdapter,
  categoryId: number
): Promise<ConditionRecord[]> {
  const rows = await db.select<{
    id: number;
    target_category_id: number;
    condition_type: 'text' | 'assignment' | 'date' | 'numeric';
    pattern: string | null;
    scope: 'item' | 'note' | 'both' | null;
    test_category_id: number | null;
    test_category_name: string | null;
    test_operator: 'assigned' | 'not_assigned' | null;
  }>(
    `SELECT c.id, c.target_category_id, c.condition_type, c.pattern, c.scope,
            c.test_category_id, tc.name as test_category_name, c.test_operator
       FROM conditions c
       LEFT JOIN categories tc ON tc.id = c.test_category_id
      WHERE c.target_category_id = ?
      ORDER BY c.sort_order, c.id`,
    [categoryId]
  );
  return rows.map((r) => ({
    id: r.id,
    target_category_id: r.target_category_id,
    condition_type: r.condition_type,
    pattern: r.pattern,
    scope: r.scope ?? 'item',
    test_category_id: r.test_category_id,
    test_category_name: r.test_category_name,
    test_operator: r.test_operator,
  }));
}

export async function addTextCondition(
  db: DBAdapter,
  target_category_id: number,
  pattern: string,
  scope: 'item' | 'note' | 'both' = 'item'
): Promise<void> {
  await db.execute(
    `INSERT INTO conditions (target_category_id, condition_type, pattern, scope)
     VALUES (?, 'text', ?, ?)`,
    [target_category_id, pattern, scope]
  );
}

export async function addAssignmentConditionRecord(
  db: DBAdapter,
  target_category_id: number,
  test_category_id: number,
  test_operator: 'assigned' | 'not_assigned'
): Promise<void> {
  await db.execute(
    `INSERT INTO conditions (target_category_id, condition_type,
                             test_category_id, test_operator)
     VALUES (?, 'assignment', ?, ?)`,
    [target_category_id, test_category_id, test_operator]
  );
}

export async function deleteCondition(db: DBAdapter, id: number): Promise<void> {
  await db.execute('DELETE FROM conditions WHERE id = ?', [id]);
}

export interface ActionRecord {
  id: number;
  source_category_id: number;
  action_type: 'assign' | 'unassign' | 'discard';
  target_category_id: number | null;
  target_category_name: string | null;
}

export async function listActionsFor(
  db: DBAdapter,
  sourceCategoryId: number
): Promise<ActionRecord[]> {
  const rows = await db.select<{
    id: number;
    source_category_id: number;
    action_type: 'assign' | 'unassign' | 'discard';
    target_category_id: number | null;
    target_category_name: string | null;
  }>(
    `SELECT a.id, a.source_category_id, a.action_type, a.target_category_id,
            tc.name as target_category_name
       FROM actions a
       LEFT JOIN categories tc ON tc.id = a.target_category_id
      WHERE a.source_category_id = ?
        AND a.action_type IN ('assign','unassign','discard')
      ORDER BY a.sort_order, a.id`,
    [sourceCategoryId]
  );
  return rows;
}

export async function addActionRecord(
  db: DBAdapter,
  source_category_id: number,
  action_type: 'assign' | 'unassign' | 'discard',
  target_category_id: number | null
): Promise<void> {
  await db.execute(
    `INSERT INTO actions (source_category_id, action_type, target_category_id)
     VALUES (?, ?, ?)`,
    [source_category_id, action_type, target_category_id]
  );
}

export async function deleteActionRecord(
  db: DBAdapter,
  id: number
): Promise<void> {
  await db.execute('DELETE FROM actions WHERE id = ?', [id]);
}

// ─── Dev: wipe user data ───────────────────────────────────────────────────

/**
 * Nuke everything the user created: items, assignments, user categories,
 * conditions, actions, views. Leaves system categories intact. Caller is
 * responsible for re-seeding (or not) and rebuilding the engine's dep index.
 *
 * The category hierarchy uses ON DELETE RESTRICT for parent_id to prevent
 * accidental tree wipes. That means a blanket `DELETE FROM categories WHERE
 * is_system=0` fails whenever a user category has children (e.g. Priority →
 * High/Medium/Low). And `PRAGMA foreign_keys = OFF` is per-connection, so it
 * can't be relied on under tauri-plugin-sql's connection pool.
 *
 * Solution: delete leaves repeatedly until the non-system subtree is gone.
 * Each pass removes rows that have no remaining children — every pass
 * promotes new leaves, so the loop terminates in O(tree depth) iterations.
 */
export async function wipeUserData(db: DBAdapter): Promise<void> {
  // Child tables first — all these cascade-delete rows, but be explicit.
  await db.execute('DELETE FROM assignments');
  await db.execute('DELETE FROM items');
  await db.execute('DELETE FROM view_filters');
  await db.execute('DELETE FROM view_sections');
  await db.execute('DELETE FROM view_columns');
  await db.execute('DELETE FROM views');
  await db.execute('DELETE FROM conditions');
  await db.execute('DELETE FROM actions');

  // Categories: leaf-first passes. Bounded loop for safety (>>> max tree depth).
  for (let i = 0; i < 20; i++) {
    const result = await db.execute(
      `DELETE FROM categories
        WHERE is_system = 0
          AND id NOT IN (
            SELECT DISTINCT parent_id FROM categories
             WHERE parent_id IS NOT NULL
          )`
    );
    if (result.rowsAffected === 0) break;
  }
}

/**
 * Toggle or set an explicit assignment on an item. Fires the engine afterward
 * so exclusive rules, text-matching, and conditional assignments react.
 */
export async function setItemAssignment(
  db: DBAdapter,
  processItem: (
    id: number,
    changes: { kind: 'assigned' | 'unassigned'; categoryId: number }[]
  ) => Promise<void>,
  itemId: number,
  categoryId: number,
  assign: boolean
): Promise<void> {
  if (assign) {
    await db.execute(
      `INSERT INTO assignments (item_id, category_id, explicit)
       VALUES (?, ?, 1)
       ON CONFLICT(item_id, category_id) DO UPDATE SET explicit = 1`,
      [itemId, categoryId]
    );
    await processItem(itemId, [{ kind: 'assigned', categoryId }]);
  } else {
    await db.execute(
      'DELETE FROM assignments WHERE item_id = ? AND category_id = ?',
      [itemId, categoryId]
    );
    await processItem(itemId, [{ kind: 'unassigned', categoryId }]);
  }
}
