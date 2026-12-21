"""PyWebView JS-Python bridge API for WordBook."""

from __future__ import annotations

import webbrowser
from pathlib import Path
from urllib.parse import urlencode
from typing import Any

from wordbook.autostart import AutoStartManager
from wordbook.db import VALID_BOOKS, VocabDB
from wordbook.links import PersonalLinks
from wordbook.dictionary import lookup, normalize_query


class WordBookAPI:
    """Methods exposed to the frontend via window.pywebview.api."""

    def __init__(
        self,
        db: VocabDB,
        autostart: AutoStartManager,
        launch_target: Path | str,
    ) -> None:
        self._db = db
        self._autostart = autostart
        self._launch_target = launch_target
        self._links = PersonalLinks(db.db_path)

    def get_personal_groups(self):
        return self._links.groups()

    def save_link(self, word: str, other: str, note: str):
        return self._links.save(word, other, note)

    def remove_link(self, word: str, other: str):
        return self._links.remove(word, other)

    def save_word_note(self, word: str, note: str) -> str:
        return self._db.save_word_note(word, note)

    def lookup(self, text: str) -> dict[str, Any]:
        return lookup(self._db.db_path, text)

    def open_oxford(self, text: str) -> bool:
        """Open the official site in the default browser only on explicit request."""
        query = normalize_query(text)
        if not query:
            return False
        url = "https://www.oxfordlearnersdictionaries.com/search/english/?" + urlencode({"q": query})
        return webbrowser.open(url)

    def get_bootstrap_state(self) -> dict[str, Any]:
        """Return initial settings, stats, and auto-start state."""
        settings = self._db.get_settings()
        active_book = settings.get("last_book", "ALL")
        return {
            "settings": settings,
            "stats": self._db.get_stats(active_book),
            "word_notes": self._db.word_notes(),
            "book_stats": {code: self._db.get_stats(code) for code in VALID_BOOKS},
            "autostart_enabled": self._autostart.is_enabled(),
        }

    def get_stats(self, book_code: str = "ALL") -> dict[str, int]:
        """Return word statistics for a book."""
        return self._db.get_stats(book_code)

    def get_study_words(
        self,
        book_code: str = "ALL",
        order_mode: str = "seq",
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        """Return unmastered words for study browsing."""
        return self._db.get_study_words(
            book_code=book_code,
            order_mode=order_mode,
            letter=letter,
            relation_filter=relation_filter,
        )

    def open_study(self, book, order=None, letter=None, relation_filter=None,
                   shuffle=False, resume=True):
        return self._db.open_study(book, order, letter, relation_filter, shuffle, resume)

    def save_study(self, book, order, letter, relation_filter, mode, word, index, scroll, limit):
        self._db.save_study(book, order, letter, relation_filter, mode, word, index, scroll, limit)

    def list_words(
        self,
        scope: str = "favorite",
        book_code: str = "ALL",
        query: str = "",
        letter: str = "ALL",
        relation_filter: str = "ALL",
    ) -> list[dict[str, Any]]:
        """List words for favorite, mastered, or full dictionary search views."""
        has_filter = (
            bool(query.strip())
            or (letter or "ALL").strip().upper() != "ALL"
            or relation_filter != "ALL"
        )
        limit = 300 if (scope == "all" and not has_filter) else None
        return self._db.list_words(
            scope=scope,
            book_code=book_code,
            query=query,
            limit=limit,
            letter=letter,
            relation_filter=relation_filter,
        )

    def set_deferred(
        self, word_id: int, deferred: bool, book_code: str = "ALL"
    ) -> dict[str, Any]:
        """Move a word into or out of the deferred list."""
        result = self._db.set_deferred(int(word_id), bool(deferred))
        return {
            "result": result,
            "stats": self._db.get_stats(book_code),
            "all_stats": self._db.get_stats("ALL"),
        }

    def set_mastered(
        self, word_id: int, mastered: bool, book_code: str = "ALL"
    ) -> dict[str, Any]:
        """Toggle mastered state and return updated stats."""
        result = self._db.set_mastered(int(word_id), bool(mastered))
        return {
            "result": result,
            "stats": self._db.get_stats(book_code),
            "all_stats": self._db.get_stats("ALL"),
        }

    def set_favorite(
        self, word_id: int, favorite: bool, book_code: str = "ALL"
    ) -> dict[str, Any]:
        """Toggle favorite state and return updated stats."""
        result = self._db.set_favorite(int(word_id), bool(favorite))
        return {
            "result": result,
            "stats": self._db.get_stats(book_code),
            "all_stats": self._db.get_stats("ALL"),
        }

    def update_setting(self, key: str, value: str) -> dict[str, str]:
        """Persist one setting key/value pair."""
        return self._db.update_setting(key, value)

    def get_clusters(
        self,
        cluster_type: str = "root",
        book_code: str = "ALL",
        letter: str = "ALL",
        query: str = "",
        min_count: int = 2,
        hide_completed: bool = False,
    ) -> list[dict[str, Any]]:
        """List all matching word clusters for relation-study mode."""
        return self._db.get_clusters(
            cluster_type=cluster_type,
            book_code=book_code,
            letter=letter,
            query=query,
            min_count=min_count,
            hide_completed=hide_completed,
            limit=None,
        )

    def get_cluster_detail(self, cluster_id: int) -> dict[str, Any]:
        """Return one cluster and all its member words."""
        return self._db.get_cluster_detail(int(cluster_id))

    def get_word_clusters(self, word_id: int) -> list[dict[str, Any]]:
        """Return clusters associated with a single word."""
        return self._db.get_word_clusters(int(word_id))

    def set_autostart(self, enabled: bool) -> dict[str, Any]:
        """Toggle Windows auto-start registration."""
        try:
            current = self._autostart.set_enabled(bool(enabled), self._launch_target)
            return {"ok": True, "enabled": current}
        except OSError as exc:
            return {
                "ok": False,
                "enabled": self._autostart.is_enabled(),
                "error": f"设置开机自启动失败: {exc}",
            }
