"""Tests for vocabulary database builder."""

import json
import sqlite3
import zipfile
from pathlib import Path

import pytest

from scripts.build_vocab_db import DEFAULT_BOOKS, EXTRA_BOOKS, build_database, parse_word_entry
from scripts.build_release_vocab import build_release
from wordbook.glossary import Glossary, batch_id, read_builtin_batches


def test_release_requires_six_books_and_preserves_existing_data(tmp_path):
    from contextlib import closing

    destination = tmp_path / "release"
    dictionary = tmp_path / "stardict.db"
    with closing(sqlite3.connect(dictionary)) as db:
        db.execute("CREATE TABLE stardict(word TEXT, translation TEXT)")
        db.execute("INSERT INTO stardict VALUES ('sandwich', 'n. 三明治')")
        db.commit()
    for i, (_, path) in enumerate(DEFAULT_BOOKS + EXTRA_BOOKS):
        if i == 5:
            with pytest.raises(FileNotFoundError):
                build_release(tmp_path, dictionary, destination)
            assert not destination.exists()
        with zipfile.ZipFile(tmp_path / path.name, "w") as archive:
            archive.writestr("book.json", _make_entry("sandwich", 1, "夹心面包"))
    revised = {"sandwich": {"core": "", "main": [["n", "三明治"]], "extra": [["v", "把…夹在中间"]]}}
    batch = tmp_path / f"batch_0001_{batch_id(revised)}.json"
    batch.write_text(json.dumps({"sandwich": None}), encoding="utf8")
    with pytest.raises(ValueError, match="内置释义缺失"):
        build_release(tmp_path, dictionary, destination, glossary_dir=tmp_path)
    assert not destination.exists()
    batch.write_text(json.dumps(revised), encoding="utf8")
    build_release(tmp_path, dictionary, destination, glossary_dir=tmp_path)
    output = destination / "data" / "vocab.db"
    assert {f.name for f in output.parent.iterdir()} == {"vocab.db"}
    glossary = Glossary(output.parent, revised)
    assert read_builtin_batches(tmp_path, set(revised)) == revised
    assert "三明治" in glossary.search["sandwich"]
    assert not glossary.snapshot()["canUndo"]
    with closing(sqlite3.connect(output)) as db:
        assert db.execute("SELECT count(DISTINCT book_code) FROM word_books").fetchone() == (6,)
        assert db.execute("SELECT trans_json FROM words").fetchone() == ("[]",)
        assert not db.execute("SELECT 1 FROM word_progress").fetchone()
    before = output.read_bytes()
    with pytest.raises(FileExistsError):
        build_release(tmp_path, dictionary, destination)
    assert output.read_bytes() == before


def _make_entry(head: str, rank: int, tran: str, sentence: str = "Test sentence.") -> str:
    return json.dumps(
        {
            "wordRank": rank,
            "headWord": head,
            "content": {
                "word": {
                    "wordHead": head,
                    "content": {
                        "usphone": f"{head}_us",
                        "ukphone": f"{head}_uk",
                        "trans": [{"pos": "n", "tranCn": tran}],
                        "sentence": {"sentences": [{"sContent": sentence, "sCn": "测试句。"}]},
                        "phrase": {"phrases": [{"pContent": f"{head} up", "pCn": "测试短语"}]},
                        "syno": {
                            "synos": [
                                {"pos": "n", "tran": tran, "hwds": [{"w": "alias"}]}
                            ]
                        },
                    },
                }
            },
        },
        ensure_ascii=False,
    )


