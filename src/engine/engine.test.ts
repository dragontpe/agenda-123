// Agenda 123 — Phase 0 test suite
// Source: SPEC.md §7 Phase 0 (20 test cases)

import { describe, test, expect, beforeEach } from 'vitest';
import { createTestAdapter } from './adapters/better-sqlite3.js';
import type { DBAdapter } from './db-adapter.js';
import {
  createItem,
  createCategory,
  updateItemText,
  getAssignmentsWithNames,
  addProfileCondition,
  addAssignAction,
  addAssignment,
  createView,
} from './db.js';
import { createEngine } from './index.js';
import { evaluateTextMatch } from './text-matcher.js';
import { synthesizeReverseQueryAssignments } from './reverse-query.js';
import { SYSTEM_CATEGORIES, type ChangeEvent, type RuleEngine } from './types.js';

let db: DBAdapter;
let engine: RuleEngine;

beforeEach(async () => {
  db = await createTestAdapter();
  engine = createEngine(db, { defaultInitiative: 'partial' });
});

const textChange: ChangeEvent[] = [{ kind: 'text' }];

async function assignedNames(itemId: number): Promise<string[]> {
  return (await getAssignmentsWithNames(db, itemId)).map((a) => a.categoryName);
}

async function findAssignment(itemId: number, categoryName: string) {
  return (await getAssignmentsWithNames(db, itemId)).find(
    (a) => a.categoryName === categoryName
  );
}

// ─── 1. Canonical auto-categorization ─────────────────────────────────────
// NB: No suffix stripping in Phase 0 — category name must match text exactly.

test('1. "Call Dave about budget" auto-assigns Call, Dave, Budget', async () => {
  await createCategory(db, { name: 'Call' });
  await createCategory(db, { name: 'Dave' });
  await createCategory(db, { name: 'Budget' });

  const itemId = await createItem(db, 'Call Dave about budget');
  await engine.processItem(itemId, textChange);

  const names = await assignedNames(itemId);
  expect(names).toContain('Call');
  expect(names).toContain('Dave');
  expect(names).toContain('Budget');
});

// ─── 2. Text edit drops conditional ───────────────────────────────────────

test('2. Editing text to remove keyword drops conditional assignment', async () => {
  await createCategory(db, { name: 'Call' });
  await createCategory(db, { name: 'Dave' });

  const itemId = await createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);
  expect(await assignedNames(itemId)).toContain('Call');
  expect(await assignedNames(itemId)).toContain('Dave');

  await updateItemText(db, itemId, 'Email Dave');
  await engine.processItem(itemId, textChange);

  expect(await assignedNames(itemId)).not.toContain('Call');
  expect(await assignedNames(itemId)).toContain('Dave');
});

// ─── 3. Exact Initiative ──────────────────────────────────────────────────

test('3. Exact Initiative requires ALL words in pattern present', async () => {
  await createCategory(db, {
    name: 'CallDave',
    also_match: 'Call,Dave',
    match_name: false,
    initiative_override: 'exact',
  });
  await createCategory(db, {
    name: 'CallBudget',
    also_match: 'Call,Budget',
    match_name: false,
    initiative_override: 'exact',
  });

  const itemId = await createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);

  expect(await assignedNames(itemId)).toContain('CallDave');
  expect(await assignedNames(itemId)).not.toContain('CallBudget');
});

// ─── 4. Partial Initiative ────────────────────────────────────────────────

test('4. Partial Initiative matches when 50%+ of pattern words present', async () => {
  await createCategory(db, {
    name: 'CallStuff',
    also_match: 'Call,Dave,Budget',
    match_name: false,
    initiative_override: 'partial',
  });

  const itemId = await createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);

  expect(await assignedNames(itemId)).toContain('CallStuff');
});

// ─── 5. NOT operator ──────────────────────────────────────────────────────

test('5. NOT operator (!) excludes matching items', async () => {
  await createCategory(db, {
    name: 'NotTom',
    also_match: 'meeting,!Tom',
    match_name: false,
  });

  const withTom = await createItem(db, 'Meeting with Tom');
  const withoutTom = await createItem(db, 'Meeting with Sarah');

  await engine.processItem(withTom, textChange);
  await engine.processItem(withoutTom, textChange);

  expect(await assignedNames(withTom)).not.toContain('NotTom');
  expect(await assignedNames(withoutTom)).toContain('NotTom');
});

