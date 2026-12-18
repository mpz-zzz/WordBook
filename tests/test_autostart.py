"""Tests for Windows auto-start registry manager."""

from pathlib import Path

from wordbook.autostart import AutoStartManager


class FakeRegistryStore:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}

    def get_value(self, name: str) -> str | None:
        return self.values.get(name)

    def set_value(self, name: str, value: str) -> None:
        self.values[name] = value

    def delete_value(self, name: str) -> None:
        self.values.pop(name, None)


def test_autostart_enable_disable_and_status():
    store = FakeRegistryStore()
    mgr = AutoStartManager(store=store)
    exe_path = Path(r"C:\Program Files\WordBook\WordBook.exe")

    assert mgr.is_enabled() is False

    mgr.enable(exe_path)
    assert mgr.is_enabled() is True
    assert store.get_value("WordBook") == '"C:\\Program Files\\WordBook\\WordBook.exe"'

    mgr.disable()
    assert mgr.is_enabled() is False

    # Disabling again when already absent should be a safe no-op.
    mgr.disable()
    assert mgr.is_enabled() is False


def test_autostart_set_enabled_toggles():
    store = FakeRegistryStore()
    mgr = AutoStartManager(store=store)
    exe_path = Path(r"C:\Program Files\WordBook\WordBook.exe")

    assert mgr.set_enabled(True, exe_path) is True
    assert mgr.is_enabled() is True

    assert mgr.set_enabled(False, exe_path) is False
    assert mgr.is_enabled() is False
