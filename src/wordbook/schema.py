"""Shared SQLite schema definitions for WordBook."""

import sqlite3

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS words (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    head_word TEXT NOT NULL UNIQUE,
    head_word_lower TEXT NOT NULL UNIQUE,
    us_phone TEXT NOT NULL DEFAULT '',
    uk_phone TEXT NOT NULL DEFAULT '',
    trans_json TEXT NOT NULL DEFAULT '[]',
    sentences_json TEXT NOT NULL DEFAULT '[]',
    phrases_json TEXT NOT NULL DEFAULT '[]',
    synonyms_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_words_lower ON words(head_word_lower);

CREATE TABLE IF NOT EXISTS word_books (
    word_id INTEGER NOT NULL,
    book_code TEXT NOT NULL,
    word_rank INTEGER NOT NULL,
    PRIMARY KEY (word_id, book_code),
    FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_word_books_book_rank ON word_books(book_code, word_rank);

CREATE TABLE IF NOT EXISTS word_progress (
    word_id INTEGER PRIMARY KEY,
    is_mastered INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    mastered_at TEXT,
    favorited_at TEXT,
    FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_progress_mastered ON word_progress(is_mastered);
CREATE INDEX IF NOT EXISTS idx_progress_favorite ON word_progress(is_favorite);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS word_clusters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cluster_type TEXT NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    word_count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clusters_type_count ON word_clusters(cluster_type, word_count DESC, title);

CREATE TABLE IF NOT EXISTS word_cluster_members (
    cluster_id INTEGER NOT NULL,
    word_id INTEGER NOT NULL,
    PRIMARY KEY (cluster_id, word_id),
    FOREIGN KEY (cluster_id) REFERENCES word_clusters(id) ON DELETE CASCADE,
    FOREIGN KEY (word_id) REFERENCES words(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cluster_members_word ON word_cluster_members(word_id);
"""

DEFAULT_SETTINGS = {
    "show_chinese": "1",
    "last_book": "ALL",
    "order_mode": "seq",
}


def init_schema(conn: sqlite3.Connection) -> None:
    """Create all tables and seed default settings if missing."""
    conn.executescript(SCHEMA_SQL)
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
            (key, value),
        )
    conn.commit()
