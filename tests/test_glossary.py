import json
import pytest
from wordbook.db import VocabDB
from wordbook.glossary import batch_id, Glossary, parse_data
from wordbook.dictionary import lookup
from tests.test_db import _seed_db


def batch(values):
    return {"name": f"batch_0001_{batch_id(values)}.json", "text": json.dumps(values, ensure_ascii=False)}


def item(text):
    return {"core": "中途停止", "main": [["v", text]], "extra": [["v", "放纵自己"]]}


def test_import_search_undo_and_personal(tmp_path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)
    g = db.glossary
    first = [batch({"abandon": item("遗弃"), "campus": None})]
    assert g.batches(first)["skipped"] == 1
    assert not g.path.exists()
    assert g.batches(first, True)["new"] == 1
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
    assert not g.entries and not g.path.exists()
    with pytest.raises(ValueError):
        parse_data('{"abandon":null}',g.known,batch=valid["name"])


def test_corrupt_import_file_keeps_original_and_protects_user_data(tmp_path):
    (tmp_path/"meanings.json").write_text("{", "utf8")
    g = Glossary(tmp_path, ["abandon"])
    assert g.errors and not g.entries
    with pytest.raises(ValueError):
        g.batches([batch({"abandon": item("放弃")})], True)
    assert g.path.read_text("utf8") == "{"
