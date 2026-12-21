"""Resume and stable ordering across reloads, filters and database upgrades."""

import sqlite3

from tests.test_db import _seed_db
from wordbook.db import VocabDB


def names(rows):
    return [row["head_word"] for row in rows]


def test_stable_shuffle(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    first = db.open_study("ALL", "random")
    order = names(first["words"])
    db.set_mastered(first["words"][1]["id"], True)
    reopened = VocabDB(path)
    assert names(reopened.get_study_words("ALL", "random")) == order[::2]
    assert names(db.get_study_words("ALL", "random", "C")) == [
        word for word in order[::2] if word.startswith("c")
    ]
    db.set_mastered(first["words"][1]["id"], False)
    assert names(db.get_study_words("ALL", "random")) == order
    assert names(db.get_study_words("ALL", "seq")) == ["abandon", "benevolent", "campus"]
    second = names(db.open_study("ALL", "random", shuffle=True)["words"])
    assert second != order and set(second) == set(order)
    assert names(VocabDB(path).get_study_words("ALL", "random")) == second


def test_resume_context(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    db.save_study("ALL", "seq", "ALL", "ALL", "card", "benevolent", 1, 0, 80)
    db.save_study("CET4", "random", "ALL", "ALL", "card", "campus", 0, 0, 80)
    db.save_study("ALL", "seq", "C", "ALL", "list", "campus", 0, 335, 160)
    db = VocabDB(path)
    last = db.open_study("ALL")
    assert (last["letter"], last["mode"], last["scroll"], last["limit"]) == ("C", "list", 335, 160)
    assert db.open_study("ALL", "seq", "ALL", "ALL")["index"] == 1
    assert db.open_study("ALL", resume=False)["index"] == 0
    cet = db.open_study("CET4")
    assert cet["order"] == "random" and names(cet["words"])[cet["index"]] == "campus"
    db.set_mastered(1, True)
    assert db.open_study("ALL", "seq", "ALL", "ALL")["index"] == 0
    db.set_mastered(2, True)
    db.set_mastered(1, False)
    fallback = db.open_study("ALL", "seq", "ALL", "ALL")
    assert names(fallback["words"])[fallback["index"]] == "campus"


def test_queue_membership_and_book_isolation(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    old = names(db.get_study_words("ALL", "random"))
    db.open_study("CET4", "random", shuffle=True)
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO words(head_word, head_word_lower) VALUES ('zebra', 'zebra')")
    assert names(db.get_study_words("ALL", "random")) == old + ["zebra"]
    with sqlite3.connect(path) as conn:
        conn.execute("DELETE FROM words WHERE head_word='zebra'")
    assert names(db.get_study_words("ALL", "random")) == old
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT count(*) FROM study_queue WHERE book_code='ALL'").fetchone()[0] == 3


def test_legacy_upgrade_once(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    with sqlite3.connect(path) as conn:
        conn.execute("DROP TABLE IF EXISTS study_sessions")
        conn.execute("DROP TABLE IF EXISTS study_queue")
        conn.execute("INSERT INTO word_progress(word_id,is_favorite) VALUES(1,1)")
    assert VocabDB(path).get_stats()["favorite"] == 1
    assert VocabDB(path).get_stats()["favorite"] == 1
    backup, = (tmp_path / "backups").glob("*.db")
    with sqlite3.connect(backup) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not conn.execute("SELECT name FROM sqlite_master WHERE name='study_sessions'").fetchall()
        assert conn.execute("SELECT is_favorite FROM word_progress").fetchone()[0] == 1
