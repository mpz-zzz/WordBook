"""Personal word notes and non-destructive vocabulary expansion."""
import sqlite3
import zipfile

import pytest

from scripts.build_vocab_db import build_database
from tests.test_build_vocab_db import _make_entry
from tests.test_lookup import make_api
from wordbook.db import VocabDB


def test_note_shared_by_spelling(tmp_path):
    api = make_api(tmp_path)
    stats = api.get_stats()
    assert api.get_bootstrap_state()["word_notes"] == {}
    assert api.save_word_note("  Abandon ", "  首行\n第二行 ") == "首行\n第二行"
    assert api.get_bootstrap_state()["word_notes"] == {"abandon": "首行\n第二行"}
    api.save_word_note("ABANDON", "<b>词义</b>")
    with pytest.raises(ValueError):
        api.save_word_note("abandon", "a" * 121)
    db = VocabDB(tmp_path / "vocab.db")
    assert db.word_notes() == {"abandon": "<b>词义</b>"}
    assert api.get_stats() == stats
    api.save_word_note("abandon", "  ")
    assert db.word_notes() == {}


def test_expand_without_losing_progress(tmp_path):
    source, target = tmp_path / "vocab.db", tmp_path / "expanded.db"
    api = make_api(tmp_path)
    api.save_word_note("abandon", "助记")
    api.set_favorite(1, True)
    api.set_mastered(2, True)
    api.set_deferred(3, True)
    api.open_study("ALL", "random")
    api.save_study("ALL", "random", "ALL", "ALL", "card", "abandon", 0, 0, 80)
    original = source.read_bytes()
    books = []
    for code in ("IELTS", "TOEFL", "GRE"):
        path = tmp_path / (code + ".zip")
        with zipfile.ZipFile(path, "w") as z:
            z.writestr(code + ".json", "\n".join([
                _make_entry("Abandon", 1, "放弃"), _make_entry("quasar", 2, "类星体")]))
        books.append((code, path))
    build_database(books, target, extend_from=source)
    assert source.read_bytes() == original
    db = VocabDB(target)
    assert db.word_notes() == {"abandon": "助记"}
    assert db.get_stats("GRE,IELTS,TOEFL")["total"] == 2
    assert db.get_stats("ALL") == dict(total=4, remaining=2, deferred=1, mastered=1, favorite=1)
    assert db.open_study("ALL")["words"][0]["head_word"] == "abandon"
    assert db.list_words("favorite", "IELTS")[0]["id"] == 1
    with pytest.raises(FileExistsError):
        build_database(books, source, extend_from=source)


def test_note_schema_upgrade_has_snapshot(tmp_path):
    api = make_api(tmp_path)
    path = tmp_path / "vocab.db"
    with sqlite3.connect(path) as conn:
        conn.execute("DROP TABLE word_notes")
    assert not VocabDB(path).word_notes()
    assert api.get_stats()["total"] == 3
    assert len(list((tmp_path / "backups").glob("*-before-notes-*.db"))) == 1
