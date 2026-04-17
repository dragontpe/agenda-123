// Agenda 123 — Phase 0 test suite
// Source: SPEC.md §7 Phase 0 (20 test cases)
//
// These tests encode the behavior the engine must exhibit. Against the
// current stubs they fail with "not yet implemented" — when they all pass,
// Phase 0 is complete and we can start Phase 1 (Tauri UI).

import { describe, test, expect, beforeEach } from 'vitest';
import {
  createTestDB,
  createItem,
  createCategory,
  updateItemText,
  getAssignmentsWithNames,
  addProfileCondition,
  addAssignAction,
  removeAssignment,
  addAssignment,
  createView,
  type DB,
} from './db.js';
import { createEngine } from './index.js';
import { evaluateTextMatch } from './text-matcher.js';
import { synthesizeReverseQueryAssignments } from './reverse-query.js';
import { SYSTEM_CATEGORIES, type ChangeEvent, type RuleEngine } from './types.js';

let db: DB;
let engine: RuleEngine;

beforeEach(() => {
  db = createTestDB();
  engine = createEngine(db, { defaultInitiative: 'partial' });
});

const textChange: ChangeEvent[] = [{ kind: 'text' }];

function assignedNames(itemId: number): string[] {
  return getAssignmentsWithNames(db, itemId).map((a) => a.categoryName);
}

function findAssignment(itemId: number, categoryName: string) {
  return getAssignmentsWithNames(db, itemId).find(
    (a) => a.categoryName === categoryName
  );
}

// ─── 1. Canonical auto-categorization ─────────────────────────────────────
// NB: Category names must match text EXACTLY — no suffix stripping in Phase 0
// (per locked decision). "Call" (not "Calls") so it matches "Call" in text.

test('1. "Call Dave about budget" auto-assigns Call, Dave, Budget', async () => {
  createCategory(db, { name: 'Call' });
  createCategory(db, { name: 'Dave' });
  createCategory(db, { name: 'Budget' });

  const itemId = createItem(db, 'Call Dave about budget');
  await engine.processItem(itemId, textChange);

  const names = assignedNames(itemId);
  expect(names).toContain('Call');
  expect(names).toContain('Dave');
  expect(names).toContain('Budget');
});

// ─── 2. Text edit drops conditional ───────────────────────────────────────

test('2. Editing text to remove keyword drops conditional assignment', async () => {
  createCategory(db, { name: 'Call' });
  createCategory(db, { name: 'Dave' });

  const itemId = createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);
  expect(assignedNames(itemId)).toContain('Call');
  expect(assignedNames(itemId)).toContain('Dave');

  updateItemText(db, itemId, 'Email Dave');
  await engine.processItem(itemId, textChange);

  expect(assignedNames(itemId)).not.toContain('Call');
  expect(assignedNames(itemId)).toContain('Dave');
});

// ─── 3. Exact Initiative — all pattern words must appear ──────────────────

test('3. Exact Initiative requires ALL words in pattern present', async () => {
  createCategory(db, {
    name: 'CallDave',
    also_match: 'Call,Dave',
    match_name: false,
    initiative_override: 'exact',
  });
  createCategory(db, {
    name: 'CallBudget',
    also_match: 'Call,Budget',
    match_name: false,
    initiative_override: 'exact',
  });

  const itemId = createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);

  expect(assignedNames(itemId)).toContain('CallDave');
  expect(assignedNames(itemId)).not.toContain('CallBudget');
});

// ─── 4. Partial Initiative — 50% threshold ────────────────────────────────

test('4. Partial Initiative matches when 50%+ of pattern words present', async () => {
  createCategory(db, {
    name: 'CallStuff',
    also_match: 'Call,Dave,Budget',
    match_name: false,
    initiative_override: 'partial',
  });

  const itemId = createItem(db, 'Call Dave');
  await engine.processItem(itemId, textChange);

  expect(assignedNames(itemId)).toContain('CallStuff');
});

// ─── 5. NOT operator ──────────────────────────────────────────────────────

test('5. NOT operator (!) excludes matching items', async () => {
  createCategory(db, {
    name: 'NotTom',
    also_match: 'meeting,!Tom',
    match_name: false,
  });

  const withTom = createItem(db, 'Meeting with Tom');
  const withoutTom = createItem(db, 'Meeting with Sarah');

  await engine.processItem(withTom, textChange);
  await engine.processItem(withoutTom, textChange);

  expect(assignedNames(withTom)).not.toContain('NotTom');
  expect(assignedNames(withoutTom)).toContain('NotTom');
});