// ─── 6. Case-sensitive operator ───────────────────────────────────────────

test('6. Case-sensitive operator (~) matches case exactly', async () => {
  await createCategory(db, {
    name: 'CaseSensitive',
    also_match: '~Agenda',
    match_name: false,
  });

  const upper = await createItem(db, 'Read the Agenda');
  const lower = await createItem(db, 'check the agenda');

  await engine.processItem(upper, textChange);
  await engine.processItem(lower, textChange);

  expect(await assignedNames(upper)).toContain('CaseSensitive');
  expect(await assignedNames(lower)).not.toContain('CaseSensitive');
});

// ─── 7. Single-char wildcard ──────────────────────────────────────────────

test('7. Single-char wildcard (?) matches one character', async () => {
  await createCategory(db, {
    name: 'Eighties',
    also_match: '198?',
    match_name: false,
  });

  const matches = await createItem(db, 'Released in 1988');
  const tooMany = await createItem(db, 'The year 19878 is not real');

  await engine.processItem(matches, textChange);
  await engine.processItem(tooMany, textChange);

  expect(await assignedNames(matches)).toContain('Eighties');
  expect(await assignedNames(tooMany)).not.toContain('Eighties');
});

// ─── 8. Phrase match ──────────────────────────────────────────────────────

test('8. Phrase match () requires word order', async () => {
  await createCategory(db, {
    name: 'XYZClient',
    also_match: '(XYZ Corp)',
    match_name: false,
  });

  const ordered = await createItem(db, 'Meeting with XYZ Corp today');
  const reversed = await createItem(db, 'Corp of XYZ and friends');

  await engine.processItem(ordered, textChange);
  await engine.processItem(reversed, textChange);

  expect(await assignedNames(ordered)).toContain('XYZClient');
  expect(await assignedNames(reversed)).not.toContain('XYZClient');
});

// ─── 9. Profile condition creates conditional ────────────────────────────

test('9. Profile condition fires when test category is assigned', async () => {
  const projectX = await createCategory(db, { name: 'Project X' });
  const highPri = await createCategory(db, { name: 'High Priority' });
  await addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });

  const itemId = await createItem(db, 'Some random item');
  await addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(await assignedNames(itemId)).toContain('High Priority');
  const assignment = await findAssignment(itemId, 'High Priority');
  expect(assignment?.explicit).toBe(false);
});

// ─── 10. Action fires explicit ────────────────────────────────────────────

test('10. Assignment action creates explicit assignment on target', async () => {
  const projectX = await createCategory(db, { name: 'Project X' });
  const rebecca = await createCategory(db, { name: 'Rebecca', match_name: false });
  await addAssignAction(db, projectX, rebecca);

  const itemId = await createItem(db, 'Random task');
  await addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(await assignedNames(itemId)).toContain('Rebecca');
  const assignment = await findAssignment(itemId, 'Rebecca');
  expect(assignment?.explicit).toBe(true);
});

// ─── 11. Explicit survives when conditional trigger drops ─────────────────

test('11. Removing source: conditional drops but action-created explicit stays', async () => {
  const projectX = await createCategory(db, { name: 'Project X' });
  const highPri = await createCategory(db, { name: 'High Priority' });
  const rebecca = await createCategory(db, { name: 'Rebecca', match_name: false });

  await addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });
  await addAssignAction(db, projectX, rebecca);

  const itemId = await createItem(db, 'Reschedule all projects');
  await addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(await assignedNames(itemId)).toContain('High Priority');
  expect(await assignedNames(itemId)).toContain('Rebecca');

  // Remove Project X assignment
  await db.execute(
    'DELETE FROM assignments WHERE item_id = ? AND category_id = ?',
    [itemId, projectX]
  );
  await engine.processItem(itemId, [
    { kind: 'unassigned', categoryId: projectX },
  ]);

  expect(await assignedNames(itemId)).not.toContain('High Priority');
  expect(await assignedNames(itemId)).toContain('Rebecca');
});

