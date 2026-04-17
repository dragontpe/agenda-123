# Agenda 123

> A modern reimagining of Mitch Kapor's **Lotus Agenda** (1988) — the DOS-era
> PIM that solved the category chicken-and-egg problem with a live rule engine.

![Agenda 123 — Priority view](docs/screenshots/priority-view.png)

---

## Why this exists

In 1988 Lotus released Agenda. You typed thoughts in. A declarative rule
program — conditions and actions wired to a category tree — auto-categorized
every item. No folders to pick. No tags to apply. The program watched what
you wrote and filed it.

It was the only PIM to ever really solve *"where does this go?"* — by
refusing to ask. Then Outlook ate the market, the DOS version died, and the
idea basically disappeared.

**Agenda 123** ports that rule engine to a native macOS desktop app.
Keyboard-first. Local-first. Zero cloud. One SQLite file. The aesthetic is
an unapologetic tribute to the original: CGA blue, highlighter yellow,
monospace everywhere, square corners only.

---

## What makes it different

### Auto-categorization by text matching

Type `Call Dave about budget`. Press Enter. The engine matches that against
your category names and synonyms and auto-assigns **Call**, **Dave**, and
**Budget** as *conditional* tags — shown in grey parens.

Edit the item to `Email Dave`. On the next processing pass, the `Call` tag
drops on its own. Conditional assignments are alive; they track the text.

### Reverse query on view entry

When you type into a sectioned view (say, the `Dave` section under the
People view), the engine synthesizes *explicit* assignments from the view
context. The new item gets **\[Dave\]** as an explicit tag (bold blue,
square brackets) — pinned, survives text edits.

One item, two kinds of membership, visually distinct.

### The declarative cascade

- **Conditions** pull items into categories. Attach a condition like
  "item is assigned to Project X" to `High Priority`, and every Project X
  item conditionally joins High Priority.
- **Actions** push from a category when an item enters it. Attach an
  action like "assign Rebecca" to `Project X`, and every new Project X
  item gets Rebecca explicitly. Remove Project X and Rebecca stays; the
  action was a one-time push.
- **Exclusive siblings** auto-drop the old assignment when a new one
  lands. Priority > High/Medium/Low can only hold one at a time.
- **Oscillation detection** flags circular rule definitions into a
  system `!Circular Reference!` category instead of hanging forever.

### Sectioned views with per-section entry

![Agenda 123 — People view grouping items by Dave/Sarah/Other](docs/screenshots/people-view.png)

Views are a filter + sections + columns. Same items, different lenses. The
"People" view above groups items by who they mention — no tagging required,
all inferred from text matching.

---

## Download

**Requires macOS 11 or later.** Universal binary — runs native on both
Apple Silicon and Intel.

