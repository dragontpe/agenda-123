// Agenda 123 — first-run sample data.
// Idempotent: skips if any non-system category or view already exists.

import type { DBAdapter } from '../engine/db-adapter.js';

interface SeedCategory {
  name: string;
  match_name?: boolean;
  also_match?: string;
  exclusive?: boolean;
  children?: SeedCategory[];
}

const SAMPLE_CATEGORIES: SeedCategory[] = [
  { name: 'Call', also_match: 'Phone;Telephone' },
  { name: 'Meet', also_match: 'Meeting;Mtg' },
  { name: 'Email' },
  { name: 'Buy' },
  { name: 'Read' },
  { name: 'Write' },
  { name: 'Fix' },
  { name: 'Dave' },
  { name: 'Sarah' },
  { name: 'Budget' },
  { name: 'Today', match_name: false },
  { name: 'Tomorrow', match_name: false },
  {
    name: 'Priority',
    match_name: false,
    exclusive: true,
    children: [
      { name: 'High', match_name: false },
      { name: 'Medium', match_name: false },
      { name: 'Low', match_name: false },
    ],
  },
];

async function insertCategory(
  db: DBAdapter,
  cat: SeedCategory,
  parentId: number
): Promise<number> {
  const result = await db.execute(
    `INSERT INTO categories (name, parent_id, type, match_name, match_short,
                             also_match, exclusive)
     VALUES (?, ?, 'standard', ?, 1, ?, ?)`,
    [
      cat.name,
      parentId,
      cat.match_name === false ? 0 : 1,
      cat.also_match ?? null,
      cat.exclusive ? 1 : 0,
    ]
  );
  const id = result.lastInsertId;
  for (const child of cat.children ?? []) {
    await insertCategory(db, child, id);
  }
  return id;
}

async function getCategoryIdByName(
  db: DBAdapter,
  name: string
): Promise<number | null> {
  const rows = await db.select<{ id: number }>(
    'SELECT id FROM categories WHERE name = ? AND is_system = 0',
    [name]
  );
  return rows[0]?.id ?? null;
}

interface SeedView {
  name: string;
  type?: 'standard' | 'datebook';
  filters?: { category: string; include?: boolean }[];
  sections?: { category: string }[];
}

const SAMPLE_VIEWS: SeedView[] = [
  { name: 'Inbox' },
  { name: 'Datebook', type: 'datebook' },
  {
    name: 'Calls',
    filters: [{ category: 'Call' }],
  },
  {
    name: 'People',
    sections: [{ category: 'Dave' }, { category: 'Sarah' }],
  },
  {
    name: 'Priority',
    sections: [
      { category: 'High' },
      { category: 'Medium' },
      { category: 'Low' },
    ],
  },
];

async function insertView(db: DBAdapter, view: SeedView, sortOrder: number): Promise<void> {
  const result = await db.execute(
    `INSERT INTO views (name, type, sort_order) VALUES (?, ?, ?)`,
    [view.name, view.type ?? 'standard', sortOrder]
  );
  const viewId = result.lastInsertId;

  for (const f of view.filters ?? []) {
    const catId = await getCategoryIdByName(db, f.category);
    if (catId === null) continue;
    await db.execute(
      `INSERT INTO view_filters (view_id, category_id, include, filter_type)
       VALUES (?, ?, ?, 'assignment')`,
      [viewId, catId, f.include === false ? 0 : 1]
    );
  }

  let sectionOrder = 0;
  for (const s of view.sections ?? []) {
    const catId = await getCategoryIdByName(db, s.category);
    if (catId === null) continue;
    await db.execute(
      `INSERT INTO view_sections (view_id, category_id, sort_order)
       VALUES (?, ?, ?)`,
      [viewId, catId, sectionOrder++]
    );
  }
}

export async function seedIfEmpty(db: DBAdapter): Promise<boolean> {
  const catRows = await db.select<{ n: number }>(
    'SELECT COUNT(*) as n FROM categories WHERE is_system = 0'
  );
  const catsExist = (catRows[0]?.n ?? 0) > 0;

  const viewRows = await db.select<{ n: number }>(
    'SELECT COUNT(*) as n FROM views'
  );
  const viewsExist = (viewRows[0]?.n ?? 0) > 0;

  if (catsExist && viewsExist) return false;

  await db.execute('BEGIN TRANSACTION');
  try {
    if (!catsExist) {
      for (const cat of SAMPLE_CATEGORIES) {
        await insertCategory(db, cat, 1); // MAIN = 1
      }
    }
    if (!viewsExist) {
      let i = 0;
      for (const view of SAMPLE_VIEWS) {
        await insertView(db, view, i++);
      }
    }
    await db.execute('COMMIT');
    return true;
  } catch (e) {
    await db.execute('ROLLBACK').catch(() => {});
    throw e;
  }
}
