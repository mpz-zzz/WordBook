"""Cross-book meaning merge and optional dictionary enrichment."""
import json
import sqlite3
import zipfile

from scripts.build_vocab_db import build_database
from wordbook.db import VocabDB
from wordbook.meanings import merge_meanings


def entry(pos, text):
    return {"pos": pos, "tranCn": text}


def archive(folder, name, word, trans):
    path = folder / (name + ".zip")
    raw = {"wordRank": 1, "headWord": word, "content": {"word": {"content": {"trans": trans}}}}
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(name + ".json", json.dumps(raw))
    return name, path


def test_multiple_books_without_dictionary(tmp_path):
    path = tmp_path / "vocab.db"
    books = [archive(tmp_path, "CET6", "sandwich", [entry("v", "夹入，挤进")]),
             archive(tmp_path, "KaoYan", "Sandwich", [entry("vt", "夹入；挤进"), entry("n", "三明治")])]
    result = build_database(books, path)
    assert result["unique_words"] == 1
    assert result["dictionary_matches"] == 0
    db = VocabDB(path)
    assert db.get_study_words("CET6")[0]["trans"] == db.get_study_words("KaoYan")[0]["trans"]
    assert {t["pos"]: t["tranCn"] for t in db.get_study_words("CET6")[0]["trans"]} == {
        "v": "夹入；挤进", "n": "三明治"}
    assert db.list_words("all", "CET6", query="三明治")[0]["head_word"] == "sandwich"


def test_dictionary_extension_is_repeatable_and_exact(tmp_path):
    old = tmp_path / "vocab.db"
    books = [archive(tmp_path, "CET6", "Sandwich", [entry("v", "夹入，挤进")])]
    build_database(books, old)
    db = VocabDB(old)
    db.set_favorite(1, True)
    db.save_word_note("sandwich", "test")
    with sqlite3.connect(tmp_path / "stardict.db") as c:
        c.execute("CREATE TABLE stardict(word TEXT, translation TEXT)")
        c.executemany("INSERT INTO stardict VALUES(?,?)", [
            ("sandwiches", "n. 错误匹配"), ("sandwich", "n. 三明治, 夹心面包, 夹层板\nvt. 夹入\n[计] 测试术语")])
    results = []
    for i in range(2):
        target = tmp_path / f"upgrade{i}.db"
        assert build_database(books, target, extend_from=old)["dictionary_matches"] == 1
        db = VocabDB(target)
        word, = db.list_words("favorite", "CET6")
        assert db.word_notes() == {"sandwich": "test"}
        assert word["id"] == 1
        results.append(word["trans"])
        old = target
    assert results[0] == results[1]
    assert entry("n", "三明治；夹心面包") in results[0]
    assert entry("v", "夹入；挤进") in results[0]
    assert [t["tranCn"] for t in results[0] if t.get("more")] == ["夹层板", "[计] 测试术语"]


def test_preserves_hints_and_groups_aliases():
    books = [[entry("a", "清晰的，清楚的"), entry("vt", "转移（注意力、兴趣等）；移动")],
             [entry("adj", "清晰的；清楚的"), entry("v", "移动，转移(注意力、兴趣等)")]]
    trans = merge_meanings(books, "a. 清楚的, 清晰的\n[医] 特殊含义")
    assert entry("adj", "清楚的；清晰的") in trans
    assert entry("v", "转移（注意力、兴趣等）；移动") in trans
    assert trans[-1] == {**entry("", "[医] 特殊含义"), "more": True}