- **[Download the latest .dmg →](https://github.com/dragontpe/agenda-123/releases/latest)**

The app is **not notarized**. On first launch macOS Gatekeeper will warn
you. Right-click the app in Finder → *Open* → *Open* again in the dialog,
or go to *System Settings → Privacy & Security → Open Anyway*.

### Install

1. Download the `.dmg` from the releases page
2. Double-click to mount
3. Drag *Agenda 123* into your Applications folder
4. First launch: right-click → Open (Gatekeeper bypass)

---

## Quick tour

On first launch you get a seeded starter set:

- Sample categories: `Call`, `Meet`, `Email`, `Buy`, `Dave`, `Sarah`,
  `Budget`, `Today`, `Tomorrow`, plus exclusive `Priority > High/Medium/Low`
- Four views: `Inbox`, `Calls`, `People`, `Priority`
- Empty item list

Try typing these into the Inbox and watch what happens:

```
Call Dave about budget
Meet Sarah tomorrow about the budget
Phone Dave
Buy fish for dinner
```

Flip to **People** to see the same items re-grouped by who they mention.
Flip to **Priority** to see the section structure (empty until you assign
priorities — click any item, use the picker to set High, then repeat with
Medium to watch exclusive-sibling enforcement).

### Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| `Enter` | Submit the current entry field |
| `Esc`   | Close modals |
| `⌘⇧C`   | Open Category Manager |
| `⌘⇧R`   | Open Reset dialog |
| Click an item | Open the category picker (toggle explicit assignments) |
| `↑ ↓ Enter` in picker | Navigate and toggle |

### Category Manager (`⌘⇧C`)

Full CRUD on the category tree. Name, short name, synonyms (semicolon-
separated in *Also match*), exclusive-children flag, Initiative override.
Each category has inline **Conditions** and **Actions** editors — add a
text match, a profile condition, or an assign/unassign/discard action.

Every save triggers a full re-evaluation pass over every item, so rule
edits ripple through existing data live.

### Reset

`⌘⇧R` opens a dialog with two paths:

- **Reset to sample data** — wipes your data and restores the starter set
- **Start empty** — wipes everything, leaves only system categories

---

## Text-match operators

Category names and the *Also match* field share one grammar:

| Operator | Meaning |
|----------|---------|
| `;`      | OR (synonym separator) — e.g. `Calls;Phone;Telephone` |
| `,`      | AND — requires both tokens: `Call,Dave` |
| `!`      | NOT — e.g. `meeting,!Tom` excludes items with Tom |
| `~`      | Case-sensitive match — `~Agenda` matches `Agenda` not `agenda` |
| `?`      | Single-char wildcard — `198?` matches 1980–1989 |
| `*`      | Multi-char wildcard — `*88` matches anything ending in 88 |
| `( )`    | Phrase match (word order) — `(XYZ Corp)` |

Global **Initiative** tunes how aggressive the match needs to be: `exact`
(100% of words present), `partial` (≥50%, default), `minimal` (≥1 word).
Can be overridden per-category.

---

## Architecture

```
src/engine/          Pure-TypeScript rule engine, no UI deps, async
  adapters/          Pluggable DB backends
    better-sqlite3   Used by vitest (node)
    tauri-sql        Used in production (@tauri-apps/plugin-sql → sqlx)
  text-matcher       Operator grammar + evaluator
  dependency-index   Maps "what changed" → "which categories to re-eval"
  exclusive          Sibling enforcement
  reverse-query      View-context assignment synthesis
src/ui/              React 18 components
src-tauri/           Rust backend + Tauri v2 config
```

The engine is fully separable — it can run under Node for tests
(`better-sqlite3`) or under Tauri's webview against the Rust-side SQLite
(via `tauri-plugin-sql`), using the same code. The `DBAdapter` interface
has two methods (`execute`, `select`) and one schema helper.

SQLite schema is `src/engine/schema.sql`. The Rust side imports it at build
time via `include_str!` and runs it as the initial migration — there's one
source of truth shared between tests and the app.

### Processing model

Every item change enqueues a work list keyed by *what changed* — text,
note, a specific category assignment, a date value. The dep-graph indexes
which categories' rules depend on each of those fields, so the engine only
re-evaluates categories whose inputs actually moved. A bounded oscillation
detector catches circular rule definitions.

See [`lotus-agenda-research/SPEC.md`](https://github.com/dragontpe/agenda-123/blob/main/docs/spec-excerpt.md)
for the full spec (data model, rule engine, UI, phased build plan).

---

## Development

Requires Node 22+, pnpm, and Rust (via rustup). On macOS:

```bash
git clone https://github.com/dragontpe/agenda-123
cd agenda-123
pnpm install
pnpm test           # 24 engine tests
pnpm typecheck
pnpm tauri dev      # launches the desktop app with HMR
pnpm tauri build    # produces .dmg + .app bundle for the host architecture
pnpm tauri build --target universal-apple-darwin   # universal binary
```

The frontend runs on Vite (port **5180** by default, not 5173 — so it
doesn't collide with your other projects).

---

## Status

**v0.1.0 — April 2026.**

What works end-to-end:

- ✅ Auto-categorization via text matching (conditional tags)
- ✅ Reverse query via section entry (explicit tags)
- ✅ Category Manager with inline Conditions/Actions editor
- ✅ Exclusive sibling enforcement
- ✅ Cascade (conditions → actions → explicit assignments)
- ✅ Four seeded sample views (Inbox/Calls/People/Priority)
- ✅ Category picker for re-categorizing existing items
- ✅ Done state, trash, reset (to samples or empty)
- ✅ Splash screen with "press any key" dismiss
- ✅ 24 unit/integration tests, dep-graph engine

Explicit non-goals for v1:

- ❌ Macro language (.MAC from the original)
- ❌ .DEF import parser DSL
- ❌ Multi-user / cloud sync
- ❌ Mobile
- ❌ Print subsystem
- ❌ Date parsing (`next Tuesday` / `in 2 weeks` — planned for v0.2)
- ❌ Numeric conditions (planned for v0.2)
- ❌ Datebook view (planned for v0.2)

---

## Credits

- **Mitch Kapor** — designed the original Lotus Agenda in 1988. Everything
  good about this app is his idea.
- **Bob Newell** — maintains the most accessible Agenda archive at
  [bobnewell.net/agenda](https://www.bobnewell.net/agenda.html), including
  an HTML export of the in-app help.
- **Tavis Ormandy** — wrote the practical
  [Agenda user's guide](https://lock.cmpxchg8b.com/lotusagenda.html) and
  the [stfjson converter](https://github.com/taviso/stfjson) which decodes
  Agenda's STF interchange format.
- The app icon and splash screen were generated with Google's
  **Gemini 3.1 Flash Image (Nano Banana 2)**.

---

## License

[MIT](LICENSE). Do whatever you want. If you ship a successful app based
on this, I'd love to know — reach out via GitHub issues.
