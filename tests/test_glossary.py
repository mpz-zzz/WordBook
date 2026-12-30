import json
import sqlite3
from contextlib import closing
import pytest
from wordbook.db import VocabDB
from wordbook.glossary import batch_id, Glossary, parse_data
from wordbook.dictionary import lookup
from tests.test_db import _seed_db


def batch(values):
    return {"name": f"batch_0001_{batch_id(values)}.json", "text": json.dumps(values, ensure_ascii=False)}


def item(text):
    return {"core": "中途停止", "main": [["v", text]], "extra": [["v", "放纵自己"]]}


def test_export_round_trip(tmp_path):
    from pathlib import Path
    g = Glossary(tmp_path, ["abandon", "campus", "unknown-local"])
    g.save_personal("abandon", item("个人释义"))
    g.batches([batch({"campus": item("校园")})], True)
    files_before = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    result = g.export_templates(tmp_path, ["campus", "abandon", "campus", "unknown-local"])
    assert result["words"] == 3 and result["files"] == 1
    assert all((tmp_path / k).read_bytes() == v for k, v in files_before.items())
    path = Path(result["path"])
    assert (path / "AI校订提示词.txt").is_file()
    template, = path.glob("*.json")
    data = parse_data(template.read_text("utf8"), g.known, batch=template.name)
    assert data == {"abandon": item("个人释义"), "campus": item("校园"), "unknown-local": None}
    data["campus"] = item("校区")
    uploaded = [{"name": template.name, "text": json.dumps(data)}]
    assert g.batches(uploaded)["protected"] == 1
    assert g.entries["campus"] == item("校园")
    g.batches(uploaded, True)
    assert g.entries["abandon"] == item("个人释义")
    assert g.entries["campus"] == item("校区")
    g.undo()
    assert g.entries["campus"] == item("校园")


def test_export_batches_and_rejections(tmp_path):
    from pathlib import Path
    words = [f"word {i}" for i in range(101)]
    g = Glossary(tmp_path, words)
    for invalid in ([], ["outside"], "abc", [False], [None]):
        with pytest.raises(ValueError):
            g.export_templates(tmp_path, invalid)
    assert not list(tmp_path.iterdir())
    a, b = [g.export_templates(tmp_path, words, False) for _ in range(2)]
    assert a["path"] != b["path"] and a["files"] == 3
    files = [{"name": p.name, "text": p.read_text("utf8")} for p in Path(a["path"]).glob("*.json")]
    assert g.batches(files)["skipped"] == len(words)
    assert not g.path.exists()


def test_builtin_only_lookup_and_search(tmp_path):
    path = tmp_path / "vocab.db"
    _seed_db(path)
    with closing(sqlite3.connect(path)) as db:
        db.execute("UPDATE words SET trans_json = '[]'")
        db.commit()
    vocab = VocabDB(path)
    assert "放弃" in lookup(path, "abandon")["entry"]["translation"]
    assert any(m["word"] == "abandon" for m in lookup(path, "放弃")["matches"])
    assert vocab.list_words(query="放弃")[0]["head_word"] == "abandon"


def test_import_search_undo_and_personal(tmp_path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)
    g = db.glossary
    first = [batch({"abandon": item("遗弃"), "campus": None})]
    assert g.batches(first)["skipped"] == 1
    assert not g.path.exists()
    assert g.batches(first, True)["replaced"] == 1
    assert not g.batches(first, True)["new"]
    for q in ("放弃", "遗弃", "中途停止", "放纵自己"):
        assert db.list_words(query=q)[0]["head_word"] == "abandon"
        assert any(r["word"] == "abandon" for r in g.lookup(q, lookup(db_path, q))["matches"])
    assert "遗弃" in g.lookup("Abandon", lookup(db_path, "Abandon"))["entry"]["revised"]
    assert db.list_words(query="abandon")[0]["trans"][0]["tranCn"] == "放弃；抛弃"
    g.save_personal("abandon", item("个人修正"))
    assert g.batches([batch({"abandon": item("抛下")})], True)["protected"] == 1
    g = VocabDB(db_path).glossary
    assert g.entries["abandon"] == item("个人修正")
    g.undo()
    assert g.entries["abandon"] == item("个人修正")
    g.save_personal("abandon", None)
    assert g.entries["abandon"] == item("遗弃")
    assert not g.previous.exists()


def test_batch_whitelist_and_atomicity(tmp_path):
    g = Glossary(tmp_path, ["abandon", "campus"])
    valid = batch({"campus": item("校园")})
    for bad in (item("word"), item("中文<script>"), dict(item("测试"), note="无关"),
                dict(item("测试"), main=[]), dict(item("测试"), main=[["other", "测试"]]),
                dict(item("测试"), extra=[["v", "测试"]])):
        with pytest.raises(ValueError):
            g.batches([valid, batch({"abandon": bad})], True)
    for wrong in (batch({"unknown": item("测试")}), valid,
                  dict(valid, text="{}"), dict(valid, text='{"campus":null,"campus":null}')):
        with pytest.raises(ValueError):
            g.batches([valid, wrong], True)
    assert g.entries == g.builtin and not g.path.exists()
    with pytest.raises(ValueError):
        parse_data('{"abandon":null}',g.known,batch=valid["name"])


def test_corrupt_import_file_keeps_original_and_protects_user_data(tmp_path):
    (tmp_path/"meanings.json").write_text("{", "utf8")
    g = Glossary(tmp_path, ["abandon"])
    assert g.errors and g.entries == g.builtin and "abandon" in g.entries
    with pytest.raises(ValueError):
        g.batches([batch({"abandon": item("放弃")})], True)
    assert g.path.read_text("utf8") == "{"


def test_builtin_without_import_and_rollback(tmp_path):
    words = ["commit", "downplay", "sandwich", "aie", "private-word"]
    g = Glossary(tmp_path, words)
    assert not g.errors and not list(tmp_path.iterdir())
    assert g.snapshot()["builtin"] == 4 and g.snapshot()["total"] == 5
    assert "自杀" not in g.search["commit"] and "三明治" in g.search["sandwich"]
    assert "淡化" in g.search["downplay"]
    assert "aie" in g.entries and "private-word" not in g.entries
    base = g.entries["downplay"]
    assert g.batches([batch({"downplay": base})], True)["unchanged"] == 1
    assert not g.path.exists() and not g.snapshot()["canUndo"]
    g.batches([batch({"downplay": item("替换")})], True)
    assert set(json.loads(g.path.read_text("utf8"))) == {"downplay"}
    g.save_personal("downplay", item("个人修正"))
    g = Glossary(tmp_path, words)
    g.undo()
    assert g.entries["downplay"] == item("个人修正")
    g.save_personal("downplay", None)
    assert Glossary(tmp_path, words).entries["downplay"] == base
