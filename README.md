# Agenda 123

A modern Lotus Agenda. Rule-driven item organizer, keyboard-first, local-first.

## Status

**Phase 1a** — rule engine green (24/24 tests), Tauri v2 + Vite + React scaffolded, `tauri-plugin-sql` wired via async `DBAdapter`. No UI yet beyond a bootstrap window.

## Spec

See `~/Desktop/lotus-agenda-research/SPEC.md`.

## Dev

Engine + frontend (no Tauri window — for fast test loops):

```bash
pnpm install
pnpm test           # run all tests once (24 pass)
pnpm test:watch     # watch mode
pnpm typecheck
pnpm dev            # Vite dev server at http://localhost:5173
pnpm build          # Vite production build to dist/
```

Tauri (full desktop app — requires Rust toolchain):

```bash
pnpm tauri dev      # launches the desktop window + Rust backend
pnpm tauri build    # produces a .dmg (needs real icons first)
```

## Layout

```
src/engine/          Rule engine — pure TypeScript, no UI deps
  adapters/          Pluggable DB backends
    better-sqlite3   Node test harness (used by vitest)
    tauri-sql        Production (tauri-plugin-sql)
src/ui/              React components
src-tauri/           Rust backend + Tauri config
```

## Icons

`src-tauri/icons/` currently holds solid-color placeholder PNGs. Replace with
real artwork before shipping a bundle (`.icns` and `.ico` also required for
`tauri build`).

## Phase gate

No Tauri UI work happens until all engine tests pass. Currently: 24/24.
