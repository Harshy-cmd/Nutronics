"""Canonical SQLite schema for the Nutronics nutrition chatbot prototype."""

import sqlite3
from pathlib import Path

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS foods (
    food_id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    license TEXT NOT NULL,
    region TEXT NOT NULL,
    name TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    diet_type TEXT,
    preparation_state TEXT NOT NULL DEFAULT 'prepared_dish',
    is_plain_ingredient INTEGER NOT NULL DEFAULT 0,
    provenance TEXT NOT NULL DEFAULT 'other',
    license_note TEXT,
    data_quality_flag TEXT,
    serving_label TEXT,
    serving_g REAL,
    calories_kcal REAL,
    protein_g REAL,
    carbs_g REAL,
    fat_g REAL,
    fiber_g REAL,
    sugar_g REAL,
    sodium_mg REAL,
    potassium_mg REAL,
    phosphorus_mg REAL,
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    allergens_json TEXT NOT NULL DEFAULT '[]',
    traces_json TEXT NOT NULL DEFAULT '[]',
    allergen_status TEXT NOT NULL DEFAULT 'unverified',
    raw_meta_json TEXT NOT NULL DEFAULT '{}'
);

CREATE VIRTUAL TABLE IF NOT EXISTS foods_fts USING fts5(
    food_id UNINDEXED,
    name,
    aliases_text,
    ingredients_text,
    tokenize='porter unicode61'
);
"""


def init_db(db_path: str | Path) -> sqlite3.Connection:
    """Create or open the canonical SQLite database, initialize schema, and migrate new columns."""
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA_SQL)

    cols = {r[1] for r in conn.execute("PRAGMA table_info(foods)").fetchall()}
    if "preparation_state" not in cols:
        conn.execute("ALTER TABLE foods ADD COLUMN preparation_state TEXT NOT NULL DEFAULT 'prepared_dish'")
    if "is_plain_ingredient" not in cols:
        conn.execute("ALTER TABLE foods ADD COLUMN is_plain_ingredient INTEGER NOT NULL DEFAULT 0")
    if "provenance" not in cols:
        conn.execute("ALTER TABLE foods ADD COLUMN provenance TEXT NOT NULL DEFAULT 'other'")
    if "license_note" not in cols:
        conn.execute("ALTER TABLE foods ADD COLUMN license_note TEXT")
    if "data_quality_flag" not in cols:
        conn.execute("ALTER TABLE foods ADD COLUMN data_quality_flag TEXT")
    conn.commit()
    return conn
