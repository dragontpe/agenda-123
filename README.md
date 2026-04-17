# Agenda 123

A modern Lotus Agenda. Rule-driven item organizer, keyboard-first, local-first.

## Status

Phase 0 — standalone rule engine, no UI. Tests before implementation.

## Spec

See `~/Desktop/lotus-agenda-research/SPEC.md`.

## Dev

```bash
pnpm install
pnpm test           # run all tests once
pnpm test:watch     # watch mode
pnpm typecheck
```

## Phase 0 gate

All 20 tests in `src/engine/engine.test.ts` must pass before touching Tauri.
