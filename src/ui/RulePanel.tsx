import { useCallback, useEffect, useState } from 'react';
import type { DBAdapter } from '../engine/db-adapter.js';
import type { RuleEngine } from '../engine/index.js';
import {
  addActionRecord,
  addAssignmentConditionRecord,
  addTextCondition,
  deleteActionRecord,
  deleteCondition,
  listActionsFor,
  listActiveItemIds,
  listCategoryRecords,
  listConditionsFor,
  type ActionRecord,
  type CategoryRecord,
  type ConditionRecord,
} from './view-queries.js';

interface Props {
  db: DBAdapter;
  engine: RuleEngine;
  category: CategoryRecord;
  onChanged: () => void;
}

export function RulePanel({ db, engine, category, onChanged }: Props) {
  const [conditions, setConditions] = useState<ConditionRecord[]>([]);
  const [actions, setActions] = useState<ActionRecord[]>([]);
  const [allCats, setAllCats] = useState<CategoryRecord[]>([]);
  const [busy, setBusy] = useState(false);

  // Condition draft
  const [condKind, setCondKind] = useState<'text' | 'assignment'>('text');
  const [textPattern, setTextPattern] = useState('');
  const [textScope, setTextScope] = useState<'item' | 'note' | 'both'>('item');
  const [assignTestCat, setAssignTestCat] = useState<number | null>(null);
  const [assignOp, setAssignOp] = useState<'assigned' | 'not_assigned'>(
    'assigned'
  );

  // Action draft
  const [actionType, setActionType] =
    useState<'assign' | 'unassign' | 'discard'>('assign');
  const [actionTarget, setActionTarget] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    const [conds, acts, cats] = await Promise.all([
      listConditionsFor(db, category.id),
      listActionsFor(db, category.id),
      listCategoryRecords(db),
    ]);
    setConditions(conds);
    setActions(acts);
    setAllCats(cats.filter((c) => !c.is_system));
  }, [db, category.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const triggerRecompute = async () => {
    await engine.rebuildDependencyIndex();
    const ids = await listActiveItemIds(db);
    if (ids.length > 0) {
      await engine.batchProcess(ids, [{ kind: 'text' }]);
    }
    onChanged();
  };

  const addCondition = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (condKind === 'text') {
        if (!textPattern.trim()) return;
        await addTextCondition(
          db,
          category.id,
          textPattern.trim(),
          textScope
        );
        setTextPattern('');
      } else {
        if (assignTestCat === null) return;
        await addAssignmentConditionRecord(
          db,
          category.id,
          assignTestCat,
          assignOp
        );
        setAssignTestCat(null);
      }
      await refresh();
      await triggerRecompute();
    } finally {
      setBusy(false);
    }
  };

  const removeCondition = async (id: number) => {
    setBusy(true);
    try {
      await deleteCondition(db, id);
      await refresh();
      await triggerRecompute();
    } finally {
      setBusy(false);
    }
  };

  const addAction = async () => {
    if (busy) return;
    if (actionType !== 'discard' && actionTarget === null) return;
    setBusy(true);
    try {
      await addActionRecord(
        db,
        category.id,
        actionType,
        actionType === 'discard' ? null : actionTarget
      );
      setActionTarget(null);
      await refresh();
      await triggerRecompute();
    } finally {
      setBusy(false);
    }
  };

  const removeAction = async (id: number) => {
    setBusy(true);
    try {
      await deleteActionRecord(db, id);
      await refresh();
      await triggerRecompute();
    } finally {
      setBusy(false);
    }
  };

  const summarizeCondition = (c: ConditionRecord): string => {
    if (c.condition_type === 'text') {
      return `text matches "${c.pattern}" in ${c.scope}`;
    }
    if (c.condition_type === 'assignment') {
      return `item ${c.test_operator === 'assigned' ? 'is' : 'is NOT'} in ${
        c.test_category_name ?? '?'
      }`;
    }
    return c.condition_type;
  };

  const summarizeAction = (a: ActionRecord): string => {
    if (a.action_type === 'discard') return `discard item`;
    return `${a.action_type} → ${a.target_category_name ?? '?'}`;
  };

  return (
    <div className="rule-panel">
      <section className="rule-section">
        <h3>
          Conditions
          <span className="rule-help">
            (fire when true → conditional assignment to {category.name})
          </span>
        </h3>
        <ul className="rule-list">
          {conditions.length === 0 ? (
            <li className="rule-empty">No conditions.</li>
          ) : (
            conditions.map((c) => (
              <li key={c.id} className="rule-row">
                <span className="rule-desc">{summarizeCondition(c)}</span>
                <button
                  className="rule-delete"
                  onClick={() => void removeCondition(c.id)}
                  disabled={busy}
                  aria-label="Delete condition"
                >
                  ×
                </button>
              </li>
            ))
          )}
        </ul>
        <div className="rule-add">
          <div className="rule-add-row">
            <select
              value={condKind}
              onChange={(e) =>
                setCondKind(e.target.value as 'text' | 'assignment')
              }
            >
              <option value="text">Text match</option>
              <option value="assignment">Item is assigned to…</option>
            </select>
            {condKind === 'text' ? (
              <>
                <input
                  type="text"
                  value={textPattern}
                  onChange={(e) => setTextPattern(e.target.value)}
                  placeholder="pattern, e.g. urgent or Call,Dave"
                />
                <select
                  value={textScope}
                  onChange={(e) =>
                    setTextScope(
                      e.target.value as 'item' | 'note' | 'both'
                    )
                  }
                >
                  <option value="item">item</option>
                  <option value="note">note</option>
                  <option value="both">both</option>
                </select>
              </>
            ) : (
              <>
                <select
                  value={assignTestCat ?? ''}
                  onChange={(e) =>
                    setAssignTestCat(
                      e.target.value ? Number(e.target.value) : null
                    )
                  }
                >
                  <option value="">— pick category —</option>
                  {allCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={assignOp}
                  onChange={(e) =>
                    setAssignOp(
                      e.target.value as 'assigned' | 'not_assigned'
                    )
                  }
                >
                  <option value="assigned">is assigned</option>
                  <option value="not_assigned">is NOT assigned</option>
                </select>
              </>
            )}
            <button
              className="rule-add-btn"
              onClick={() => void addCondition()}
              disabled={busy}
            >
              +
            </button>
          </div>
        </div>
      </section>

      <section className="rule-section">
        <h3>
          Actions
          <span className="rule-help">
            (fire when {category.name} is assigned → explicit assignment)
          </span>
        </h3>
        <ul className="rule-list">
          {actions.length === 0 ? (
            <li className="rule-empty">No actions.</li>
          ) : (
            actions.map((a) => (
              <li key={a.id} className="rule-row">
                <span className="rule-desc">{summarizeAction(a)}</span>
                <button
                  className="rule-delete"
                  onClick={() => void removeAction(a.id)}
                  disabled={busy}
                  aria-label="Delete action"
                >
                  ×
                </button>
              </li>
            ))
          )}
        </ul>
        <div className="rule-add">
          <div className="rule-add-row">
            <select
              value={actionType}
              onChange={(e) =>
                setActionType(
                  e.target.value as 'assign' | 'unassign' | 'discard'
                )
              }
            >
              <option value="assign">assign to…</option>
              <option value="unassign">unassign from…</option>
              <option value="discard">discard (to trash)</option>
            </select>
            {actionType !== 'discard' && (
              <select
                value={actionTarget ?? ''}
                onChange={(e) =>
                  setActionTarget(
                    e.target.value ? Number(e.target.value) : null
                  )
                }
              >
                <option value="">— pick target —</option>
                {allCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <button
              className="rule-add-btn"
              onClick={() => void addAction()}
              disabled={busy}
            >
              +
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
