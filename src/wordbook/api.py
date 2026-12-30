"""PyWebView JS-Python bridge API for WordBook."""

from __future__ import annotations

import os
import webbrowser
from pathlib import Path
from urllib.parse import urlencode
from typing import Any

from wordbook.autostart import AutoStartManager, login_command
from wordbook.db import VALID_BOOKS, VocabDB
from wordbook.links import PersonalLinks
from wordbook.reader import Reader, extract_text, open_resource
from wordbook.dictionary import lookup, normalize_query


class WordBookAPI:
    """Methods exposed to the frontend via window.pywebview.api."""

    def __init__(
        self,
        db: VocabDB,
        autostart: AutoStartManager,
        launch_target: Path | str,
        floating=None,
        quiet_start: bool = False,
    ) -> None:
        self._db = db
        self._floating = floating
        self._quiet_start = quiet_start
        self._autostart = autostart
        self._launch_target = launch_target
        self._links = PersonalLinks(db.db_path)
        self._reader = Reader(db)
        self._last_gloss_export = None

    def reader_shelves(self, action, key="", value="", article=0):
        return self._reader.shelves(action, key, value, article)

    def reader_library(self, article_id=0):
        return self._reader.library(article_id)

    def reader_save(self, article):
        return self._reader.save(article)

    def reader_delete(self, article_id):
        return self._reader.delete(article_id)

    def reader_match(self, tokens):
        return self._reader.match(tokens)

    def reader_lookup(self, word):
        return self._reader.lookup(word)

    def reader_add(self, word, definition, sentence, title):
        return self._reader.add(word, definition, sentence, title)

    def reader_resource(self, key):
        return open_resource(key)

    def reader_extract(self, ext, data):
        return extract_text(ext, data)

    def reader_configure(self, key, model):
        return self._reader.configure(key, model)

    def reader_ask(self, prompt):
        return self._reader.ask(prompt)

    def get_personal_groups(self):
        return self._links.groups()

    def save_link(self, word: str, other: str, note: str):
        return self._links.save(word, other, note)

    def remove_link(self, word: str, other: str):
        return self._links.remove(word, other)

    def save_word_note(self, word: str, note: str) -> str:
        return self._db.save_word_note(word, note)

    def lookup(self, text: str) -> dict[str, Any]:
        query = normalize_query(text)
        result = self._db.glossary.lookup(query, lookup(self._db.db_path, query))
        result["card"] = self._db.lookup_card(query) if result["entry"] else None
        return result

    def get_glossary(self):
        return self._db.glossary.snapshot()

    def glossary_catalog(self):
        return self._db.glossary_catalog()

    def export_glosses(self, words, prefill=True):
        import webview
        try:
            directory = self._last_gloss_export.parent if self._last_gloss_export else Path.home()
            folders = webview.windows[0].create_file_dialog(webview.FileDialog.FOLDER, directory=str(directory))
            if not folders:
                return {"cancelled": True}
            result = self._db.glossary.export_templates(folders[0], words, prefill is True)
            self._last_gloss_export = Path(result["path"])
            return result
        except (OSError, ValueError, IndexError) as exc:
            return {"error": f"导出失败，请检查文件夹和单词清单。{exc}"}

    def open_gloss_export(self):
        folder = self._last_gloss_export
        if not folder or not folder.is_dir():
            return {"error": "未找到上次导出的文件夹"}
        try:
            os.startfile(str(folder))
            return {"ok": True}
        except OSError as exc:
            return {"error": f"无法打开文件夹。{exc}"}

    def import_glosses(self, files, apply=False):
        try:
            return self._db.glossary.batches(files, apply is True)
        except (ValueError, OSError, RecursionError) as exc:
            return {"error": str(exc)}

    def undo_glosses(self):
        try:
            self._db.glossary.undo()
            return {"ok": True}
        except (ValueError, OSError, RecursionError) as exc:
            return {"error": str(exc)}

    def save_gloss(self, word, entry):
        try:
            self._db.glossary.save_personal(word, entry)
            return {"ok": True}
        except (ValueError, OSError) as exc:
            return {"error": str(exc)}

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
            "card_relations": self._db.card_relations(),
            "book_stats": {code: self._db.get_stats(code) for code in VALID_BOOKS},
            "floating_enabled": bool(self._floating and self._floating.enabled),
            "quiet_start": self._quiet_start,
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
        if self._floating and self._floating.waiting_for_open:
            return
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
            "card_relations": self._db.card_relations(int(word_id)),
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

    def set_floating(self, enabled: bool) -> dict[str, Any]:
        if self._floating is None:
            return {"ok": False, "enabled": False}
        result = self._floating.set_enabled(bool(enabled))
        if result["ok"] and enabled:
            # Upgrade the old Run entry only if it points to this installation.
            command = login_command(self._launch_target)
            try:
                if self._autostart.store.get_value(self._autostart.value_name) == command.removesuffix(" --autostart"):
                    self._autostart.enable(command)
            except OSError:
                result["error"] = "请重新开启开机自启，以便登录时只显示悬浮窗"
        return result

    def set_autostart(self, enabled: bool) -> dict[str, Any]:
        """Toggle Windows auto-start registration."""
        try:
            current = self._autostart.set_enabled(bool(enabled), login_command(self._launch_target))
            return {"ok": True, "enabled": current}
        except OSError as exc:
            return {
                "ok": False,
                "enabled": self._autostart.is_enabled(),
                "error": f"设置开机自启动失败: {exc}",
            }
