"""Dictionary search is independent of the study filters and progress."""

import sqlite3
from urllib.parse import parse_qs, urlsplit

from tests.test_autostart import FakeRegistryStore
from tests.test_db import _seed_db
from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB


def make_api(folder):
    path = folder / "vocab.db"
    _seed_db(path)
    return WordBookAPI(VocabDB(path), AutoStartManager(store=FakeRegistryStore()), folder / "app.exe")


def test_general_lookup(tmp_path):
    api = make_api(tmp_path)
    with sqlite3.connect(tmp_path / "stardict.db") as conn:
        conn.execute("""CREATE TABLE stardict(word TEXT COLLATE NOCASE UNIQUE, phonetic TEXT,
                        translation TEXT, definition TEXT, exchange TEXT)""")
        conn.executemany("INSERT INTO stardict VALUES(?,?,?,?,?)", [
            ("quasar", "kw", "类星体", "a distant object", "s:quasars"),
            ("quasars", None, "复数", None, "0:quasar/1:s"),
            ("machine learning", None, "机器学习", None, None),
        ])
    api.save_study("CET4,CET6", "random", "A,B", "ALL", "card", "abandon", 0, 0, 80)
    before = api.open_study("CET4,CET6")
    assert api.lookup("  QUA  ")["suggestions"] == ["quasar", "quasars"]
    assert api.lookup("QUAsar")["entry"]["translation"] == "类星体"
    assert api.lookup("quasar")["source"] == "ECDICT"
    assert api.lookup("machine   learning")["entry"]["word"] == "machine learning"
    assert api.lookup("quasars")["entry"]["forms"] == [["原形", "quasar"]]
    assert not api.lookup("qua%")["suggestions"]
    assert not api.lookup("   ")["entry"]
    assert api.lookup("abandon")["entry"]["word"] == "abandon"
    assert api.open_study("CET4,CET6") == before
    assert api.get_stats()["total"] == 3


def test_lookup_card_is_exact_and_independent_of_deck(tmp_path):
    api = make_api(tmp_path)
    with sqlite3.connect(tmp_path / "stardict.db") as conn:
        conn.execute("""CREATE TABLE stardict(word TEXT COLLATE NOCASE UNIQUE, phonetic TEXT,
                        translation TEXT, definition TEXT, exchange TEXT)""")
        conn.executemany("INSERT INTO stardict(word,translation) VALUES(?,?)",
                         [("abandon", "词典释义"), ("abandonment", "放弃")])
    api.set_mastered(1, True)
    api.set_deferred(2, True)
    before = api.open_study("CET4", "random", "C")
    result = api.lookup("  ABANDON ")
    assert result["entry"]["translation"] == "词典释义"
    card = result["card"]
    assert card["is_mastered"] and card["books"] == ["CET4", "KaoYan"]
    assert card["sentences"][0]["sContent"] == "Example abandon."
    assert api.lookup("benevolent")["card"]["is_deferred"]
    for query in ["abandonment", "aban", "放弃", ""]:
        assert api.lookup(query)["card"] is None
    assert api.open_study("CET4", "random", "C") == before


def test_without_dictionary(tmp_path):
    api = make_api(tmp_path)
    api.set_deferred(1, True)
    assert "放弃" in api.lookup("abandon")["entry"]["translation"]
    assert not api.lookup("quasar")["entry"]
    assert not (tmp_path / "stardict.db").exists()
    (tmp_path / "stardict.db").write_bytes(b"broken")
    assert api.lookup("ABANDON")["source"] == "WordBook"
    assert not api.lookup("quasar")["entry"]


def test_oxford_is_explicit_and_fixed(tmp_path, monkeypatch):
    opened = []
    monkeypatch.setattr("webbrowser.open", lambda url: opened.append(url) or True)
    api = make_api(tmp_path)
    query = "look up & a#b"
    api.lookup(query)
    assert not api.open_oxford(" ")
    assert not opened
    assert api.open_oxford(query)
    url = urlsplit(opened[0])
    assert url.scheme == "https" and url.hostname == "www.oxfordlearnersdictionaries.com"
    assert parse_qs(url.query) == {"q": [query]}