// ─── 12. Subsumption ──────────────────────────────────────────────────────

test('12. Subsumption leaves direct assignment, ancestors queried on read', async () => {
  const projects = await createCategory(db, { name: 'Projects', match_name: false });
  const projectX = await createCategory(db, {
    name: 'Project X',
    parent_id: projects,
  });

  const itemId = await createItem(db, 'A task');
  await addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  // Direct assignment preserved
  expect(await assignedNames(itemId)).toContain('Project X');
  // Ancestor NOT stored as a duplicate row — subsumption is a read-path concern
  expect(await assignedNames(itemId)).not.toContain('Projects');
});

// ─── 13. Exclusive: later assignment drops earlier ────────────────────────

test('13. Exclusive siblings: assigning second drops first', async () => {
  const priority = await createCategory(db, {
    name: 'Priority',
    match_name: false,
    exclusive: true,
  });
  const high = await createCategory(db, {
    name: 'High',
    parent_id: priority,
    match_name: false,
  });
  const medium = await createCategory(db, {
    name: 'Medium',
    parent_id: priority,
    match_name: false,
  });

  const itemId = await createItem(db, 'Task');

  await addAssignment(db, itemId, high, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: high }]);
  expect(await assignedNames(itemId)).toContain('High');

  await addAssignment(db, itemId, medium, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: medium }]);
  expect(await assignedNames(itemId)).toContain('Medium');
  expect(await assignedNames(itemId)).not.toContain('High');
});

// ─── 14. Exclusive: explicit beats conditional ────────────────────────────

test('14. Exclusive siblings: explicit wins over conditional', async () => {
  const priority = await createCategory(db, {
    name: 'Priority',
    match_name: false,
    exclusive: true,
  });
  const high = await createCategory(db, {
    name: 'High',
    parent_id: priority,
    match_name: false,
  });
  const medium = await createCategory(db, {
    name: 'Medium',
    parent_id: priority,
    match_name: false,
  });

  const urgent = await createCategory(db, { name: 'Urgent', match_name: false });
  await addProfileCondition(db, {
    target_category_id: medium,
    test_category_id: urgent,
    test_operator: 'assigned',
  });

  const itemId = await createItem(db, 'Important task');
  await addAssignment(db, itemId, high, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: high }]);

  await addAssignment(db, itemId, urgent, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: urgent }]);

  expect(await assignedNames(itemId)).toContain('High');
  expect(await assignedNames(itemId)).not.toContain('Medium');
});

// ─── 15. Circular reference via oscillating conditions ────────────────────

test('15. Oscillating profile conditions trip !Circular Reference!', async () => {
  const catA = await createCategory(db, { name: 'CatA', match_name: false });
  const catB = await createCategory(db, { name: 'CatB', match_name: false });

  await addProfileCondition(db, {
    target_category_id: catA,
    test_category_id: catB,
    test_operator: 'assigned',
  });
  await addProfileCondition(db, {
    target_category_id: catB,
    test_category_id: catA,
    test_operator: 'not_assigned',
  });

  const itemId = await createItem(db, 'Oscillator');
  await engine.processItem(itemId, [
    { kind: 'unassigned', categoryId: catA },
  ]);

  expect(await assignedNames(itemId)).toContain('!Circular Reference!');
});

// ─── 16. Reverse query ────────────────────────────────────────────────────

test('16. Reverse query assigns section + positive filter categories', async () => {
  const calls = await createCategory(db, { name: 'Calls' });
  const thisWeek = await createCategory(db, { name: 'This Week', match_name: false });
  const rebecca = await createCategory(db, { name: 'Rebecca', match_name: false });

  const viewId = await createView(db, {
    name: "This Week's Calls",
    filters: [
      { category_id: calls, include: true },
      { category_id: thisWeek, include: true },
    ],
    sections: [{ category_id: rebecca }],
  });

  const synthesized = await synthesizeReverseQueryAssignments(db, viewId, rebecca);

  expect(synthesized).toContain(rebecca);
  expect(synthesized).toContain(calls);
  expect(synthesized).toContain(thisWeek);
});

// ─── 17. Dep index: text change → text-dependent only ────────────────────

