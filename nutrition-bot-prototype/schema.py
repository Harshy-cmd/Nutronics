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
    """Create or open the canonical SQLite database and initialize schema."""
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA_SQL)
    conn.commit()
    return conn