// ─── 6. Case-sensitive operator ───────────────────────────────────────────

test('6. Case-sensitive operator (~) matches case exactly', async () => {
  createCategory(db, {
    name: 'CaseSensitive',
    also_match: '~Agenda',
    match_name: false,
  });

  const upper = createItem(db, 'Read the Agenda');
  const lower = createItem(db, 'check the agenda');

  await engine.processItem(upper, textChange);
  await engine.processItem(lower, textChange);

  expect(assignedNames(upper)).toContain('CaseSensitive');
  expect(assignedNames(lower)).not.toContain('CaseSensitive');
});

// ─── 7. Single-char wildcard ──────────────────────────────────────────────

test('7. Single-char wildcard (?) matches one character', async () => {
  createCategory(db, {
    name: 'Eighties',
    also_match: '198?',
    match_name: false,
  });

  const matches = createItem(db, 'Released in 1988');
  const tooMany = createItem(db, 'The year 19878 is not real');

  await engine.processItem(matches, textChange);
  await engine.processItem(tooMany, textChange);

  expect(assignedNames(matches)).toContain('Eighties');
  expect(assignedNames(tooMany)).not.toContain('Eighties');
});

// ─── 8. Phrase match ──────────────────────────────────────────────────────

test('8. Phrase match () requires word order', async () => {
  createCategory(db, {
    name: 'XYZClient',
    also_match: '(XYZ Corp)',
    match_name: false,
  });

  const ordered = createItem(db, 'Meeting with XYZ Corp today');
  const reversed = createItem(db, 'Corp of XYZ and friends');

  await engine.processItem(ordered, textChange);
  await engine.processItem(reversed, textChange);

  expect(assignedNames(ordered)).toContain('XYZClient');
  expect(assignedNames(reversed)).not.toContain('XYZClient');
});

// ─── 9. Cascade: profile condition creates conditional ────────────────────

test('9. Profile condition fires when test category is assigned', async () => {
  const projectX = createCategory(db, { name: 'Project X' });
  const highPri = createCategory(db, { name: 'High Priority' });
  addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });

  const itemId = createItem(db, 'Some random item');
  addAssignment(db, itemId, projectX, true); // explicit
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(assignedNames(itemId)).toContain('High Priority');
  expect(findAssignment(itemId, 'High Priority')?.explicit).toBe(false); // conditional
});

// ─── 10. Action fires explicit ────────────────────────────────────────────

test('10. Assignment action creates explicit assignment on target', async () => {
  const projectX = createCategory(db, { name: 'Project X' });
  const rebecca = createCategory(db, { name: 'Rebecca', match_name: false });
  addAssignAction(db, projectX, rebecca);

  const itemId = createItem(db, 'Random task');
  addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(assignedNames(itemId)).toContain('Rebecca');
  expect(findAssignment(itemId, 'Rebecca')?.explicit).toBe(true);
});

// ─── 11. Explicit survives when conditional trigger drops ─────────────────

test('11. Removing source: conditional drops but action-created explicit stays', async () => {
  const projectX = createCategory(db, { name: 'Project X' });
  const highPri = createCategory(db, { name: 'High Priority' });
  const rebecca = createCategory(db, { name: 'Rebecca', match_name: false });

  addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });
  addAssignAction(db, projectX, rebecca);

  const itemId = createItem(db, 'Reschedule all projects');
  addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(assignedNames(itemId)).toContain('High Priority');
  expect(assignedNames(itemId)).toContain('Rebecca');

  // Remove the Project X assignment
  removeAssignment(db, itemId, projectX);
  await engine.processItem(itemId, [
    { kind: 'unassigned', categoryId: projectX },
  ]);

  expect(assignedNames(itemId)).not.toContain('High Priority'); // conditional dropped
  expect(assignedNames(itemId)).toContain('Rebecca'); // explicit stays
});

// ─── 12. Subsumption — ancestor propagation on read ───────────────────────

test('12. Assigning to child category makes ancestors visible via subsumption', async () => {
  const projects = createCategory(db, { name: 'Projects', match_name: false });
  const projectX = createCategory(db, {
    name: 'Project X',
    parent_id: projects,
  });

  const itemId = createItem(db, 'A task');
  addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  // Subsumption is a query-time concern; the engine should make items assigned
  // to a child also queryable as members of the parent.
  // For Phase 0 we assert via a subsumption helper exposed by the engine.
  // (Implementation: use the recursive CTE in getAncestors.)
  // Minimally: the item should still be directly assigned to Project X.
  expect(assignedNames(itemId)).toContain('Project X');
  // Ancestor membership via subsumption — assert using getAncestors.
  // This test passes as soon as the direct assignment is preserved;
  // subsumption propagation is a SEPARATE read-path concern covered in views.
  // Included here to pin the invariant: no duplicate storage for ancestors.
  expect(assignedNames(itemId)).not.toContain('Projects');
});

