// Agenda 123 — rule engine entry point
// Source: SPEC.md §3.4 Processing Engine, §Start Here

import type { DBAdapter } from './db-adapter.js';
import {
  buildDependencyIndex,
  type DependencyIndex,
} from './dependency-index.js';
import { enforceExclusiveSiblings } from './exclusive.js';
import {
  buildCategoryPattern,
  evaluateTextMatch,
  resolveInitiative,
} from './text-matcher.js';
import {
  SYSTEM_CATEGORIES,
  type ChangeEvent,
  type EngineConfig,
  type Initiative,
  type RuleEngine,
} from './types.js';

interface ItemRow {
  id: number;
  text: string;
  note: string | null;
  entry_date: number | null;
  when_date: number | null;
  done_date: number | null;
}

interface CategoryRow {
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
  apply_conditions: string;
  initiative_override: string | null;
}

interface ConditionRow {
  id: number;
  target_category_id: number;
  condition_type: 'text' | 'assignment' | 'date' | 'numeric';
  pattern: string | null;
  scope: 'item' | 'note' | 'both' | null;
  initiative_override: string | null;
  test_category_id: number | null;
  test_operator: 'assigned' | 'not_assigned' | null;
  date_field: 'when' | 'entry' | 'done' | 'custom' | null;
  date_category_id: number | null;
  range_start: string | null;
  range_end: string | null;
  range_inside: number;
  numeric_category_id: number | null;
  num_min: number | null;
  num_max: number | null;
  num_inside: number;
}

interface ActionRow {
  id: number;
  source_category_id: number;
  action_type:
    | 'assign'
    | 'unassign'
    | 'set_date'
    | 'clear_date'
    | 'set_numeric'
    | 'discard';
  target_category_id: number | null;
}

type WorkItem =
  | { kind: 'eval'; categoryId: number }
  | { kind: 'fireActions'; categoryId: number };

