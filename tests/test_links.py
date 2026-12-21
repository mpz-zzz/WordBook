import sqlite3

import pytest

from tests.test_lookup import make_api
from wordbook.links import PersonalLinks


def test_groups_merge_split_and_survive_restart(tmp_path):
    api = make_api(tmp_path)
    with sqlite3.connect(tmp_path / "stardict.db") as db:
        db.execute("""CREATE TABLE stardict(word TEXT COLLATE NOCASE UNIQUE, phonetic TEXT,
                        translation TEXT, definition TEXT, exchange TEXT)""")
        db.executemany("INSERT INTO stardict(word,translation) VALUES(?,?)",
                       [("beside", "旁边"), ("behind", "后面"), ("before", "前面")])
    before = api.get_stats()
    assert api.get_personal_groups() == []
    api.save_link("beside", "behind", "方位")
    group, = api.save_link("BEHIND", " beside ", "  旁边与后面  ")
    assert len(group["edges"]) == 1
    assert group["edges"][0]["note"] == "旁边与后面"
    group, = api.save_link("before", "behind", "前后")
    assert len(group["members"]) == 3
    assert len(api.save_link("abandon", "campus", "")) == 2
    merged, = api.save_link("campus", "beside", "")
    assert len(merged["members"]) == 5
    assert len(merged["edges"]) == 4
    assert api.get_stats() == before
    restarted = PersonalLinks(tmp_path / "vocab.db")
    assert restarted.groups() == [merged]
    groups = restarted.remove("beside", "campus")
    assert sorted(len(g["members"]) for g in groups) == [2, 3]
    assert len(api.remove_link("campus", "abandon")) == 1
    api.remove_link("behind", "before")
    group_without_before, = api.get_personal_groups()
    assert group_without_before["edges"][0]["note"] == "旁边与后面"
    assert len(group_without_before["members"]) == 2


def test_validate_and_remove_cycle(tmp_path):
    api = make_api(tmp_path)
    for a, b, note in [("", "campus", ""), ("campus", " Campus", ""),
                       ("campus", "missing", ""), ("campus", "abandon", "a"*501)]:
        with pytest.raises(ValueError):
            api.save_link(a, b, note)
    assert api.get_personal_groups() == []
    api.save_link("campus", "abandon", "1")
    api.save_link("abandon", "benevolent", "2")
    api.save_link("benevolent", "campus", "3")
    group, = api.remove_link("campus", "benevolent")
    assert len(group["members"]) == 3
    assert sorted(e["note"] for e in group["edges"]) == ["1", "2"]
    api.remove_link("campus", "abandon")
    assert api.remove_link("abandon", "benevolent") == []