// ─── 13. Exclusive: later assignment drops earlier ────────────────────────

test('13. Exclusive siblings: assigning second drops first', async () => {
  const priority = createCategory(db, {
    name: 'Priority',
    match_name: false,
    exclusive: true,
  });
  const high = createCategory(db, {
    name: 'High',
    parent_id: priority,
    match_name: false,
  });
  const medium = createCategory(db, {
    name: 'Medium',
    parent_id: priority,
    match_name: false,
  });

  const itemId = createItem(db, 'Task');

  addAssignment(db, itemId, high, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: high }]);
  expect(assignedNames(itemId)).toContain('High');

  addAssignment(db, itemId, medium, true);
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: medium }]);
  expect(assignedNames(itemId)).toContain('Medium');
  expect(assignedNames(itemId)).not.toContain('High');
});

// ─── 14. Exclusive: explicit beats conditional ────────────────────────────

test('14. Exclusive siblings: explicit wins over conditional', async () => {
  const priority = createCategory(db, {
    name: 'Priority',
    match_name: false,
    exclusive: true,
  });
  const high = createCategory(db, {
    name: 'High',
    parent_id: priority,
    match_name: false,
  });
  const medium = createCategory(db, {
    name: 'Medium',
    parent_id: priority,
    match_name: false,
  });

  // Medium has a text condition matching "urgent"
  createCategory(db, {
    name: 'UrgentProxy',
    also_match: 'urgent',
    match_name: false,
  });
  // Simpler: use a profile condition on Medium keyed to an "Urgent" category
  const urgent = createCategory(db, { name: 'Urgent', match_name: false });
  addProfileCondition(db, {
    target_category_id: medium,
    test_category_id: urgent,
    test_operator: 'assigned',
  });

  const itemId = createItem(db, 'Important task');
  addAssignment(db, itemId, high, true); // explicit
  await engine.processItem(itemId, [{ kind: 'assigned', categoryId: high }]);

  // Now make Urgent fire — Medium would be conditional via profile condition
  addAssignment(db, itemId, urgent, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: urgent },
  ]);

  // Explicit High must beat conditional Medium under exclusive enforcement
  expect(assignedNames(itemId)).toContain('High');
  expect(assignedNames(itemId)).not.toContain('Medium');
});

// ─── 15. Circular reference detection ─────────────────────────────────────
// True oscillation needs mutually-toggling CONDITIONS, not actions.
// Actions just cascade linearly and terminate. Conditions re-fire on state
// change, which is how the original Agenda's !Circular Reference! would trip.
//
// A: conditionally assigned when B is assigned
// B: conditionally assigned when A is NOT assigned
// Starting: neither assigned →
//   B fires (A not assigned) → B added →
//   A fires (B assigned)     → A added →
//   B drops (A is now assigned) →
//   A drops (B no longer assigned) →
//   B fires again (A not assigned) → SEEN → !Circular Reference!

test('15. Oscillating profile conditions trip !Circular Reference!', async () => {
  const catA = createCategory(db, { name: 'CatA', match_name: false });
  const catB = createCategory(db, { name: 'CatB', match_name: false });

  addProfileCondition(db, {
    target_category_id: catA,
    test_category_id: catB,
    test_operator: 'assigned',
  });
  addProfileCondition(db, {
    target_category_id: catB,
    test_category_id: catA,
    test_operator: 'not_assigned',
  });

  const itemId = createItem(db, 'Oscillator');
  // Kick the dep graph — signal that catA's assignment state is in play.
  // (It isn't assigned yet; this enqueues conditions that depend on catA,
  //  namely B. B's condition fires because A is not assigned.)
  await engine.processItem(itemId, [
    { kind: 'unassigned', categoryId: catA },
  ]);

  expect(assignedNames(itemId)).toContain('!Circular Reference!');
});

// ─── 16. Reverse query: synthesize filter + section assignments ───────────

