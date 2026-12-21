"""Moving a word out of the learning queue must be reversible."""

import sqlite3

from tests.test_autostart import FakeRegistryStore
from tests.test_db import _seed_db
from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB


def test_defer_all_books_and_restore(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    api = WordBookAPI(db, AutoStartManager(store=FakeRegistryStore()), tmp_path / "app.exe")
    order = [w["id"] for w in db.get_study_words("ALL", "random")]
    db.set_favorite(1, True)
    result = api.set_deferred(1, True, "CET4")
    assert result["stats"] == dict(total=2, remaining=1, deferred=1, mastered=0, favorite=1)
    assert result["all_stats"]["remaining"] == 2
    db = VocabDB(path)
    assert db.get_study_words("KaoYan") == []
    assert db.list_words("deferred", "CET6") == []
    assert db.list_words("favorite")[0]["is_deferred"]
    assert db.list_words("all", query="abandon")[0]["is_deferred"]
    assert api.list_words("deferred", "KaoYan", "放弃", "A")[0]["is_favorite"]
    assert [w["id"] for w in db.get_study_words("ALL", "random")] == [i for i in order if i != 1]
    api.set_deferred(1, False)
    assert not db.list_words("deferred")
    assert [w["id"] for w in db.get_study_words("ALL", "random")] == order
    assert db.get_study_words("KaoYan")[0]["is_favorite"]


def test_defer_independent_of_mastery(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    db.set_mastered(1, True)
    db.set_deferred(1, True)
    db.set_deferred(1, True)
    assert db.get_stats()["remaining"] == 2
    assert db.get_stats()["deferred"] == 1
    db.set_deferred(1, False)
    assert db.list_words("mastered")[0]["id"] == 1
    assert db.get_study_words("KaoYan") == []


def test_defer_hides_members_and_empty_groups(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO word_clusters VALUES(1,'root','abandon','abandon · benevolent · campus',3)")
        conn.executemany("INSERT INTO word_cluster_members VALUES(1,?)", [(1,), (2,), (3,)])
    db = VocabDB(path)
    db.set_deferred(1, True)
    assert not db.get_word_clusters(1)
    assert not db.get_clusters("root", query="abandon")
    assert not db.get_clusters("root", min_count=3)
    cluster = db.get_clusters("root")[0]
    assert cluster["word_count"] == cluster["remaining_count"] == 2
    assert "abandon" not in cluster["title"] + cluster["subtitle"]
    assert [w["id"] for w in db.get_cluster_detail(1)["words"]] == [2, 3]
    db.set_deferred(2, True)
    assert not db.get_clusters("root")
    assert not db.get_word_clusters(3)
    assert not db.get_study_words(relation_filter="root")
    db.set_deferred(1, False)
    assert db.get_word_clusters(3)[0]["word_count"] == 2
    db.set_deferred(2, False)
    assert db.get_clusters("root")[0]["title"] == "abandon"


def test_upgrade_keeps_bookmark(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    db.save_study("ALL", "seq", "ALL", "ALL", "card", "benevolent", 1, 0, 80)
    with sqlite3.connect(path) as conn:
        conn.execute("DROP TABLE IF EXISTS deferred_words")
    db = VocabDB(path)
    assert db.open_study("ALL")["index"] == 1
    db.set_deferred(2, True)
    study = db.open_study("ALL")
    assert study["words"][study["index"]]["head_word"] == "campus"
    assert len(list((tmp_path / "backups").glob("*.db"))) == 1