test('17. Text change only triggers text-dependent conditions', async () => {
  const tag = await createCategory(db, { name: 'Tag', match_name: false });
  const hasTag = await createCategory(db, { name: 'HasTag', match_name: false });
  await addProfileCondition(db, {
    target_category_id: hasTag,
    test_category_id: tag,
    test_operator: 'assigned',
  });

  await createCategory(db, {
    name: 'Urgent',
    also_match: 'urgent',
    match_name: false,
  });

  const itemId = await createItem(db, 'regular task');
  await engine.processItem(itemId, textChange);
  expect(await assignedNames(itemId)).not.toContain('Urgent');
  expect(await assignedNames(itemId)).not.toContain('HasTag');

  await updateItemText(db, itemId, 'urgent task');
  await engine.processItem(itemId, textChange);
  expect(await assignedNames(itemId)).toContain('Urgent');
  expect(await assignedNames(itemId)).not.toContain('HasTag');
});

// ─── 18. Dep index: assignment change → profile dependents ────────────────

test('18. Assignment change triggers profile-dependent conditions', async () => {
  const projectX = await createCategory(db, { name: 'Project X' });
  const highPri = await createCategory(db, { name: 'High Priority' });
  await addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });

  const itemId = await createItem(db, 'Task');
  await addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(await assignedNames(itemId)).toContain('High Priority');
});

// ─── 19. Batch perf ──────────────────────────────────────────────────────

test('19. Batch reprocess 1000 items under 500ms', async () => {
  await createCategory(db, { name: 'Test' });
  await createCategory(db, { name: 'Demo' });

  const ids: number[] = [];
  for (let i = 0; i < 1000; i++) {
    ids.push(await createItem(db, `Test item ${i} demo`));
  }

  const t0 = performance.now();
  await engine.batchProcess(ids, [{ kind: 'text' }]);
  const dt = performance.now() - t0;

  expect(dt).toBeLessThan(500);
  expect(await assignedNames(ids[0]!)).toContain('Test');
  expect(await assignedNames(ids[0]!)).toContain('Demo');
});

// ─── 20. Single-item perf with many cats/conditions ──────────────────────

test('20. Single item processItem under 20ms with 100 cats / 50 conditions', async () => {
  for (let i = 0; i < 100; i++) {
    await createCategory(db, { name: `Cat${i}` });
  }
  for (let i = 0; i < 50; i++) {
    const cat = await createCategory(db, { name: `Dep${i}`, match_name: false });
    await addProfileCondition(db, {
      target_category_id: cat,
      test_category_id: SYSTEM_CATEGORIES.TRASH,
      test_operator: 'not_assigned',
    });
  }

  const itemId = await createItem(db, 'Cat3 and Cat7 together');

  const t0 = performance.now();
  await engine.processItem(itemId, textChange);
  const dt = performance.now() - t0;

  expect(dt).toBeLessThan(20);
  expect(await assignedNames(itemId)).toContain('Cat3');
  expect(await assignedNames(itemId)).toContain('Cat7');
});

// ─── Text matcher unit tests ─────────────────────────────────────────────

describe('evaluateTextMatch (unit)', () => {
  test('simple word match', () => {
    expect(evaluateTextMatch('Call Dave', 'Call', 'partial')).toBe(true);
    expect(evaluateTextMatch('Email Dave', 'Call', 'partial')).toBe(false);
  });

  test('OR via semicolon', () => {
    expect(evaluateTextMatch('Phone Dave', 'Call;Phone', 'partial')).toBe(true);
    expect(evaluateTextMatch('Email Dave', 'Call;Phone', 'partial')).toBe(false);
  });

  test('AND via comma with exact initiative', () => {
    expect(evaluateTextMatch('Call Dave', 'Call,Dave', 'exact')).toBe(true);
    expect(evaluateTextMatch('Call Sarah', 'Call,Dave', 'exact')).toBe(false);
  });

  test('NOT operator', () => {
    expect(evaluateTextMatch('Meeting with Tom', 'meeting,!Tom', 'partial'))
      .toBe(false);
    expect(evaluateTextMatch('Meeting with Sarah', 'meeting,!Tom', 'partial'))
      .toBe(true);
  });
});
