"""Shared SQLite schema definitions for WordBook."""

import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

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

CREATE TABLE IF NOT EXISTS deferred_words (
    word_id INTEGER NOT NULL UNIQUE REFERENCES words(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS study_queue (
    book_code TEXT NOT NULL,
    word_key TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (book_code, word_key),
    UNIQUE (book_code, position)
);

CREATE TABLE IF NOT EXISTS study_sessions (
    book_code TEXT NOT NULL,
    order_mode TEXT NOT NULL,
    letter TEXT NOT NULL,
    relation_filter TEXT NOT NULL,
    study_mode TEXT NOT NULL,
    word_key TEXT,
    word_index INTEGER NOT NULL,
    scroll_top INTEGER NOT NULL,
    list_limit INTEGER NOT NULL,
    PRIMARY KEY (book_code, order_mode, letter, relation_filter)
);

CREATE TABLE IF NOT EXISTS word_notes (
    word_key TEXT PRIMARY KEY,
    note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 120)
);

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

CREATE VIEW IF NOT EXISTS study_members AS
SELECT m.cluster_id, m.word_id, w.head_word
FROM word_cluster_members m JOIN words w ON w.id = m.word_id
WHERE NOT EXISTS (SELECT 1 FROM deferred_words d WHERE d.word_id = m.word_id);
"""

DEFAULT_SETTINGS = {
    "show_chinese": "1",
    "last_book": "ALL",
    "order_mode": "seq",
}


def init_schema(conn: sqlite3.Connection) -> None:
    """Create all tables and seed default settings if missing."""
    # Only upgrade existing user databases after a verified SQLite snapshot.
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    needs_resume = not {"study_sessions", "study_queue"} <= tables
    if "words" in tables and (needs_resume or not {"deferred_words", "word_notes"} <= tables):
        filename = conn.execute("PRAGMA database_list").fetchone()[2]
        if filename:
            db = Path(filename)
            folder = db.parent / "backups"
            folder.mkdir(exist_ok=True)
            upgrade = "resume" if needs_resume else ("defer" if "deferred_words" not in tables else "notes")
            target = folder / f"{db.stem}-before-{upgrade}-{datetime.now():%Y%m%d-%H%M%S-%f}.db"
            with closing(sqlite3.connect(target)) as backup:
                conn.backup(backup)
                if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise sqlite3.DatabaseError("词库备份校验失败，未升级")
    conn.executescript(SCHEMA_SQL)
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
            (key, value),
        )
    conn.commit()
