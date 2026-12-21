"""Chinese and spelling lookup must work with or without the large ECDICT file."""

import sqlite3

from tests.test_lookup import make_api
from wordbook.search_index import build_index


def sample(folder):
    api = make_api(folder)
    dictionary = folder / "stardict.db"
    with sqlite3.connect(dictionary) as conn:
        conn.execute("""CREATE TABLE stardict(word TEXT COLLATE NOCASE UNIQUE, phonetic TEXT,
                        translation TEXT, definition TEXT, exchange TEXT, frq INT, bnc INT, oxford INT)""")
        conn.executemany("INSERT INTO stardict(word,translation,frq) VALUES(?,?,?)", [
            ("apple pie", "苹果派", 0), ("apple", "n. 苹果, 家伙", 2695),
            ("machine learning", "[计] 机器学习", 0), ("computer", "n. 电脑, 计算机", 589),
            ("receive", "vt. 收到, 接受", 497), ("recieve", "[网络] 收", 0),
            ("environment", "n. 环境", 855), ("beautiful", "a. 美丽的", 992),
            ("banana", "n. 香蕉", 4677), ("study", "n. 学习", 240),
        ])
    build_index(dictionary, folder / "ecdict-search.db")
    return api


def test_reverse_lookup(tmp_path):
    api = sample(tmp_path)
    assert api.lookup(" 苹果 ")["matches"][0]["word"] == "apple"
    assert api.lookup("机器学习")["matches"][0]["word"] == "machine learning"
    assert api.lookup("学习")["matches"][0]["word"] == "study"
    assert api.lookup("电脑")["matches"][0]["word"] == "computer"
    assert api.lookup("机器苹果")["matches"] == []
    assert not api.lookup("苹果%'")["matches"]


def test_spelling(tmp_path):
    api = sample(tmp_path)
    for error, correction in [("aple", "apple"), ("recieve", "receive"),
                              ("enviroment", "environment"), ("beutifl", "beautiful"),
                              ("comxuter", "computer"), ("bananna", "banana")]:
        result = api.lookup(error)
        assert result["matches"][0]["word"] == correction
        assert result["matches"][0]["translation"]
    assert api.lookup("recieve")["entry"]["word"] == "recieve"
    assert api.lookup("APPLE")["entry"]["word"] == "apple"
    assert api.lookup("app")["suggestions"][0] == "apple"
    assert not api.lookup("xyzzyqx")["matches"]


def test_fallback_and_progress(tmp_path):
    api = make_api(tmp_path)
    api.set_deferred(1, True)
    before = api.get_stats()
    assert api.lookup("放弃")["matches"][0]["word"] == "abandon"
    assert api.lookup("abandn")["matches"][0]["word"] == "abandon"
    assert api.get_stats() == before