export function createEngine(
  adapter: DBAdapter,
  config: EngineConfig
): RuleEngine {
  let depIndex: DependencyIndex = {
    byTextChange: new Set(),
    byNoteChange: new Set(),
    byAssignmentChange: new Map(),
    byActionSource: new Map(),
    byDateField: new Map(),
    byNumericCategory: new Map(),
  };

  // ── Query helpers ──────────────────────────────────────────────────────

  async function getItem(id: number): Promise<ItemRow | null> {
    const rows = await adapter.select<ItemRow>(
      'SELECT id, text, note, entry_date, when_date, done_date FROM items WHERE id = ?',
      [id]
    );
    return rows[0] ?? null;
  }

  async function getCategory(id: number): Promise<CategoryRow | null> {
    const rows = await adapter.select<CategoryRow>(
      `SELECT id, name, short_name, also_match, parent_id, type,
              match_name, match_short, exclusive, is_system, apply_conditions,
              initiative_override
         FROM categories WHERE id = ?`,
      [id]
    );
    return rows[0] ?? null;
  }

  async function getConditions(targetId: number): Promise<ConditionRow[]> {
    return adapter.select<ConditionRow>(
      `SELECT id, target_category_id, condition_type, pattern, scope,
              initiative_override, test_category_id, test_operator,
              date_field, date_category_id, range_start, range_end, range_inside,
              numeric_category_id, num_min, num_max, num_inside
         FROM conditions WHERE target_category_id = ?`,
      [targetId]
    );
  }

  async function getActions(sourceId: number): Promise<ActionRow[]> {
    return adapter.select<ActionRow>(
      `SELECT id, source_category_id, action_type, target_category_id
         FROM actions WHERE source_category_id = ?`,
      [sourceId]
    );
  }

  async function isAssigned(
    itemId: number,
    catId: number
  ): Promise<{ exists: boolean; explicit: boolean }> {
    const rows = await adapter.select<{ explicit: number }>(
      'SELECT explicit FROM assignments WHERE item_id = ? AND category_id = ?',
      [itemId, catId]
    );
    const row = rows[0];
    return row
      ? { exists: true, explicit: row.explicit === 1 }
      : { exists: false, explicit: false };
  }

  async function insertAssignment(
    itemId: number,
    catId: number,
    explicit: boolean
  ): Promise<void> {
    await adapter.execute(
      `INSERT INTO assignments (item_id, category_id, explicit)
       VALUES (?, ?, ?)
       ON CONFLICT(item_id, category_id) DO UPDATE SET
         explicit = CASE WHEN excluded.explicit = 1 THEN 1 ELSE assignments.explicit END`,
      [itemId, catId, explicit ? 1 : 0]
    );
  }

  async function deleteAssignment(
    itemId: number,
    catId: number
  ): Promise<void> {
    await adapter.execute(
      'DELETE FROM assignments WHERE item_id = ? AND category_id = ?',
      [itemId, catId]
    );
  }

  function categoryFromRow(row: CategoryRow) {
    return {
      id: row.id,
      name: row.name,
      short_name: row.short_name,
      also_match: row.also_match,
      parent_id: row.parent_id,
      type: row.type as 'standard' | 'unindexed' | 'numeric' | 'date',
      match_name: row.match_name === 1,
      match_short: row.match_short === 1,
      exclusive: row.exclusive === 1,
      is_system: row.is_system === 1,
      apply_conditions: row.apply_conditions as 'auto' | 'on_demand' | 'never',
      initiative_override: (row.initiative_override ?? null) as Initiative | null,
    };
  }

  async function evaluateCategoryFires(
    itemId: number,
    cat: CategoryRow
  ): Promise<boolean> {
    const domain = categoryFromRow(cat);
    const item = await getItem(itemId);
    if (!item) return false;

    const initiative = resolveInitiative(domain, config.defaultInitiative);

    // Category-level pattern: name + short_name + also_match, joined by ;
    const pattern = buildCategoryPattern(domain);
    if (pattern !== null) {
      if (evaluateTextMatch(item.text, pattern, initiative)) return true;
    }

    // Explicit condition rows
    for (const k of await getConditions(cat.id)) {
      const condInitiative =
        (k.initiative_override as Initiative | null) ?? initiative;

      if (k.condition_type === 'text') {
        const scope = k.scope ?? 'item';
        const pat = k.pattern ?? '';
        if (!pat) continue;
        if (scope === 'item' || scope === 'both') {
          if (evaluateTextMatch(item.text, pat, condInitiative)) return true;
        }
        if ((scope === 'note' || scope === 'both') && item.note) {
          if (evaluateTextMatch(item.note, pat, condInitiative)) return true;
        }
      } else if (k.condition_type === 'assignment') {
        if (k.test_category_id === null) continue;
        const { exists } = await isAssigned(itemId, k.test_category_id);
        const shouldBe = k.test_operator === 'assigned';
        if (exists === shouldBe) return true;
      } else if (k.condition_type === 'date') {
        let value: number | null = null;
        if (k.date_field === 'entry') value = item.entry_date;
        else if (k.date_field === 'when') value = item.when_date;
        else if (k.date_field === 'done') value = item.done_date;
        else if (k.date_field === 'custom' && k.date_category_id !== null) {
          const rows = await adapter.select<{ value_date: number | null }>(
            `SELECT value_date FROM assignments
              WHERE item_id = ? AND category_id = ?`,
            [itemId, k.date_category_id]
          );
          value = rows[0]?.value_date ?? null;
        }
        if (value === null) continue;
        const start = k.range_start ? toEpochSec(k.range_start) : null;
        const end = k.range_end ? toEpochSec(k.range_end) : null;
        const inRange =
          (start === null || value >= start) &&
          (end === null || value <= end);
        const shouldFire = k.range_inside === 1 ? inRange : !inRange;
        if (shouldFire) return true;
      } else if (k.condition_type === 'numeric') {
        if (k.numeric_category_id === null) continue;
        const rows = await adapter.select<{ value_number: number | null }>(
          `SELECT value_number FROM assignments
            WHERE item_id = ? AND category_id = ?`,
          [itemId, k.numeric_category_id]
        );
        const val = rows[0]?.value_number;
        if (val === null || val === undefined) continue;
        const inRange =
          (k.num_min === null || val >= k.num_min) &&
          (k.num_max === null || val <= k.num_max);
        const shouldFire = k.num_inside === 1 ? inRange : !inRange;
        if (shouldFire) return true;
      }
    }

    return false;
  }

  function toEpochSec(input: string): number | null {
    // Accept ISO "YYYY-MM-DD" or full Date-parseable string; stored as epoch sec.
    const num = Number(input);
    if (!Number.isNaN(num) && input.trim() !== '') return num;
    const d = new Date(input);
    if (Number.isNaN(d.getTime())) return null;
    return Math.floor(d.getTime() / 1000);
  }

  function enqueueAssignmentDependents(
    catId: number,
    workQueue: WorkItem[],
    enqueued: Set<string>
  ): void {
    const deps = depIndex.byAssignmentChange.get(catId);
    if (!deps) return;
    for (const id of deps) {
      const key = `eval:${id}`;
      if (enqueued.has(key)) continue;
      enqueued.add(key);
      workQueue.push({ kind: 'eval', categoryId: id });
    }
  }

  async function applyAction(
    action: ActionRow,
    itemId: number
  ): Promise<number[]> {
    if (action.action_type === 'assign' && action.target_category_id !== null) {
      const before = await isAssigned(itemId, action.target_category_id);
      await insertAssignment(itemId, action.target_category_id, true);
      const after = await isAssigned(itemId, action.target_category_id);
      if (!before.exists || before.explicit !== after.explicit) {
        return [action.target_category_id];
      }
      return [];
    }
    if (action.action_type === 'unassign' && action.target_category_id !== null) {
      const before = await isAssigned(itemId, action.target_category_id);
      if (before.exists) {
        await deleteAssignment(itemId, action.target_category_id);
        return [action.target_category_id];
      }
      return [];
    }
    if (action.action_type === 'discard') {
      const before = await isAssigned(itemId, SYSTEM_CATEGORIES.TRASH);
      if (!before.exists) {
        await insertAssignment(itemId, SYSTEM_CATEGORIES.TRASH, true);
        return [SYSTEM_CATEGORIES.TRASH];
      }
      return [];
    }
    // set_date / clear_date / set_numeric deferred to Phase 3
    return [];
  }

  async function processItemCore(
    itemId: number,
    changes: ChangeEvent[]
  ): Promise<void> {
    const workQueue: WorkItem[] = [];
    const enqueued = new Set<string>();
    const seenOps = new Set<string>();

    const pushEval = (categoryId: number): void => {
      const key = `eval:${categoryId}`;
      if (enqueued.has(key)) return;
      enqueued.add(key);
      workQueue.push({ kind: 'eval', categoryId });
    };

    const pushFireActions = (categoryId: number): void => {
      workQueue.push({ kind: 'fireActions', categoryId });
    };

    for (const change of changes) {
      switch (change.kind) {
        case 'text':
          for (const id of depIndex.byTextChange) pushEval(id);
          break;
        case 'note':
          for (const id of depIndex.byNoteChange) pushEval(id);
          break;
        case 'assigned':
          if (change.categoryId !== undefined) {
            enqueueAssignmentDependents(change.categoryId, workQueue, enqueued);
            pushFireActions(change.categoryId);
          }
          break;
        case 'unassigned':
          if (change.categoryId !== undefined) {
            enqueueAssignmentDependents(change.categoryId, workQueue, enqueued);
          }
          break;
        case 'date_value': {
          // Built-in field (when/entry/done) or custom date category.
          if (change.field) {
            const deps = depIndex.byDateField.get(change.field);
            if (deps) for (const id of deps) pushEval(id);
          }
          if (change.categoryId !== undefined) {
            const deps = depIndex.byDateField.get('custom');
            if (deps) for (const id of deps) pushEval(id);
          }
          break;
        }
        case 'numeric_value': {
          if (change.categoryId !== undefined) {
            const deps = depIndex.byNumericCategory.get(change.categoryId);
            if (deps) for (const id of deps) pushEval(id);
          }
          break;
        }
      }
    }

    let flaggedCircular = false;

    while (workQueue.length > 0 && !flaggedCircular) {
      const item = workQueue.shift()!;

      if (item.kind === 'eval') {
        enqueued.delete(`eval:${item.categoryId}`);

        const cat = await getCategory(item.categoryId);
        if (!cat) continue;

        const fires = await evaluateCategoryFires(itemId, cat);
        const current = await isAssigned(itemId, item.categoryId);

        let changeKind: 'added' | 'dropped' | null = null;

        if (fires && !current.exists) {
          await insertAssignment(itemId, item.categoryId, false);
          changeKind = 'added';
        } else if (!fires && current.exists && !current.explicit) {
          await deleteAssignment(itemId, item.categoryId);
          changeKind = 'dropped';
        }

        if (changeKind) {
          const opKey = `${item.categoryId}:${changeKind}`;
          if (seenOps.has(opKey)) {
            await insertAssignment(
              itemId,
              SYSTEM_CATEGORIES.CIRCULAR_REFERENCE,
              true
            );
            flaggedCircular = true;
            break;
          }
          seenOps.add(opKey);

          enqueueAssignmentDependents(item.categoryId, workQueue, enqueued);
          if (changeKind === 'added') {
            pushFireActions(item.categoryId);
          }
        }
      } else {
        const actions = await getActions(item.categoryId);
        for (const action of actions) {
          const affected = await applyAction(action, itemId);
          for (const affectedId of affected) {
            const opKey = `action:${action.id}:${affectedId}`;
            if (seenOps.has(opKey)) {
              await insertAssignment(
                itemId,
                SYSTEM_CATEGORIES.CIRCULAR_REFERENCE,
                true
              );
              flaggedCircular = true;
              break;
            }
            seenOps.add(opKey);

            enqueueAssignmentDependents(affectedId, workQueue, enqueued);
            pushFireActions(affectedId);
          }
          if (flaggedCircular) break;
        }
      }
    }

    if (!flaggedCircular) {
      await enforceExclusiveSiblings(adapter, itemId);
    }
  }

  return {
    async processItem(itemId, changes): Promise<void> {
      // Phase 0: rebuild dep index on every entry point so tests that add
      // conditions/actions after createEngine() pick them up. Phase 1 will
      // hook this into the Category Manager UI on edits.
      depIndex = await buildDependencyIndex(adapter);
      await processItemCore(itemId, changes);
    },

    async batchProcess(itemIds, changes): Promise<void> {
      depIndex = await buildDependencyIndex(adapter);
      for (const id of itemIds) await processItemCore(id, changes);
    },

    evaluateTextCondition(text, pattern, initiative): boolean {
      return evaluateTextMatch(text, pattern, initiative);
    },

    async rebuildDependencyIndex(): Promise<void> {
      depIndex = await buildDependencyIndex(adapter);
    },
  };
}

export type { RuleEngine, EngineConfig, ChangeEvent, Initiative } from './types.js';
