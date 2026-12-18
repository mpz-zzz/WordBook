"""SQLite data access layer for WordBook."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from wordbook.schema import init_schema

VALID_BOOKS = ("ALL", "CET4", "CET6", "KaoYan")
VALID_SCOPES = ("study", "favorite", "mastered", "all")
VALID_CLUSTER_TYPES = ("root", "syno", "confusable")
VALID_RELATION_FILTERS = ("ALL", "root", "syno", "confusable")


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

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        return conn

    def get_stats(self, book_code: str = "ALL") -> dict[str, int]:
        """Return total, remaining, mastered, and favorite word counts."""
        where_book = ""
        params: list[Any] = []
        if book_code != "ALL":
            where_book = (
                "WHERE EXISTS (SELECT 1 FROM word_books wb "
                "WHERE wb.word_id = w.id AND wb.book_code = ?)"
            )
            params.append(book_code)

        sql = f"""
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 THEN 1 ELSE 0 END) AS remaining,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 1 THEN 1 ELSE 0 END) AS mastered,
                SUM(CASE WHEN COALESCE(p.is_favorite, 0) = 1 THEN 1 ELSE 0 END) AS favorite
            FROM words w
            LEFT JOIN word_progress p ON p.word_id = w.id
            {where_book}
        """
        with self._connect() as conn:
            row = conn.execute(sql, params).fetchone()
        return {
            "total": int(row["total"] or 0),
            "remaining": int(row["remaining"] or 0),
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
        return self._query_words(
            scope="study",
            book_code=book_code,
            query="",
            order_mode=order_mode,
            letter=letter,
            relation_filter=relation_filter,
        )

    def list_words(
        self,
        scope: str = "all",
        book_code: str = "ALL",
        query: str = "",
        limit: int | None = None,
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        """Query words by scope (study/favorite/mastered/all), book, and keyword."""
        return self._query_words(
            scope=scope,
            book_code=book_code,
            query=query,
            order_mode="seq",
            limit=limit,
            letter=letter,
            relation_filter=relation_filter,
        )

    def _query_words(
        self,
        scope: str,
        book_code: str,
        query: str,
        order_mode: str,
        limit: int | None = None,
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        if scope not in VALID_SCOPES:
            raise ValueError(f"Invalid scope: {scope}")
        if book_code not in VALID_BOOKS:
            raise ValueError(f"Invalid book_code: {book_code}")
        if relation_filter not in VALID_RELATION_FILTERS:
            raise ValueError(f"Invalid relation_filter: {relation_filter}")

        norm_letter = (letter or "ALL").strip().upper()
        if norm_letter != "ALL" and (len(norm_letter) != 1 or not ("A" <= norm_letter <= "Z")):
            raise ValueError(f"Invalid letter: {letter}")

        conditions: list[str] = []
        params: list[Any] = []

        if scope == "study":
            conditions.append("COALESCE(p.is_mastered, 0) = 0")
        elif scope == "mastered":
            conditions.append("COALESCE(p.is_mastered, 0) = 1")
        elif scope == "favorite":
            conditions.append("COALESCE(p.is_favorite, 0) = 1")

        if book_code != "ALL":
            conditions.append(
                "EXISTS (SELECT 1 FROM word_books wb2 "
                "WHERE wb2.word_id = w.id AND wb2.book_code = ?)"
            )
            params.append(book_code)

        if norm_letter != "ALL":
            conditions.append("w.head_word_lower LIKE ?")
            params.append(f"{norm_letter.lower()}%")

        if relation_filter != "ALL":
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

        q = query.strip().lower()
        if q:
            conditions.append("(w.head_word_lower LIKE ? OR w.trans_json LIKE ?)")
            like = f"%{q}%"
            params.extend([like, like])

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

        if order_mode == "random":
            order_clause = "ORDER BY RANDOM()"
        elif scope == "favorite":
            order_clause = "ORDER BY p.favorited_at DESC, MIN(wb.word_rank), w.id"
        elif scope == "mastered":
            order_clause = "ORDER BY p.mastered_at DESC, MIN(wb.word_rank), w.id"
        elif book_code != "ALL":
            order_clause = (
                "ORDER BY MIN(CASE WHEN wb.book_code = ? THEN wb.word_rank ELSE 999999 END), w.id"
            )
            params.append(book_code)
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
                COALESCE(p.is_mastered, 0) AS is_mastered,
                COALESCE(p.is_favorite, 0) AS is_favorite,
                p.mastered_at,
                p.favorited_at,
                GROUP_CONCAT(wb.book_code) AS books_csv
            FROM words w
            LEFT JOIN word_progress p ON p.word_id = w.id
            LEFT JOIN word_books wb ON wb.word_id = w.id
            {where_clause}
            GROUP BY w.id
            {order_clause}
            {limit_clause}
        """

        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [_row_to_word(r) for r in rows]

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
        if book_code not in VALID_BOOKS:
            raise ValueError(f"Invalid book_code: {book_code}")

        norm_letter = (letter or "ALL").strip().upper()
        if norm_letter != "ALL" and (len(norm_letter) != 1 or not ("A" <= norm_letter <= "Z")):
            raise ValueError(f"Invalid letter: {letter}")

        conditions = ["c.cluster_type = ?", "c.word_count >= ?"]
        params: list[Any] = [cluster_type, int(min_count)]

        if book_code != "ALL":
            conditions.append(
                """
                EXISTS (
                    SELECT 1 FROM word_cluster_members m2
                    JOIN word_books wb ON wb.word_id = m2.word_id
                    WHERE m2.cluster_id = c.id AND wb.book_code = ?
                )
                """
            )
            params.append(book_code)

        if norm_letter != "ALL":
            conditions.append(
                """
                EXISTS (
                    SELECT 1 FROM word_cluster_members m3
                    JOIN words w3 ON w3.id = m3.word_id
                    WHERE m3.cluster_id = c.id AND w3.head_word_lower LIKE ?
                )
                """
            )
            params.append(f"{norm_letter.lower()}%")

        q = query.strip().lower()
        if q:
            like = f"%{q}%"
            conditions.append(
                """
                (
                    LOWER(c.title) LIKE ?
                    OR LOWER(c.subtitle) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM word_cluster_members m4
                        JOIN words w4 ON w4.id = m4.word_id
                        WHERE m4.cluster_id = c.id
                          AND (w4.head_word_lower LIKE ? OR w4.trans_json LIKE ?)
                    )
                )
                """
            )
            params.extend([like, like, like, like])

        having_clause = "HAVING remaining_count > 0" if hide_completed else ""
        limit_clause = f"LIMIT {int(limit)}" if limit and limit > 0 else ""

        sql = f"""
            SELECT
                c.id,
                c.cluster_type,
                c.title,
                c.subtitle,
                c.word_count,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 THEN 1 ELSE 0 END) AS remaining_count,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 1 THEN 1 ELSE 0 END) AS mastered_count
            FROM word_clusters c
            JOIN word_cluster_members m ON m.cluster_id = c.id
            LEFT JOIN word_progress p ON p.word_id = m.word_id
            WHERE {' AND '.join(conditions)}
            GROUP BY c.id
            {having_clause}
            ORDER BY c.word_count DESC, LOWER(c.title) ASC
            {limit_clause}
        """
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "id": int(r["id"]),
                "cluster_type": r["cluster_type"],
                "title": r["title"],
                "subtitle": r["subtitle"],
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
                """
                SELECT
                    c.id, c.cluster_type, c.title, c.subtitle, c.word_count,
                    SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 THEN 1 ELSE 0 END) AS remaining_count,
                    SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 1 THEN 1 ELSE 0 END) AS mastered_count
                FROM word_clusters c
                JOIN word_cluster_members m ON m.cluster_id = c.id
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
                    COALESCE(p.is_mastered, 0) AS is_mastered,
                    COALESCE(p.is_favorite, 0) AS is_favorite,
                    p.mastered_at,
                    p.favorited_at,
                    GROUP_CONCAT(wb.book_code) AS books_csv
                FROM word_cluster_members m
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
                "title": c_row["title"],
                "subtitle": c_row["subtitle"],
                "word_count": int(c_row["word_count"]),
                "remaining_count": int(c_row["remaining_count"] or 0),
                "mastered_count": int(c_row["mastered_count"] or 0),
            },
            "words": [_row_to_word(r) for r in word_rows],
        }

    def get_word_clusters(self, word_id: int) -> list[dict[str, Any]]:
        """Return all clusters that include the given word_id."""
        sql = """
            SELECT
                c.id,
                c.cluster_type,
                c.title,
                c.subtitle,
                c.word_count,
                SUM(CASE WHEN COALESCE(p.is_mastered, 0) = 0 THEN 1 ELSE 0 END) AS remaining_count
            FROM word_cluster_members target
            JOIN word_clusters c ON c.id = target.cluster_id
            JOIN word_cluster_members m ON m.cluster_id = c.id
            LEFT JOIN word_progress p ON p.word_id = m.word_id
            WHERE target.word_id = ?
            GROUP BY c.id
            ORDER BY
                CASE c.cluster_type
                    WHEN 'root' THEN 0
                    WHEN 'confusable' THEN 1
                    ELSE 2
                END,
                c.word_count DESC
            LIMIT 6
        """
        with self._connect() as conn:
            rows = conn.execute(sql, (int(word_id),)).fetchall()
        return [
            {
                "id": int(r["id"]),
                "cluster_type": r["cluster_type"],
                "title": r["title"],
                "subtitle": r["subtitle"],
                "word_count": int(r["word_count"]),
                "remaining_count": int(r["remaining_count"] or 0),
            }
            for r in rows
        ]
