"""Tests for WordBook pywebview JS-Python API bridge."""

from pathlib import Path

from tests.test_autostart import FakeRegistryStore
from tests.test_db import _seed_db
from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB


def test_api_bootstrap_master_favorite_and_autostart(tmp_path: Path):
    db_path = tmp_path / "vocab.db"
    _seed_db(db_path)
    db = VocabDB(db_path)
    autostart = AutoStartManager(store=FakeRegistryStore())
    api = WordBookAPI(
        db=db,
        autostart=autostart,
        launch_target=Path(r"C:\Program Files\WordBook\WordBook.exe"),
    )

    boot = api.get_bootstrap_state()
    assert boot["autostart_enabled"] is False
    assert boot["settings"]["show_chinese"] == "1"
    assert boot["stats"]["total"] == 3
    assert boot["stats"]["remaining"] == 3

    study = api.get_study_words("CET4", "seq")
    assert [w["head_word"] for w in study] == ["abandon", "campus"]

    res_master = api.set_mastered(study[0]["id"], True, "CET4")
    assert res_master["result"]["is_mastered"] is True
    assert res_master["stats"]["remaining"] == 1
    assert res_master["stats"]["mastered"] == 1

    study_after = api.get_study_words("CET4", "seq")
    assert [w["head_word"] for w in study_after] == ["campus"]

    res_fav = api.set_favorite(study_after[0]["id"], True, "CET4")
    assert res_fav["result"]["is_favorite"] is True
    assert res_fav["stats"]["favorite"] == 1

    fav_list = api.list_words("favorite", "CET4", "")
    assert [w["head_word"] for w in fav_list] == ["campus"]

    toggle_on = api.set_autostart(True)
    assert toggle_on == {"ok": True, "enabled": True}
    assert autostart.is_enabled() is True

    toggle_off = api.set_autostart(False)
    assert toggle_off == {"ok": True, "enabled": False}
    assert autostart.is_enabled() is False

    c_words = api.list_words("all", "CET4", "", "C")
    assert [w["head_word"] for w in c_words] == ["campus"]

    c_study = api.get_study_words("CET4", "seq", "C")
    assert [w["head_word"] for w in c_study] == ["campus"]

