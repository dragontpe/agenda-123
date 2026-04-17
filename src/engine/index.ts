// Agenda 123 — rule engine entry point
// Source: SPEC.md §3.4 Processing Engine, §Start Here

import type { DB } from './db.js';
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

interface Item {
  id: number;
  text: string;
  note: string | null;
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

export function createEngine(db: DB, config: EngineConfig): RuleEngine {
  let depIndex: DependencyIndex = buildDependencyIndex(db);

  // ── Prepared statements (hot path) ──────────────────────────────────────

  const stmtGetItem = db.prepare(
    'SELECT id, text, note FROM items WHERE id = ?'
  );
  const stmtGetCategory = db.prepare(
    `SELECT id, name, short_name, also_match, parent_id, type,
            match_name, match_short, exclusive, is_system, apply_conditions,
            initiative_override
       FROM categories WHERE id = ?`
  );
  const stmtConditionsFor = db.prepare(
    `SELECT id, target_category_id, condition_type, pattern, scope,
            initiative_override, test_category_id, test_operator
       FROM conditions WHERE target_category_id = ?`
  );
  const stmtActionsFor = db.prepare(
    `SELECT id, source_category_id, action_type, target_category_id
       FROM actions WHERE source_category_id = ?`
  );
  const stmtIsAssigned = db.prepare(
    'SELECT explicit FROM assignments WHERE item_id = ? AND category_id = ?'
  );
  const stmtInsertAssign = db.prepare(
    `INSERT INTO assignments (item_id, category_id, explicit)
     VALUES (?, ?, ?)
     ON CONFLICT(item_id, category_id) DO UPDATE SET
       explicit = CASE WHEN excluded.explicit = 1 THEN 1 ELSE assignments.explicit END`
  );
  const stmtDeleteAssign = db.prepare(
    'DELETE FROM assignments WHERE item_id = ? AND category_id = ?'
  );

  // ── Helpers ─────────────────────────────────────────────────────────────

  function getItem(id: number): Item | null {
    return (stmtGetItem.get(id) as Item | undefined) ?? null;
  }

  function getCategory(id: number): CategoryRow | null {
    return (stmtGetCategory.get(id) as CategoryRow | undefined) ?? null;
  }

  function getConditions(targetId: number): ConditionRow[] {
    return stmtConditionsFor.all(targetId) as ConditionRow[];
  }

  function getActions(sourceId: number): ActionRow[] {
    return stmtActionsFor.all(sourceId) as ActionRow[];
  }

  function isAssigned(
    itemId: number,
    catId: number
  ): { exists: boolean; explicit: boolean } {
    const row = stmtIsAssigned.get(itemId, catId) as
      | { explicit: number }
      | undefined;
    return row
      ? { exists: true, explicit: row.explicit === 1 }
      : { exists: false, explicit: false };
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

  function evaluateCategoryFires(
    itemId: number,
    cat: CategoryRow
  ): boolean {
    const domain = categoryFromRow(cat);
    const item = getItem(itemId);
    if (!item) return false;

    const initiative = resolveInitiative(domain, config.defaultInitiative);

    // 1. Category-level pattern (name + short + also_match)
    const pattern = buildCategoryPattern(domain);
    if (pattern !== null) {
      if (evaluateTextMatch(item.text, pattern, initiative)) return true;
      if (item.note && evaluateTextMatch(item.note, pattern, initiative)) {
        // Category-level match searches item text by default. Note text is
        // only searched when an explicit text condition with scope=note|both
        // is defined — not by the category's own name/short/also_match.
        // We do NOT early-return here; only separate text conditions handle
        // note scope. (Behavior per SPEC §3.1 "Match scope.")
      }
    }

    // 2. Explicit condition rows
    for (const k of getConditions(cat.id)) {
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
        const { exists } = isAssigned(itemId, k.test_category_id);
        const shouldBe = k.test_operator === 'assigned';
        if (exists === shouldBe) return true;
      }
      // date/numeric conditions deferred to Phase 3
    }

    return false;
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

  function applyAction(
    action: ActionRow,
    itemId: number
  ): number[] {
    // Returns list of category IDs whose assignment state changed as a result.
    if (action.action_type === 'assign' && action.target_category_id !== null) {
      const before = isAssigned(itemId, action.target_category_id);
      stmtInsertAssign.run(itemId, action.target_category_id, 1);
      const after = isAssigned(itemId, action.target_category_id);
      if (!before.exists || before.explicit !== after.explicit) {
        return [action.target_category_id];
      }
      return [];
    }
    if (action.action_type === 'unassign' && action.target_category_id !== null) {
      const before = isAssigned(itemId, action.target_category_id);
      if (before.exists) {
        stmtDeleteAssign.run(itemId, action.target_category_id);
        return [action.target_category_id];
      }
      return [];
    }
    if (action.action_type === 'discard') {
      const before = isAssigned(itemId, SYSTEM_CATEGORIES.TRASH);
      if (!before.exists) {
        stmtInsertAssign.run(itemId, SYSTEM_CATEGORIES.TRASH, 1);
        return [SYSTEM_CATEGORIES.TRASH];
      }
      return [];
    }
    // set_date / clear_date / set_numeric deferred to Phase 3
    return [];
  }

  // ── Core: processItem ──────────────────────────────────────────────────

  function processItemSync(itemId: number, changes: ChangeEvent[]): void {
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
      // Do NOT dedupe fireActions — a category may legitimately fire its
      // actions repeatedly across a processing run if its assignment state
      // is re-added. Oscillation detection handles infinite loops.
      workQueue.push({ kind: 'fireActions', categoryId });
    };

    // Seed from changes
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
        case 'date_value':
        case 'numeric_value':
          // Phase 3
          break;
      }
    }

