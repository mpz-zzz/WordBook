"""SQLite data access layer for WordBook."""

from __future__ import annotations

import json
import random
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from string import ascii_uppercase
from typing import Any

from wordbook.schema import init_schema
from wordbook.glossary import Glossary

VALID_BOOKS = ("ALL", "CET4", "CET6", "KaoYan", "IELTS", "TOEFL", "GRE", "Reading")
VALID_SCOPES = ("study", "favorite", "mastered", "deferred", "all")
VALID_CLUSTER_TYPES = ("root", "syno", "confusable")
VALID_RELATION_FILTERS = ("ALL", "root", "syno", "confusable")


# Rebuild the preview only for groups whose membership changed.
_CLUSTER_FIELDS = """
    c.id, c.cluster_type,
    COALESCE(MAX(CASE WHEN m.head_word = c.title THEN c.title END), MIN(m.head_word)) AS visible_title,
    CASE WHEN COUNT(*) = c.word_count THEN c.subtitle
         ELSE GROUP_CONCAT(m.head_word, ' · ') END AS visible_subtitle,
    COUNT(*) AS word_count,
    SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 THEN 1 ELSE 0 END) AS remaining_count,
    SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 1 THEN 1 ELSE 0 END) AS mastered_count
"""


def _selection(value: str, choices: tuple[str, ...]) -> str:
    """Keep legacy single keys and use one stable key per combination."""
    if value == "ALL":
        return value
    selected = set(value.split(","))
    if not selected.issubset(choices):
        raise ValueError(f"Invalid selection: {value}")
    return ",".join(item for item in choices if item in selected)


def _books(value: str) -> str:
    return _selection(value, VALID_BOOKS[1:])


def _letters(value: str) -> str:
    return _selection((value or "ALL").strip().upper(), tuple(ascii_uppercase))


def _in_selection(value: str, params: list[Any]) -> str:
    items = value.split(",")
    params.extend(items)
    return "IN (" + ",".join("?" for _ in items) + ")"


def _word_range(book: str, letter: str, params: list[Any]) -> list[str]:
    # EXISTS avoids duplicating a word and keeps all its original book tags.
    conditions = []
    if book != "ALL":
        conditions.append(
            "EXISTS (SELECT 1 FROM word_books b WHERE b.word_id = w.id "
            f"AND b.book_code {_in_selection(book, params)})"
        )
    if letter != "ALL":
        conditions.append(f"substr(w.head_word_lower, 1, 1) {_in_selection(letter.lower(), params)}")
    return conditions


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _row_to_word(row: sqlite3.Row) -> dict[str, Any]:
    books_raw = row["books_csv"] or ""
    books = sorted(set(b for b in books_raw.split(",") if b))
    return {
        "id": int(row["id"]),
        "head_word": row["head_word"],
        "us_phone": row["us_phone"] or "",
        "uk_phone": row["uk_phone"] or "",
        "trans": json.loads(row["trans_json"]),
        "sentences": json.loads(row["sentences_json"]),
        "phrases": json.loads(row["phrases_json"]),
        "synonyms": json.loads(row["synonyms_json"]),
        "books": books,
        "is_deferred": bool(row["is_deferred"]),
        "is_mastered": bool(row["is_mastered"]),
        "is_favorite": bool(row["is_favorite"]),
        "mastered_at": row["mastered_at"],
        "favorited_at": row["favorited_at"],
    }


