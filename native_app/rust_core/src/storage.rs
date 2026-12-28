use rusqlite::{params, Connection};
use std::path::Path;
use crate::models::{NotebookDocument, StylusSettings, ThemeId};

pub struct LocalStore {
    conn: Connection,
}

impl LocalStore {
    pub fn open<P: AsRef<Path>>(db_path: P) -> Result<Self, String> {
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            CREATE TABLE IF NOT EXISTS notebooks (
                id TEXT PRIMARY KEY,
                updated_at INTEGER NOT NULL,
                payload_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS preferences (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS recovery_snapshots (
                notebook_id TEXT PRIMARY KEY,
                saved_at INTEGER NOT NULL,
                payload_json TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;
        Ok(Self { conn })
    }

    pub fn list_notebooks(&self) -> Result<Vec<NotebookDocument>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT payload_json FROM notebooks ORDER BY updated_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for row in rows {
            let json_str = row.map_err(|e| e.to_string())?;
            if let Ok(nb) = serde_json::from_str::<NotebookDocument>(&json_str) {
                list.push(nb);
            }
        }
        Ok(list)
    }

    pub fn upsert_notebook(&self, nb: &NotebookDocument) -> Result<(), String> {
        let payload = serde_json::to_string(nb).map_err(|e| e.to_string())?;
        self.conn
            .execute(
                "INSERT INTO notebooks (id, updated_at, payload_json)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, payload_json = excluded.payload_json",
                params![nb.id, nb.updated_at as i64, payload],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_notebook(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM notebooks WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        self.conn
            .execute("DELETE FROM recovery_snapshots WHERE notebook_id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn save_preferences(&self, theme: ThemeId, stylus: &StylusSettings) -> Result<(), String> {
        let theme_json = serde_json::to_string(&theme).map_err(|e| e.to_string())?;
        let stylus_json = serde_json::to_string(stylus).map_err(|e| e.to_string())?;
        self.conn
            .execute(
                "INSERT INTO preferences (key, value_json) VALUES ('theme', ?1)
                 ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
                params![theme_json],
            )
            .map_err(|e| e.to_string())?;
        self.conn
            .execute(
                "INSERT INTO preferences (key, value_json) VALUES ('stylus', ?1)
                 ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
                params![stylus_json],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn load_preferences(&self) -> (ThemeId, StylusSettings) {
        let theme = self
            .conn
            .query_row(
                "SELECT value_json FROM preferences WHERE key = 'theme'",
                [],
                |row| row.get::<_, String>(0),
            )
            .ok()
            .and_then(|s| serde_json::from_str::<ThemeId>(&s).ok())
            .unwrap_or(ThemeId::System);

        let stylus = self
            .conn
            .query_row(
                "SELECT value_json FROM preferences WHERE key = 'stylus'",
                [],
                |row| row.get::<_, String>(0),
            )
            .ok()
            .and_then(|s| serde_json::from_str::<StylusSettings>(&s).ok())
            .unwrap_or_default();

        (theme, stylus)
    }
}
