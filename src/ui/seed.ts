// Agenda 123 — first-run sample data.
// Idempotent: if any non-system category exists we assume the DB has been
// seeded (or the user has customized) and skip.

import type { DBAdapter } from '../engine/db-adapter.js';

interface SeedCategory {
  name: string;
  match_name?: boolean;
  also_match?: string;
  exclusive?: boolean;
  children?: SeedCategory[];
}

const SAMPLE: SeedCategory[] = [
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
): Promise<void> {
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
}

export async function seedIfEmpty(db: DBAdapter): Promise<boolean> {
  const rows = await db.select<{ n: number }>(
    'SELECT COUNT(*) as n FROM categories WHERE is_system = 0'
  );
  if ((rows[0]?.n ?? 0) > 0) return false;

  for (const cat of SAMPLE) {
    await insertCategory(db, cat, 1); // MAIN = 1
  }
  return true;
}
