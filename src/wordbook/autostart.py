"""Windows startup registry manager for WordBook."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol


RUN_KEY_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_VALUE_NAME = "WordBook"


def login_command(target: Path | str) -> str:
    """Accept the executable path or a quoted Python + script command."""
    command = str(target).strip()
    if not command.startswith('"'):
        command = f'"{command}"'
    return command + " --autostart"


class RegistryStore(Protocol):
    """Minimal registry value adapter for testability."""

    def get_value(self, name: str) -> str | None: ...
    def set_value(self, name: str, value: str) -> None: ...
    def delete_value(self, name: str) -> None: ...


class WinRegStore:
    """HKCU Run key store backed by Python's winreg module."""

    def __init__(self, sub_key: str = RUN_KEY_PATH) -> None:
        self.sub_key = sub_key

    def get_value(self, name: str) -> str | None:
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.sub_key, 0, winreg.KEY_READ) as key:
                value, _ = winreg.QueryValueEx(key, name)
                return str(value)
        except FileNotFoundError:
            return None

    def set_value(self, name: str, value: str) -> None:
        import winreg

        with winreg.CreateKeyEx(
            winreg.HKEY_CURRENT_USER, self.sub_key, 0, winreg.KEY_SET_VALUE
        ) as key:
            winreg.SetValueEx(key, name, 0, winreg.REG_SZ, value)

    def delete_value(self, name: str) -> None:
        import winreg

        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER, self.sub_key, 0, winreg.KEY_SET_VALUE
            ) as key:
                winreg.DeleteValue(key, name)
        except FileNotFoundError:
            return


class AutoStartManager:
    """Manage Windows user-level auto-start registration."""

    def __init__(
        self,
        store: RegistryStore | None = None,
        value_name: str = APP_VALUE_NAME,
    ) -> None:
        self.store = store or WinRegStore()
        self.value_name = value_name

    def is_enabled(self) -> bool:
        """Return True if the auto-start registry entry is currently set."""
        return bool(self.store.get_value(self.value_name))

    def enable(self, command_or_exe: Path | str) -> None:
        """Register the application to run at Windows login."""
        if isinstance(command_or_exe, Path):
            cmd = f'"{command_or_exe}"'
        else:
            raw = command_or_exe.strip()
            cmd = raw if raw.startswith('"') else f'"{raw}"'
        self.store.set_value(self.value_name, cmd)

    def disable(self) -> None:
        """Remove the application from Windows login startup."""
        self.store.delete_value(self.value_name)

    def set_enabled(self, enabled: bool, command_or_exe: Path | str) -> bool:
        """Enable or disable auto-start and return the resulting state."""
        if enabled:
            self.enable(command_or_exe)
        else:
            self.disable()
        return self.is_enabled()
