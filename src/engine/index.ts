// Agenda 123 — rule engine entry point
// Source: SPEC.md §3.4 Processing Engine, §Start Here

import type { DB } from './db.js';
import { evaluateTextMatch } from './text-matcher.js';
import type {
  ChangeEvent,
  EngineConfig,
  Initiative,
  RuleEngine,
} from './types.js';

const NOT_IMPLEMENTED = 'engine: not yet implemented';

export function createEngine(db: DB, config: EngineConfig): RuleEngine {
  void db;
  void config;

  return {
    async processItem(_itemId: number, _changes: ChangeEvent[]): Promise<void> {
      throw new Error(NOT_IMPLEMENTED);
    },

    async batchProcess(
      _itemIds: number[],
      _changes: ChangeEvent[]
    ): Promise<void> {
      throw new Error(NOT_IMPLEMENTED);
    },

    evaluateTextCondition(
      text: string,
      pattern: string,
      initiative: Initiative
    ): boolean {
      return evaluateTextMatch(text, pattern, initiative);
    },

    async rebuildDependencyIndex(): Promise<void> {
      throw new Error(NOT_IMPLEMENTED);
    },
  };
}

export type { RuleEngine, EngineConfig, ChangeEvent, Initiative } from './types.js';
