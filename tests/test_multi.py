"""Direct multi-selection, independent of click order."""

import sqlite3

import pytest

from tests.test_db import _seed_db
from wordbook.db import VocabDB


def ids(words):
    return [word["id"] for word in words]


def test_union_with_overlap_and_letter_intersection(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    assert db.get_stats("CET4,KaoYan")["total"] == 2
    assert ids(db.get_study_words("KaoYan,CET4", letter="C,A")) == [1, 3]
    assert ids(db.get_study_words("CET4,CET6", letter="C,b")) == [2, 3]
    assert ids(db.list_words("all", "CET4,KaoYan", letter="B,C")) == [3]
    assert ids(db.list_words("all", "CET4,CET6", query="放弃", letter="A,C")) == [1]
    db.set_favorite(1, True)
    db.set_deferred(1, True)
    db.set_mastered(3, True)
    assert db.get_stats("CET4,KaoYan") == dict(total=2, favorite=1, remaining=0, mastered=1, deferred=1)
    assert not db.get_study_words("CET4,KaoYan")
    for scope in ("favorite", "deferred"):
        assert ids(db.list_words(scope, "CET4,KaoYan", letter="A,B")) == [1]
    assert ids(db.list_words("mastered", "CET4,KaoYan", letter="A,C")) == [3]


def test_selection_key_preserves_queue_and_bookmarks(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    db = VocabDB(path)
    single = ids(db.get_study_words("CET4", "random"))
    words = db.get_study_words("CET6,CET4", "random")
    assert sorted(ids(words)) == [1, 2, 3]
    db.save_study("CET6,CET4", "random", "c,A,A", "ALL", "list", "campus", 0, 123, 160)
    db = VocabDB(path)
    assert db.get_settings()["last_book"] == "CET4,CET6"
    result = db.open_study("CET4,CET6")
    assert (result["mode"], result["scroll"], result["letter"]) == ("list", 123, "A,C")
    assert ids(result["words"]) == [i for i in ids(words) if i != 2]
    assert result["words"][result["index"]]["id"] == 3
    assert ids(db.get_study_words("CET4,CET6", "random")) == ids(words)
    db.open_study("CET4,CET6", "random", shuffle=True)
    assert ids(db.get_study_words("CET4", "random")) == single


def test_relation_uses_same_matching_word(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    with sqlite3.connect(path) as conn:
        conn.execute("INSERT INTO word_clusters VALUES(1,'root','abandon','abandon · benevolent',2)")
        conn.executemany("INSERT INTO word_cluster_members VALUES(1,?)", [(1,), (2,)])
    db = VocabDB(path)
    assert len(db.get_clusters("root", "CET6,KaoYan", "B,C")) == 1
    assert not db.get_clusters("root", "CET4,KaoYan", "B,C")
    assert len(db.get_clusters("root", "CET4,KaoYan", "A,B")) == 1


@pytest.mark.parametrize("book,letter", [("CET4,no", "A"), ("ALL,CET6", "ALL"), ("ALL", "A,BC")])
def test_invalid_range(tmp_path, book, letter):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    with pytest.raises(ValueError):
        VocabDB(path).open_study(book, letter=letter)
