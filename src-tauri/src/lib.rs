use tauri_plugin_sql::{Migration, MigrationKind};

// Schema is kept in sync with src/engine/schema.sql — keep them identical.
// (In Phase 2 we'll load it from the .sql file at build time via include_str!)
const SCHEMA_V1: &str = include_str!("../../src/engine/schema.sql");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "initial schema",
        sql: SCHEMA_V1,
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:agenda.db", migrations)
                .build(),
        )
        .setup(|_app| Ok(()))
        .invoke_handler(tauri::generate_handler![])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
