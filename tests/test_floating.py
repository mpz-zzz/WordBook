"""Desktop button placement and Windows startup, without modifying Windows."""
from pathlib import Path
from unittest.mock import Mock

from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager, login_command
from wordbook.floating import FloatingButton, restore_position


def test_restore_on_left_display_or_after_unplug():
    screens = [(0, 0, 1920, 1040), (-1280, 30, 0, 1024)]
    assert restore_position("[-600, 80]", screens, 52) == (-600, 80)
    assert restore_position("[-600, 80]", screens[:1], 52) == (0, 80)
    assert restore_position("[2100, 9999]", screens, 52) == (1868, 988)
    assert restore_position("[-1400, 0]", screens, 52) == (-1280, 30)


def test_invalid_position_defaults_to_right_center():
    for value in (None, "", "null", "[0]", "[true,0]", '["a",42]', "{}"):
        assert restore_position(value, [(0, 0, 1600, 900)], 50) == (1525, 425)


def test_login_toggle_and_upgrade(tmp_path):
    target = Path("Word Book") / "WordBook.exe"
    expected = f'"{target}" --autostart'
    assert login_command(target) == expected
    assert login_command('"pythonw.exe" "my app.py"') == '"pythonw.exe" "my app.py" --autostart'
    store = Mock()
    store.get_value.return_value = None
    button = Mock()
    button.set_enabled.return_value = {"ok": True, "enabled": True}
    api = WordBookAPI(Mock(db_path=tmp_path/"vocab.db"), AutoStartManager(store), target, button)
    api.set_floating(True)
    store.set_value.assert_not_called()
    store.get_value.return_value = f'"{target}"'
    api.set_floating(True)
    store.set_value.assert_called_once_with("WordBook", expected)
    store.reset_mock()
    api.set_autostart(True)
    store.set_value.assert_called_once_with("WordBook", expected)
    api.set_autostart(False)
    store.delete_value.assert_called_once_with("WordBook")


def test_button_toggles_visible_window_but_restores_minimized():
    button = FloatingButton(Mock(), None, None)
    button.forms = Mock()
    button.main = Mock(Visible=True, IsDisposed=False)
    button.show_main = Mock()
    event = Mock(Button=button.forms.MouseButtons.Left)
    sender = Mock()

    def click():
        button._down(sender, event)
        button._up(sender, event)

    click()
    button.main.Hide.assert_called_once_with()
    button.show_main.assert_not_called()
    button.main.Visible = False
    click()
    button.show_main.assert_called_once_with()
    button.main.Visible = True
    button.main.WindowState = button.forms.FormWindowState.Minimized
    click()
    assert button.show_main.call_count == 2
    button.main.Hide.assert_called_once_with()
    button._open(None, None)
    assert button.show_main.call_count == 3


def test_show_main_maximizes_hidden_and_minimized_windows():
    button = FloatingButton(Mock(), None, None)
    button.forms = Mock()
    states = button.forms.FormWindowState
    for initial in (states.Normal, states.Minimized):
        button.main = Mock(IsDisposed=False, WindowState=initial)
        button.waiting_for_open = True
        button.show_main()
        assert button.main.WindowState == states.Maximized
        assert not button.waiting_for_open
        button.main.Show.assert_called_once_with()
        button.main.Activate.assert_called_once_with()
