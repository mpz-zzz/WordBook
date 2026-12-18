"""Tests for lexical relation clusters (root families & synonym groups)."""

import json
import sqlite3
import zipfile
from pathlib import Path

from scripts.build_vocab_db import build_database, populate_clusters_from_zips
from tests.test_autostart import FakeRegistryStore
from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB


def _entry(head: str, rank: int, tran: str, rels=None, synos=None) -> str:
    content = {
        "usphone": f"{head}_us",
        "ukphone": f"{head}_uk",
        "trans": [{"pos": "n", "tranCn": tran}],
    }
    if rels is not None:
        content["relWord"] = {"rels": rels, "desc": "同根"}
    if synos is not None:
        content["syno"] = {"synos": synos}
    return json.dumps(
        {
            "wordRank": rank,
            "headWord": head,
            "content": {"word": {"wordHead": head, "content": content}},
        },
        ensure_ascii=False,
    )


def _create_sample_zips(raw_dir: Path) -> list[tuple[str, Path]]:
    cet4_zip = raw_dir / "cet4.zip"
    with zipfile.ZipFile(cet4_zip, "w") as zf:
        zf.writestr(
            "CET4_2.json",
            "\n".join(
                [
                    _entry(
                        "act",
                        1,
                        "行动",
                        rels=[{"pos": "n", "words": [{"hwd": "action"}, {"hwd": "actor"}]}],
                        synos=[{"pos": "v", "tran": "表现；行动", "hwds": [{"w": "behave"}, {"w": "perform"}]}],
                    ),
                    _entry("action", 2, "行为"),
                    _entry("actor", 3, "演员"),
                    _entry("behave", 4, "表现"),
                    _entry("perform", 5, "表演"),
                ]
            ),
        )
    kaoyan_zip = raw_dir / "kaoyan.zip"
    with zipfile.ZipFile(kaoyan_zip, "w") as zf:
        zf.writestr(
            "KaoYan_2.json",
            "\n".join(
                [
                    _entry(
                        "activate",
                        1,
                        "激活",
                        rels=[{"pos": "v", "words": [{"hwd": "act"}]}],
                    )
                ]
            ),
        )
    return [("CET4", cet4_zip), ("KaoYan", kaoyan_zip)]


def test_migration_preserves_progress_and_builds_clusters(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    books = _create_sample_zips(raw_dir)
    db_path = tmp_path / "vocab.db"

    build_database(books, db_path)

    # Simulate existing user progress before running cluster migration again.
    db = VocabDB(db_path)
    words = {w["head_word"].lower(): w["id"] for w in db.list_words("all")}
    db.set_mastered(words["act"], True)
    db.set_favorite(words["actor"], True)

    summary = populate_clusters_from_zips(books, db_path)
    assert summary["root_clusters"] == 1
    assert summary["syno_clusters"] == 1

    # Progress must remain intact after migration.
    stats = db.get_stats("ALL")
    assert stats["mastered"] == 1
    assert stats["favorite"] == 1

    root_clusters = db.get_clusters(cluster_type="root", min_count=3)
    assert len(root_clusters) == 1
    rc = root_clusters[0]
    assert rc["word_count"] == 4  # act, action, actor, activate
    assert rc["remaining_count"] == 3  # act is mastered

    detail = db.get_cluster_detail(rc["id"])
    assert {w["head_word"].lower() for w in detail["words"]} == {
        "act",
        "action",
        "actor",
        "activate",
    }

    syno_clusters = db.get_clusters(cluster_type="syno", min_count=3)
    assert len(syno_clusters) == 1
    assert syno_clusters[0]["word_count"] == 3  # act, behave, perform


def test_cluster_filters_and_api(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    books = _create_sample_zips(raw_dir)
    db_path = tmp_path / "vocab.db"
    build_database(books, db_path)

    db = VocabDB(db_path)
    api = WordBookAPI(
        db=db,
        autostart=AutoStartManager(store=FakeRegistryStore()),
        launch_target=Path(r"C:\Program Files\WordBook\WordBook.exe"),
    )

    assert len(api.get_clusters("root", "CET4", "A", "", 3, False)) == 1
    assert len(api.get_clusters("root", "CET4", "B", "", 3, False)) == 0
    assert len(api.get_clusters("root", "ALL", "ALL", "演员", 3, False)) == 1

    # Master all 4 words in the root cluster and test hide_completed.
    detail = api.get_cluster_detail(api.get_clusters("root")[0]["id"])
    for w in detail["words"]:
        db.set_mastered(w["id"], True)

    assert len(api.get_clusters("root", "ALL", "ALL", "", 2, True)) == 0
    assert len(api.get_clusters("root", "ALL", "ALL", "", 2, False)) == 1

    # Verify get_word_clusters returns both root and syno clusters for 'act'.
    act_id = next(w["id"] for w in detail["words"] if w["head_word"].lower() == "act")
    linked = api.get_word_clusters(act_id)
    assert {c["cluster_type"] for c in linked} == {"root", "syno"}


def test_confusable_clusters_and_unlimited_query(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    cet4_zip = raw_dir / "cet4.zip"
    with zipfile.ZipFile(cet4_zip, "w") as zf:
        zf.writestr(
            "CET4_2.json",
            "\n".join(
                [
                    _entry("adapt", 1, "适应"),
                    _entry("adopt", 2, "收养"),
                    _entry("adept", 3, "熟练的"),
                    _entry("quiet", 4, "安静的"),
                    _entry("quite", 5, "相当"),
                    _entry(
                        "happy",
                        6,
                        "快乐的",
                        synos=[{"pos": "adj", "tran": "高兴的", "hwds": [{"w": "glad"}, {"w": "joyful"}]}],
                    ),
                    _entry("glad", 7, "高兴的"),
                    _entry("joyful", 8, "愉快的"),
                ]
            ),
        )

    db_path = tmp_path / "vocab.db"
    summary = build_database([("CET4", cet4_zip)], db_path)
    assert summary["confusable_clusters"] >= 2

    db = VocabDB(db_path)
    api = WordBookAPI(
        db=db,
        autostart=AutoStartManager(store=FakeRegistryStore()),
        launch_target=Path(r"C:\Program Files\WordBook\WordBook.exe"),
    )

    conf_clusters = api.get_clusters("confusable", "ALL", "ALL", "", 2, False)
    assert any(
        {"adapt", "adopt", "adept"}.issubset(
            {w["head_word"] for w in api.get_cluster_detail(c["id"])["words"]}
        )
        for c in conf_clusters
    )
    assert any(
        {"quiet", "quite"}.issubset(
            {w["head_word"] for w in api.get_cluster_detail(c["id"])["words"]}
        )
        for c in conf_clusters
    )

    # Filter list_words and get_study_words by relation_filter ('confusable' / 'syno')
    conf_words = api.list_words("all", "ALL", "", "ALL", "confusable")
    conf_set = {w["head_word"] for w in conf_words}
    assert {"adapt", "adopt", "adept", "quiet", "quite"}.issubset(conf_set)
    assert "happy" not in conf_set

    syno_study = api.get_study_words("ALL", "seq", "ALL", "syno")
    assert {w["head_word"] for w in syno_study} == {"happy", "glad", "joyful"}

