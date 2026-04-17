// Agenda 123 — engine types
// Source: SPEC.md §3.4, §Start Here

export type Initiative = 'exact' | 'partial' | 'minimal';

export type CategoryType = 'standard' | 'unindexed' | 'numeric' | 'date';

export type ConditionType = 'text' | 'assignment' | 'date' | 'numeric';

export type ActionType =
  | 'assign'
  | 'unassign'
  | 'set_date'
  | 'clear_date'
  | 'set_numeric'
  | 'discard';

export type Scope = 'item' | 'note' | 'both';

export type DateField = 'when' | 'entry' | 'done' | 'custom';

export type ApplyMode = 'auto' | 'on_demand' | 'never';

export interface EngineConfig {
  defaultInitiative: Initiative;
}

export interface ChangeEvent {
  kind:
    | 'text'
    | 'note'
    | 'assigned'
    | 'unassigned'
    | 'date_value'
    | 'numeric_value';
  categoryId?: number;
  /** For date_value, which built-in field changed ('when'/'entry'/'done').
   *  Omit for a custom date category — use categoryId instead. */
  field?: 'when' | 'entry' | 'done';
}

export interface Item {
  id: number;
  text: string;
  note: string | null;
  entry_date: number | null;
  when_date: number | null;
  done_date: number | null;
}

export interface Category {
  id: number;
  name: string;
  short_name: string | null;
  also_match: string | null;
  parent_id: number | null;
  type: CategoryType;
  match_name: boolean;
  match_short: boolean;
  exclusive: boolean;
  is_system: boolean;
  apply_conditions: ApplyMode;
  initiative_override: Initiative | null;
}

export interface Assignment {
  item_id: number;
  category_id: number;
  explicit: boolean;
  value_text: string | null;
  value_number: number | null;
  value_date: number | null;
}

export interface Condition {
  id: number;
  target_category_id: number;
  condition_type: ConditionType;
  pattern: string | null;
  scope: Scope;
  initiative_override: Initiative | null;
  test_category_id: number | null;
  test_operator: 'assigned' | 'not_assigned' | null;
  date_field: DateField | null;
  date_category_id: number | null;
  range_start: string | null;
  range_end: string | null;
  range_inside: boolean;
  numeric_category_id: number | null;
  num_min: number | null;
  num_max: number | null;
  num_inside: boolean;
}

export interface Action {
  id: number;
  source_category_id: number;
  action_type: ActionType;
  target_category_id: number | null;
  value_date: string | null;
  value_number: number | null;
}

// System category IDs — stable across all databases
export const SYSTEM_CATEGORIES = {
  MAIN: 1,
  TRASH: 2,
  CIRCULAR_REFERENCE: 3,
  CURRENT_ALARMS: 4,
  PAST_ALARMS: 5,
  ENTRY: 6,
  WHEN: 7,
  DONE: 8,
} as const;

export interface RuleEngine {
  processItem(itemId: number, changes: ChangeEvent[]): Promise<void>;
  batchProcess(itemIds: number[], changes: ChangeEvent[]): Promise<void>;
  evaluateTextCondition(
    text: string,
    pattern: string,
    initiative: Initiative
  ): boolean;
  rebuildDependencyIndex(): Promise<void>;
}