def test_parse_word_entry_extracts_fields():
    raw = json.loads(_make_entry("Cancel", 5, "取消"))
    parsed = parse_word_entry(raw)

    assert parsed["head_word"] == "Cancel"
    assert parsed["head_word_lower"] == "cancel"
    assert parsed["word_rank"] == 5
    assert parsed["us_phone"] == "Cancel_us"
    assert parsed["uk_phone"] == "Cancel_uk"
    assert parsed["trans"] == [{"pos": "n", "tranCn": "取消"}]
    assert parsed["sentences"] == [{"sContent": "Test sentence.", "sCn": "测试句。"}]
    assert parsed["phrases"] == [{"pContent": "Cancel up", "pCn": "测试短语"}]
    assert parsed["synonyms"] == [{"pos": "n", "tran": "取消", "hwds": ["alias"]}]


def test_build_database_deduplicates_across_books(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()

    cet4_zip = raw_dir / "cet4.zip"
    with zipfile.ZipFile(cet4_zip, "w") as zf:
        zf.writestr(
            "CET4_2.json",
            "\n".join([_make_entry("abandon", 1, "放弃"), _make_entry("ability", 2, "能力")]),
        )

    kaoyan_zip = raw_dir / "kaoyan.zip"
    with zipfile.ZipFile(kaoyan_zip, "w") as zf:
        zf.writestr(
            "KaoYan_2.json",
            "\n".join([_make_entry("Abandon", 10, "抛弃"), _make_entry("abstract", 11, "抽象")]),
        )

    db_path = tmp_path / "vocab.db"
    summary = build_database(
        [("CET4", cet4_zip), ("KaoYan", kaoyan_zip)],
        db_path,
    )

    assert summary["unique_words"] == 3
    assert summary["book_counts"] == {"CET4": 2, "KaoYan": 2}

    conn = sqlite3.connect(db_path)
    words = conn.execute("SELECT head_word_lower FROM words ORDER BY id").fetchall()
    assert [w[0] for w in words] == ["abandon", "ability", "abstract"]

    books = conn.execute(
        "SELECT w.head_word_lower, wb.book_code, wb.word_rank "
        "FROM word_books wb JOIN words w ON w.id = wb.word_id "
        "WHERE w.head_word_lower = 'abandon' ORDER BY wb.book_code"
    ).fetchall()
    assert books == [("abandon", "CET4", 1), ("abandon", "KaoYan", 10)]
    conn.close()


def test_existing_database_is_never_overwritten(tmp_path):
    target = tmp_path / "vocab.db"
    target.write_bytes(b"existing study history")
    with pytest.raises(FileExistsError):
        build_database([], target)
    assert target.read_bytes() == b"existing study history"


def test_failed_import_leaves_no_database(tmp_path):
    target = tmp_path / "vocab.db"
    with pytest.raises(FileNotFoundError):
        build_database([("CET4", tmp_path / "missing.zip")], target)
    assert not target.exists()


def test_demo_has_three_books_and_no_user_activity(tmp_path):
    from scripts.build_vocab_db import build_demo
    from wordbook.schema import DEFAULT_SETTINGS

    db_path = tmp_path / "vocab.db"
    summary = build_demo(db_path)
    assert summary["unique_words"] == 9
    assert summary["book_counts"] == {"CET4": 3, "CET6": 3, "KaoYan": 3}
    conn = sqlite3.connect(db_path)
    try:
        assert conn.execute("SELECT COUNT(*) FROM word_progress").fetchone()[0] == 0
        assert dict(conn.execute("SELECT key, value FROM settings")) == DEFAULT_SETTINGS
        kinds = {row[0] for row in conn.execute("SELECT DISTINCT cluster_type FROM word_clusters")}
        assert kinds == {"root", "syno", "confusable"}
    finally:
        conn.close()


def test_builtin_rejects_incomplete_coverage(tmp_path):
    revised = {"sandwich": {"core": "", "main": [["n", "三明治"]], "extra": []}}
    path = tmp_path / f"batch_0001_{batch_id(revised)}.json"
    path.write_text(json.dumps(revised), "utf8")
    with pytest.raises(ValueError, match="未覆盖"):
        read_builtin_batches(tmp_path, {"sandwich", "commit"})
