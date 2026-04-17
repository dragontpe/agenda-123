-- Agenda 123 — SQLite schema (Phase 0)
-- Source: SPEC.md §4

PRAGMA foreign_keys = ON;

-- Items
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY,
  text        TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 350),
  note        TEXT,
  entry_date  INTEGER,
  when_date   INTEGER,
  done_date   INTEGER,
  created_at  INTEGER DEFAULT (unixepoch()),
  updated_at  INTEGER DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_items_when ON items(when_date);
CREATE INDEX IF NOT EXISTS idx_items_done ON items(done_date);
CREATE INDEX IF NOT EXISTS idx_items_entry ON items(entry_date);

-- Categories (all four types in one table)
CREATE TABLE IF NOT EXISTS categories (
  id               INTEGER PRIMARY KEY,
  name             TEXT NOT NULL,
  short_name       TEXT,
  also_match       TEXT,
  parent_id        INTEGER REFERENCES categories(id) ON DELETE RESTRICT,
  type             TEXT NOT NULL DEFAULT 'standard'
                     CHECK(type IN ('standard','unindexed','numeric','date')),
  match_name       INTEGER NOT NULL DEFAULT 1,
  match_short      INTEGER NOT NULL DEFAULT 1,
  exclusive        INTEGER NOT NULL DEFAULT 0,
  sort_order       INTEGER NOT NULL DEFAULT 0,
  is_system        INTEGER NOT NULL DEFAULT 0,
  apply_conditions TEXT NOT NULL DEFAULT 'auto'
                     CHECK(apply_conditions IN ('auto','on_demand','never')),
  initiative_override TEXT
                     CHECK(initiative_override IN ('exact','partial','minimal') OR initiative_override IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_cat_parent ON categories(parent_id);
CREATE INDEX IF NOT EXISTS idx_cat_name ON categories(name);

-- Assignments
CREATE TABLE IF NOT EXISTS assignments (
  item_id      INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  category_id  INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  explicit     INTEGER NOT NULL DEFAULT 1,
  value_text   TEXT,
  value_number REAL,
  value_date   INTEGER,
  created_at   INTEGER DEFAULT (unixepoch()),
  PRIMARY KEY (item_id, category_id)
);
CREATE INDEX IF NOT EXISTS idx_assign_item ON assignments(item_id);
CREATE INDEX IF NOT EXISTS idx_assign_cat ON assignments(category_id);

-- Conditions (pull rules)
CREATE TABLE IF NOT EXISTS conditions (
  id                  INTEGER PRIMARY KEY,
  target_category_id  INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  condition_type      TEXT NOT NULL
                        CHECK(condition_type IN ('text','assignment','date','numeric')),
  pattern             TEXT,
  scope               TEXT DEFAULT 'item' CHECK(scope IN ('item','note','both')),
  initiative_override TEXT,
  test_category_id    INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  test_operator       TEXT CHECK(test_operator IN ('assigned','not_assigned')),
  date_field          TEXT CHECK(date_field IN ('when','entry','done','custom')),
  date_category_id    INTEGER REFERENCES categories(id),
  range_start         TEXT,
  range_end           TEXT,
  range_inside        INTEGER DEFAULT 1,
  numeric_category_id INTEGER REFERENCES categories(id),
  num_min             REAL,
  num_max             REAL,
  num_inside          INTEGER DEFAULT 1,
  sort_order          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_cond_target ON conditions(target_category_id);
CREATE INDEX IF NOT EXISTS idx_cond_test_cat ON conditions(test_category_id);

-- Actions (push rules)
CREATE TABLE IF NOT EXISTS actions (
  id                  INTEGER PRIMARY KEY,
  source_category_id  INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  action_type         TEXT NOT NULL
                        CHECK(action_type IN ('assign','unassign','set_date',
                                              'clear_date','set_numeric','discard')),
  target_category_id  INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  value_date          TEXT,
  value_number        REAL,
  sort_order          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_action_source ON actions(source_category_id);

-- Views (Phase 0 only uses these for reverse-query tests; full UI is Phase 1+)
CREATE TABLE IF NOT EXISTS views (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  type        TEXT NOT NULL DEFAULT 'standard' CHECK(type IN ('standard','datebook')),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS view_filters (
  id          INTEGER PRIMARY KEY,
  view_id     INTEGER NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  include     INTEGER NOT NULL DEFAULT 1,
  filter_type TEXT NOT NULL DEFAULT 'assignment'
                CHECK(filter_type IN ('assignment','date_range','numeric_range')),
  range_start TEXT,
  range_end   TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_filter_view ON view_filters(view_id);

CREATE TABLE IF NOT EXISTS view_sections (
  id            INTEGER PRIMARY KEY,
  view_id       INTEGER NOT NULL REFERENCES views(id) ON DELETE CASCADE,
  category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  label         TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  sort_items_by TEXT DEFAULT 'entry_date'
);
CREATE INDEX IF NOT EXISTS idx_section_view ON view_sections(view_id);

-- Settings
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Seed system categories (stable IDs).
-- MAIN=1, !Trash!=2, !Circular Reference!=3, !Current Alarms!=4, !Past Alarms!=5,
-- Entry=6, When=7, Done=8
INSERT OR IGNORE INTO categories (id, name, parent_id, type, is_system, match_name, match_short)
VALUES
  (1, 'MAIN',                 NULL, 'standard', 1, 0, 0),
  (2, '!Trash!',               1,   'standard', 1, 0, 0),
  (3, '!Circular Reference!',  1,   'standard', 1, 0, 0),
  (4, '!Current Alarms!',      1,   'standard', 1, 0, 0),
  (5, '!Past Alarms!',         1,   'standard', 1, 0, 0),
  (6, 'Entry',                 1,   'date',     1, 0, 0),
  (7, 'When',                  1,   'date',     1, 0, 0),
  (8, 'Done',                  1,   'date',     1, 0, 0);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('initiative', 'partial'),
  ('authority',  'auto'),
  ('date_format', 'MDY');
