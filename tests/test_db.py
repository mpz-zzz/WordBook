"""Tests for WordBook SQLite database access layer."""

import json
import sqlite3
from pathlib import Path

from wordbook.db import VocabDB
from wordbook.schema import init_schema


def _seed_db(db_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    init_schema(conn)
    entries = [
        ("abandon", "əˈbændən", [{"pos": "v", "tranCn": "放弃；抛弃"}], [("CET4", 1), ("KaoYan", 2)]),
        ("benevolent", "bəˈnevələnt", [{"pos": "adj", "tranCn": "仁慈的"}], [("CET6", 1)]),
        ("campus", "ˈkæmpəs", [{"pos": "n", "tranCn": "校园"}], [("CET4", 2)]),
    ]
    for head, phone, trans, books in entries:
        cur = conn.execute(
            """
            INSERT INTO words (
                head_word, head_word_lower, us_phone, uk_phone,
                trans_json, sentences_json, phrases_json, synonyms_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                head,
                head.lower(),
                phone,
                phone,
                json.dumps(trans, ensure_ascii=False),
                json.dumps([{"sContent": f"Example {head}.", "sCn": f"例句 {head}。"}], ensure_ascii=False),
                "[]",
                "[]",
            ),
        )
        word_id = cur.lastrowid
        for book_code, rank in books:
            conn.execute(
                "INSERT INTO word_books (word_id, book_code, word_rank) VALUES (?, ?, ?)",
                (word_id, book_code, rank),
            )
    conn.commit()
    conn.close()


def test_study_words_excludes_mastered_and_restores_on_unmaster(tmp_path: Path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)

    all_words = db.get_study_words(book_code="ALL", order_mode="seq")
    assert [w["head_word"] for w in all_words] == ["abandon", "benevolent", "campus"]

    cet4_words = db.get_study_words(book_code="CET4", order_mode="seq")
    assert [w["head_word"] for w in cet4_words] == ["abandon", "campus"]

    abandon_id = all_words[0]["id"]
    db.set_mastered(abandon_id, True)

    after_master = db.get_study_words(book_code="ALL", order_mode="seq")
    assert [w["head_word"] for w in after_master] == ["benevolent", "campus"]
    assert [w["head_word"] for w in db.get_study_words("KaoYan")] == []

    stats = db.get_stats("ALL")
    assert stats == {"total": 3, "remaining": 2, "mastered": 1, "favorite": 0, "deferred": 0}

    db.set_mastered(abandon_id, False)
    restored = db.get_study_words(book_code="CET4", order_mode="seq")
    assert [w["head_word"] for w in restored] == ["abandon", "campus"]


def test_favorites_and_management_search(tmp_path: Path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)

    words = db.get_study_words("ALL")
    abandon_id = words[0]["id"]
    benevolent_id = words[1]["id"]

    db.set_favorite(abandon_id, True)
    db.set_favorite(benevolent_id, True)
    db.set_mastered(benevolent_id, True)

    favs = db.list_words(scope="favorite", book_code="ALL", query="")
    assert {w["head_word"] for w in favs} == {"abandon", "benevolent"}

    fav_cn_search = db.list_words(scope="favorite", book_code="ALL", query="仁慈")
    assert [w["head_word"] for w in fav_cn_search] == ["benevolent"]

    mastered_cet6 = db.list_words(scope="mastered", book_code="CET6", query="")
    assert [w["head_word"] for w in mastered_cet6] == ["benevolent"]

    db.set_favorite(abandon_id, False)
    fav_after = db.list_words(scope="favorite", book_code="ALL", query="")
    assert [w["head_word"] for w in fav_after] == ["benevolent"]


def test_settings_persistence(tmp_path: Path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)

    assert db.get_settings() == {
        "show_chinese": "1",
        "last_book": "ALL",
        "order_mode": "seq",
    }

    db.update_setting("show_chinese", "0")
    db.update_setting("last_book", "KaoYan")
    assert db.get_settings()["show_chinese"] == "0"
    assert db.get_settings()["last_book"] == "KaoYan"


def test_filter_by_initial_letter(tmp_path: Path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)

    a_study = db.get_study_words(book_code="ALL", order_mode="seq", letter="a")
    assert [w["head_word"] for w in a_study] == ["abandon"]

    c_cet4 = db.list_words(scope="all", book_code="CET4", query="", letter="C")
    assert [w["head_word"] for w in c_cet4] == ["campus"]

    b_cet4 = db.list_words(scope="all", book_code="CET4", query="", letter="B")
    assert b_cet4 == []

    all_words = db.list_words(scope="all", book_code="ALL", query="", letter="ALL")
    assert len(all_words) == 3