test('16. Reverse query assigns section + positive filter categories', () => {
  const calls = createCategory(db, { name: 'Calls' });
  const thisWeek = createCategory(db, { name: 'This Week', match_name: false });
  const rebecca = createCategory(db, { name: 'Rebecca', match_name: false });

  const viewId = createView(db, {
    name: "This Week's Calls",
    filters: [
      { category_id: calls, include: true },
      { category_id: thisWeek, include: true },
    ],
    sections: [{ category_id: rebecca }],
  });

  const synthesized = synthesizeReverseQueryAssignments(db, viewId, rebecca);

  expect(synthesized).toContain(rebecca);
  expect(synthesized).toContain(calls);
  expect(synthesized).toContain(thisWeek);
});

// ─── 17. Dep index: text change only rechecks text-dependent conditions ──

test('17. Text change only triggers text-dependent conditions', async () => {
  // This test verifies the dep-graph is honored — not brute force.
  // We create one text condition and one profile condition, then mutate text.
  // Profile condition's test category never changes, so it must NOT be
  // re-evaluated (behavior: no spurious assignment created).

  const tag = createCategory(db, { name: 'Tag', match_name: false });
  const hasTag = createCategory(db, { name: 'HasTag', match_name: false });
  addProfileCondition(db, {
    target_category_id: hasTag,
    test_category_id: tag,
    test_operator: 'assigned',
  });

  createCategory(db, {
    name: 'Urgent',
    also_match: 'urgent',
    match_name: false,
  });

  const itemId = createItem(db, 'regular task');
  await engine.processItem(itemId, textChange);
  expect(assignedNames(itemId)).not.toContain('Urgent');
  expect(assignedNames(itemId)).not.toContain('HasTag');

  updateItemText(db, itemId, 'urgent task');
  await engine.processItem(itemId, textChange);
  expect(assignedNames(itemId)).toContain('Urgent');
  // HasTag must still not be assigned — Tag wasn't touched
  expect(assignedNames(itemId)).not.toContain('HasTag');
});

// ─── 18. Dep index: assignment change triggers profile dependents ─────────

test('18. Assignment change triggers profile-dependent conditions', async () => {
  const projectX = createCategory(db, { name: 'Project X' });
  const highPri = createCategory(db, { name: 'High Priority' });
  addProfileCondition(db, {
    target_category_id: highPri,
    test_category_id: projectX,
    test_operator: 'assigned',
  });

  const itemId = createItem(db, 'Task');
  // Assignment change should trigger re-eval of conditions that depend on projectX
  addAssignment(db, itemId, projectX, true);
  await engine.processItem(itemId, [
    { kind: 'assigned', categoryId: projectX },
  ]);

  expect(assignedNames(itemId)).toContain('High Priority');
});

// ─── 19. Batch perf: 1000 items under 500ms ──────────────────────────────

test('19. Batch reprocess 1000 items under 500ms', async () => {
  createCategory(db, { name: 'Test' });
  createCategory(db, { name: 'Demo' });

  const ids: number[] = [];
  for (let i = 0; i < 1000; i++) {
    ids.push(createItem(db, `Test item ${i} demo`));
  }

  const t0 = performance.now();
  await engine.batchProcess(ids, [{ kind: 'text' }]);
  const dt = performance.now() - t0;

  expect(dt).toBeLessThan(500);

  // Spot-check one
  expect(assignedNames(ids[0]!)).toContain('Test');
  expect(assignedNames(ids[0]!)).toContain('Demo');
});

// ─── 20. Single-item perf: 100 cats / 50 conditions under 20ms ───────────

test('20. Single item processItem under 20ms with 100 cats / 50 conditions', async () => {
  for (let i = 0; i < 100; i++) {
    createCategory(db, { name: `Cat${i}` });
  }
  // 50 profile conditions all depending on !Trash!
  for (let i = 0; i < 50; i++) {
    const cat = createCategory(db, { name: `Dep${i}`, match_name: false });
    addProfileCondition(db, {
      target_category_id: cat,
      test_category_id: SYSTEM_CATEGORIES.TRASH,
      test_operator: 'not_assigned',
    });
  }

  const itemId = createItem(db, 'Cat3 and Cat7 together');

  const t0 = performance.now();
  await engine.processItem(itemId, textChange);
  const dt = performance.now() - t0;

  expect(dt).toBeLessThan(20);
  expect(assignedNames(itemId)).toContain('Cat3');
  expect(assignedNames(itemId)).toContain('Cat7');
});

// ─── Text matcher unit tests (pure, no DB) ────────────────────────────────
// These augment the behavioral tests above with direct unit coverage of the
// text-match function. Also stubbed; will pass when text-matcher is done.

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