class VocabDB:
    """Thread-safe SQLite repository for words, progress, and settings."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path)
        if not self.db_path.exists():
            raise FileNotFoundError(f"词库数据库不存在: {self.db_path}")
        with self._connect() as conn:
            init_schema(conn)
            words = [r[0] for r in conn.execute("SELECT head_word_lower FROM words")]
        self.glossary = Glossary(self.db_path.parent, words)

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        # Use a snapshot for each query. A newly imported batch takes effect on the next connection.
        search = getattr(self, "glossary", None)
        conn.create_function("wb_gloss", 1, (search.search if search else {}).get)
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def glossary_catalog(self):
        with self._connect() as conn:
            rows = conn.execute("""
                SELECT w.head_word_lower, GROUP_CONCAT(wb.book_code)
                FROM words w LEFT JOIN word_books wb ON wb.word_id = w.id
                GROUP BY w.id ORDER BY w.head_word_lower
            """)
            return [[word, books or ""] for word, books in rows]

    def get_stats(self, book_code: str = "ALL") -> dict[str, int]:
        """Return total, remaining, mastered, and favorite word counts."""
        params: list[Any] = []
        conditions = _word_range(_books(book_code), "ALL", params)
        where_book = "WHERE " + " AND ".join(conditions) if conditions else ""

        sql = f"""
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 AND d.word_id IS NULL THEN 1 ELSE 0 END) AS remaining,
                COUNT(d.word_id) AS deferred,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 1 THEN 1 ELSE 0 END) AS mastered,
                SUM(CASE WHEN COALESCE(p.is_favorite, 0) = 1 THEN 1 ELSE 0 END) AS favorite
            FROM words w
            LEFT JOIN word_progress p ON p.word_id = w.id
            LEFT JOIN deferred_words d ON d.word_id = w.id
            {where_book}
        """
        with self._connect() as conn:
            row = conn.execute(sql, params).fetchone()
        return {
            "total": int(row["total"] or 0),
            "remaining": int(row["remaining"] or 0),
            "deferred": int(row["deferred"]),
            "mastered": int(row["mastered"] or 0),
            "favorite": int(row["favorite"] or 0),
        }

    def get_study_words(
        self,
        book_code: str = "ALL",
        order_mode: str = "seq",
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        """Return unmastered words for the study view."""
        return self.open_study(book_code, order_mode, letter, relation_filter)["words"]

    @staticmethod
    def _study_order(conn, book, order, shuffle):
        # Key the complete queue by spelling, including words temporarily marked mastered.
        if book == "ALL":
            rows = conn.execute("SELECT head_word_lower FROM words ORDER BY id")
        else:
            params = []
            rows = conn.execute(
                "SELECT w.head_word_lower FROM words w JOIN word_books b ON w.id=b.word_id "
                f"WHERE b.book_code {_in_selection(book, params)} "
                "GROUP BY w.id ORDER BY MIN(b.word_rank), w.id", params
            )
        keys = [r[0] for r in rows]
        if order == "seq":
            return keys

        old = [r[0] for r in conn.execute(
            "SELECT word_key FROM study_queue WHERE book_code=? ORDER BY position", (book,)
        )]
        if shuffle or not old:
            random.shuffle(keys)
            if len(keys) > 1 and keys == old:
                keys.append(keys.pop(0))
            if shuffle:
                conn.execute("DELETE FROM study_sessions WHERE book_code=? AND order_mode='random'", (book,))
        else:
            known, current = set(old), set(keys)
            if known == current:
                return old
            additions = [key for key in keys if key not in known]
            random.shuffle(additions)
            keys = [key for key in old if key in current] + additions
        conn.execute("DELETE FROM study_queue WHERE book_code=?", (book,))
        conn.executemany("INSERT INTO study_queue(book_code,word_key,position) VALUES(?,?,?)",
                         ((book, key, pos) for pos, key in enumerate(keys)))
        return keys

    def open_study(self, book, order=None, letter=None, relation_filter=None,
                   shuffle=False, resume=True):
        """Load the last context of a book or a particular filtered deck."""
        book = _books(book)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            last = conn.execute(
                "SELECT * FROM study_sessions WHERE book_code=? ORDER BY rowid DESC LIMIT 1",
                (book,),
            ).fetchone()
            if order is None:
                legacy = conn.execute("SELECT value FROM settings WHERE key='order_mode'").fetchone()
                order = last["order_mode"] if last else ("random" if legacy and legacy[0] == "random" else "seq")
            if order not in ("seq", "random") or (shuffle and order != "random"):
                raise ValueError("Invalid order")
            if letter is None:
                letter = last["letter"] if resume and last else "ALL"
            letter = _letters(letter)
            if relation_filter is None:
                relation_filter = last["relation_filter"] if resume and last else "ALL"
            if relation_filter not in VALID_RELATION_FILTERS:
                raise ValueError("Invalid filter")
            keys = self._study_order(conn, book, order, shuffle)
            saved = conn.execute(
                "SELECT * FROM study_sessions WHERE book_code=? AND order_mode=? "
                "AND letter=? AND relation_filter=?", (book, order, letter, relation_filter)
            ).fetchone() if resume else None

        words = self._query_words("study", book, "", letter=letter, relation_filter=relation_filter)
        positions = {key: i for i, key in enumerate(keys)}
        def rank(word):
            return positions.get(word["head_word"].lower(), len(keys))

        if order == "random":
            words.sort(key=rank)
        idx = 0
        if saved and words:
            target = positions.get(saved["word_key"])
            if target is None:
                idx = min(saved["word_index"], len(words) - 1)
            else:
                # If another view marked this word, continue with its successor.
                idx = next((i for i, word in enumerate(words) if rank(word) >= target), 0)
        return {
            "words": words, "index": idx, "order": order, "letter": letter,
            "relation": relation_filter,
            "mode": last["study_mode"] if resume and last else "card",
            "scroll": saved["scroll_top"] if saved else 0,
            "limit": saved["list_limit"] if saved else 80,
        }

    def save_study(self, book, order, letter, relation_filter, mode, word, index, scroll, limit):
        book, letter = _books(book), _letters(letter)
        if (order not in ("seq", "random")
                or relation_filter not in VALID_RELATION_FILTERS
                or mode not in ("card", "list")):
            raise ValueError("Invalid study context")
        with self._connect() as conn:
            # REPLACE gives the most recently visited context the newest rowid.
            conn.execute(
                "INSERT OR REPLACE INTO study_sessions "
                "(book_code,order_mode,letter,relation_filter,study_mode,word_key,word_index,scroll_top,list_limit) "
                "VALUES (?,?,?,?,?,?,?,?,?)",
                (book, order, letter, relation_filter, mode, word.lower() if word else None,
                 max(0, int(index)), max(0, int(scroll)), max(80, int(limit))),
            )
            conn.execute("UPDATE settings SET value=? WHERE key='last_book'", (book,))

    def list_words(
        self,
        scope: str = "all",
        book_code: str = "ALL",
        query: str = "",
        limit: int | None = None,
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        """Query words by scope (study/favorite/mastered/deferred/all), book, and keyword."""
        return self._query_words(
            scope=scope,
            book_code=book_code,
            query=query,
            limit=limit,
            letter=letter,
            relation_filter=relation_filter,
        )

    def lookup_card(self, spelling: str) -> dict[str, Any] | None:
        """Match a book headword even if it is hidden from the current study queue."""
        rows = self._query_words("all", "ALL", "", exact=spelling.lower())
        if rows and set(rows[0]["books"]).intersection(VALID_BOOKS[1:]):
            return rows[0]
        return None

    def _query_words(
        self,
        scope: str,
        book_code: str,
        query: str,
        limit: int | None = None,
        letter: str = "ALL",
        relation_filter: str = "ALL",
        exact: str | None = None,
    ) -> list[dict[str, Any]]:
        if scope not in VALID_SCOPES:
            raise ValueError(f"Invalid scope: {scope}")
        book_code, letter = _books(book_code), _letters(letter)
        if relation_filter not in VALID_RELATION_FILTERS:
            raise ValueError(f"Invalid relation_filter: {relation_filter}")

        conditions: list[str] = []
        params: list[Any] = []

        if scope == "study":
            conditions.append("COALESCE(p.is_mastered, 0) = 0 AND d.word_id IS NULL")
        elif scope == "deferred":
            conditions.append("d.word_id IS NOT NULL")
        elif scope == "mastered":
            conditions.append("COALESCE(p.is_mastered, 0) = 1")
        elif scope == "favorite":
            conditions.append("COALESCE(p.is_favorite, 0) = 1")

        conditions.extend(_word_range(book_code, letter, params))

        if relation_filter != "ALL" and scope == "study":
            conditions.append(
                """
                EXISTS (
                    SELECT 1 FROM study_members m_rf
                    JOIN word_clusters c_rf ON c_rf.id = m_rf.cluster_id
                    WHERE m_rf.word_id = w.id AND c_rf.cluster_type = ?
                    AND EXISTS (SELECT 1 FROM study_members other
                                WHERE other.cluster_id = m_rf.cluster_id AND other.word_id != w.id)
                )
                """
            )
            params.append(relation_filter)
        elif relation_filter != "ALL":
            conditions.append(
                """
                EXISTS (
                    SELECT 1 FROM word_cluster_members m_rf
                    JOIN word_clusters c_rf ON c_rf.id = m_rf.cluster_id
                    WHERE m_rf.word_id = w.id AND c_rf.cluster_type = ?
                )
                """
            )
            params.append(relation_filter)

        if exact is not None:
            conditions.append("w.head_word_lower = ?")
            params.append(exact)
        q = query.strip().lower()
        if q:
            conditions.append("(w.head_word_lower LIKE ? OR w.trans_json LIKE ? OR wb_gloss(w.head_word_lower) LIKE ?)")
            like = f"%{q}%"
            params.extend([like, like, like])

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

        if scope == "deferred":
            order_clause = "ORDER BY d.rowid DESC"
        elif scope == "favorite":
            order_clause = "ORDER BY p.favorited_at DESC, MIN(wb.word_rank), w.id"
        elif scope == "mastered":
            order_clause = "ORDER BY p.mastered_at DESC, MIN(wb.word_rank), w.id"
        elif book_code != "ALL":
            order_clause = (
                f"ORDER BY MIN(CASE WHEN wb.book_code {_in_selection(book_code, params)} "
                "THEN wb.word_rank END), w.id"
            )
        else:
            order_clause = "ORDER BY w.id"

        limit_clause = ""
        if limit is not None and limit > 0:
            limit_clause = "LIMIT ?"
            params.append(limit)

        sql = f"""
            SELECT
                w.id,
                w.head_word,
                w.us_phone,
                w.uk_phone,
                w.trans_json,
                w.sentences_json,
                w.phrases_json,
                w.synonyms_json,
                d.word_id IS NOT NULL AS is_deferred,
                COALESCE(p.is_mastered, 0) AS is_mastered,
                COALESCE(p.is_favorite, 0) AS is_favorite,
                p.mastered_at,
                p.favorited_at,
                GROUP_CONCAT(wb.book_code) AS books_csv
            FROM words w
            LEFT JOIN word_progress p ON p.word_id = w.id
            LEFT JOIN deferred_words d ON d.word_id = w.id
            LEFT JOIN word_books wb ON wb.word_id = w.id
            {where_clause}
            GROUP BY w.id
            {order_clause}
            {limit_clause}
        """

        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_row_to_word(r) for r in rows]

    def set_deferred(self, word_id: int, deferred: bool) -> dict[str, Any]:
        """Pause a word in all books without changing progress or queue positions."""
        with self._connect() as conn:
            if deferred:
                conn.execute("INSERT OR IGNORE INTO deferred_words(word_id) VALUES (?)", (word_id,))
            else:
                conn.execute("DELETE FROM deferred_words WHERE word_id = ?", (word_id,))
        return {"word_id": word_id, "is_deferred": deferred}

    def set_mastered(self, word_id: int, mastered: bool) -> dict[str, Any]:
        """Mark or unmark a word as mastered."""
        val = 1 if mastered else 0
        ts = _now_iso() if mastered else None
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO word_progress (word_id, is_mastered, mastered_at)
                VALUES (?, ?, ?)
                ON CONFLICT(word_id) DO UPDATE SET
                    is_mastered = excluded.is_mastered,
                    mastered_at = excluded.mastered_at
                """,
                (word_id, val, ts),
            )
            conn.commit()
        return {"word_id": word_id, "is_mastered": bool(val)}

    def set_favorite(self, word_id: int, favorite: bool) -> dict[str, Any]:
        """Mark or unmark a word as favorite."""
        val = 1 if favorite else 0
        ts = _now_iso() if favorite else None
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO word_progress (word_id, is_favorite, favorited_at)
                VALUES (?, ?, ?)
                ON CONFLICT(word_id) DO UPDATE SET
                    is_favorite = excluded.is_favorite,
                    favorited_at = excluded.favorited_at
                """,
                (word_id, val, ts),
            )
            conn.commit()
        return {"word_id": word_id, "is_favorite": bool(val)}

    def word_notes(self) -> dict[str, str]:
        with self._connect() as conn:
            return dict(conn.execute("SELECT word_key, note FROM word_notes"))

    def save_word_note(self, word: str, note: str) -> str:
        # A spelling can occur in several books or only in the offline dictionary.
        key = " ".join(word.split()).replace("’", "'").lower()
        note = note.strip()
        if not key or len(key) > 200 or len(note) > 120:
            raise ValueError("请选择单词，笔记最多 120 字")
        with self._connect() as conn:
            if note:
                conn.execute("INSERT INTO word_notes(word_key, note) VALUES(?, ?) "
                             "ON CONFLICT(word_key) DO UPDATE SET note=excluded.note", (key, note))
            else:
                conn.execute("DELETE FROM word_notes WHERE word_key=?", (key,))
        return note

    def get_settings(self) -> dict[str, str]:
        """Return all persisted user settings."""
        with self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        return {row["key"]: row["value"] for row in rows}

    def update_setting(self, key: str, value: str) -> dict[str, str]:
        """Persist a single user setting."""
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (key, str(value)),
            )
            conn.commit()
        return self.get_settings()

    def get_clusters(
        self,
        cluster_type: str = "root",
        book_code: str = "ALL",
        letter: str = "ALL",
        query: str = "",
        min_count: int = 2,
        hide_completed: bool = False,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        """List associated word clusters ordered by word_count descending."""
        if cluster_type not in VALID_CLUSTER_TYPES:
            raise ValueError(f"Invalid cluster_type: {cluster_type}")
        book_code, letter = _books(book_code), _letters(letter)

        conditions = ["c.cluster_type = ?"]
        params: list[Any] = [cluster_type]

        # One member must match both dimensions. Keep the rest of its group for comparison.
        matches = _word_range(book_code, letter, params)
        if matches:
            conditions.append(
                "EXISTS (SELECT 1 FROM study_members m2 JOIN words w ON w.id = m2.word_id "
                "WHERE m2.cluster_id = c.id AND " + " AND ".join(matches) + ")"
            )

        having = ["COUNT(*) >= ?"]
        params.append(max(2, int(min_count)))
        q = query.strip().lower()
        if q:
            having.append(
                """(LOWER(visible_title) LIKE ? OR LOWER(visible_subtitle) LIKE ? OR EXISTS (
                    SELECT 1 FROM study_members m4 JOIN words w4 ON w4.id = m4.word_id
                    WHERE m4.cluster_id = c.id
                      AND (w4.head_word_lower LIKE ? OR w4.trans_json LIKE ? OR wb_gloss(w4.head_word_lower) LIKE ?)
                ))"""
            )
            params.extend([f"%{q}%"] * 5)
        if hide_completed:
            having.append("remaining_count > 0")
        limit_clause = f"LIMIT {int(limit)}" if limit and limit > 0 else ""

        sql = f"""
            SELECT {_CLUSTER_FIELDS}
            FROM word_clusters c
            JOIN study_members m ON m.cluster_id = c.id
            LEFT JOIN word_progress p ON p.word_id = m.word_id
            WHERE {' AND '.join(conditions)}
            GROUP BY c.id
            HAVING {' AND '.join(having)}
            ORDER BY word_count DESC, LOWER(visible_title) ASC
            {limit_clause}
        """
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "id": int(r["id"]),
                "cluster_type": r["cluster_type"],
                "title": r["visible_title"],
                "subtitle": r["visible_subtitle"],
                "word_count": int(r["word_count"]),
                "remaining_count": int(r["remaining_count"] or 0),
                "mastered_count": int(r["mastered_count"] or 0),
            }
            for r in rows
        ]

    def get_cluster_detail(self, cluster_id: int) -> dict[str, Any]:
        """Return cluster metadata and full member word records."""
        with self._connect() as conn:
            c_row = conn.execute(
                f"""
                SELECT {_CLUSTER_FIELDS}
                FROM word_clusters c
                JOIN study_members m ON m.cluster_id = c.id
                LEFT JOIN word_progress p ON p.word_id = m.word_id
                WHERE c.id = ?
                GROUP BY c.id
                """,
                (int(cluster_id),),
            ).fetchone()
            if not c_row:
                raise KeyError(f"Cluster not found: {cluster_id}")

            word_rows = conn.execute(
                """
                SELECT
                    w.id,
                    w.head_word,
                    w.us_phone,
                    w.uk_phone,
                    w.trans_json,
                    w.sentences_json,
                    w.phrases_json,
                    w.synonyms_json,
                    0 AS is_deferred,
                    COALESCE(p.is_mastered, 0) AS is_mastered,
                    COALESCE(p.is_favorite, 0) AS is_favorite,
                    p.mastered_at,
                    p.favorited_at,
                    GROUP_CONCAT(wb.book_code) AS books_csv
                FROM study_members m
                JOIN words w ON w.id = m.word_id
                LEFT JOIN word_progress p ON p.word_id = w.id
                LEFT JOIN word_books wb ON wb.word_id = w.id
                WHERE m.cluster_id = ?
                GROUP BY w.id
                ORDER BY w.head_word_lower ASC
                """,
                (int(cluster_id),),
            ).fetchall()

        return {
            "cluster": {
                "id": int(c_row["id"]),
                "cluster_type": c_row["cluster_type"],
                "title": c_row["visible_title"],
                "subtitle": c_row["visible_subtitle"],
                "word_count": int(c_row["word_count"]),
                "remaining_count": int(c_row["remaining_count"] or 0),
                "mastered_count": int(c_row["mastered_count"] or 0),
            },
            "words": [_row_to_word(r) for r in word_rows],
        }

    def card_relations(self, changed_word: int | None = None) -> list[tuple]:
        """Compact card index. Membership is fixed, but deferring changes the visible title and count."""
        where = ""
        params = ()
        if changed_word is not None:
            where = "WHERE c.id IN (SELECT cluster_id FROM word_cluster_members WHERE word_id = ?)"
            params = (changed_word,)
        # Keep even singleton and empty groups so undo can restore them without rebuilding the index.
        sql = f"""
            SELECT c.id, c.cluster_type,
                   COALESCE(MAX(CASE WHEN w.head_word = c.title THEN c.title END), MIN(w.head_word)),
                   COUNT(w.id), GROUP_CONCAT(m.word_id)
            FROM word_clusters c
            JOIN word_cluster_members m ON m.cluster_id = c.id
            LEFT JOIN deferred_words d ON d.word_id = m.word_id
            LEFT JOIN words w ON w.id = m.word_id AND d.word_id IS NULL
            {where}
            GROUP BY c.id
        """
        with self._connect() as conn:
            return [tuple(row) for row in conn.execute(sql, params)]

    def get_word_clusters(self, word_id: int) -> list[dict[str, Any]]:
        """Return all clusters that include the given word_id."""
        sql = f"""
            SELECT {_CLUSTER_FIELDS}
            FROM study_members target
            JOIN word_clusters c ON c.id = target.cluster_id
            JOIN study_members m ON m.cluster_id = c.id
            LEFT JOIN word_progress p ON p.word_id = m.word_id
            WHERE target.word_id = ?
            GROUP BY c.id
            HAVING COUNT(*) >= 2
            ORDER BY
                CASE c.cluster_type
                    WHEN 'root' THEN 0
                    WHEN 'confusable' THEN 1
                    ELSE 2
                END,
                word_count DESC
            LIMIT 6
        """
        with self._connect() as conn:
            rows = conn.execute(sql, (int(word_id),)).fetchall()
        return [
            {
                "id": int(r["id"]),
                "cluster_type": r["cluster_type"],
                "title": r["visible_title"],
                "subtitle": r["visible_subtitle"],
                "word_count": int(r["word_count"]),
                "remaining_count": int(r["remaining_count"] or 0),
            }
            for r in rows
        ]