    let flaggedCircular = false;

    while (workQueue.length > 0 && !flaggedCircular) {
      const item = workQueue.shift()!;

      if (item.kind === 'eval') {
        // Allow re-enqueue of eval for this category after we process it,
        // since a later state change may require re-evaluation.
        enqueued.delete(`eval:${item.categoryId}`);

        const cat = getCategory(item.categoryId);
        if (!cat) continue;

        const fires = evaluateCategoryFires(itemId, cat);
        const current = isAssigned(itemId, item.categoryId);

        let changeKind: 'added' | 'dropped' | null = null;

        if (fires && !current.exists) {
          stmtInsertAssign.run(itemId, item.categoryId, 0); // conditional
          changeKind = 'added';
        } else if (!fires && current.exists && !current.explicit) {
          stmtDeleteAssign.run(itemId, item.categoryId);
          changeKind = 'dropped';
        }

        if (changeKind) {
          const opKey = `${item.categoryId}:${changeKind}`;
          if (seenOps.has(opKey)) {
            stmtInsertAssign.run(itemId, SYSTEM_CATEGORIES.CIRCULAR_REFERENCE, 1);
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
        // fireActions for a given source category
        const actions = getActions(item.categoryId);
        for (const action of actions) {
          const affected = applyAction(action, itemId);
          for (const affectedId of affected) {
            const opKey = `action:${action.id}:${affectedId}`;
            if (seenOps.has(opKey)) {
              stmtInsertAssign.run(
                itemId,
                SYSTEM_CATEGORIES.CIRCULAR_REFERENCE,
                1
              );
              flaggedCircular = true;
              break;
            }
            seenOps.add(opKey);

            enqueueAssignmentDependents(affectedId, workQueue, enqueued);
            // Chain: if the affected category has its own actions, queue them.
            pushFireActions(affectedId);
          }
          if (flaggedCircular) break;
        }
      }
    }

    if (!flaggedCircular) {
      enforceExclusiveSiblings(db, itemId);
    }
  }

  return {
    async processItem(itemId, changes): Promise<void> {
      // Phase 0: rebuild dep index on every entry point so tests that add
      // conditions/actions after createEngine() pick them up automatically.
      // Phase 1 will instead hook this into the Category Manager UI.
      depIndex = buildDependencyIndex(db);
      processItemSync(itemId, changes);
    },

    async batchProcess(itemIds, changes): Promise<void> {
      depIndex = buildDependencyIndex(db);
      for (const id of itemIds) processItemSync(id, changes);
    },

    evaluateTextCondition(text, pattern, initiative): boolean {
      return evaluateTextMatch(text, pattern, initiative);
    },

    async rebuildDependencyIndex(): Promise<void> {
      depIndex = buildDependencyIndex(db);
    },
  };
}

export type { RuleEngine, EngineConfig, ChangeEvent, Initiative } from './types.js';
