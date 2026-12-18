"""Application entrypoint for WordBook desktop app."""

from __future__ import annotations

import ctypes
import sys
from pathlib import Path

import webview

from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB


def resolve_runtime_paths() -> tuple[Path, Path, Path | str]:
    """Return (ui_dir, db_path, autostart_launch_target) for frozen or dev mode."""
    if getattr(sys, "frozen", False):
        exe_path = Path(sys.executable).resolve()
        app_dir = exe_path.parent
        bundle_dir = Path(getattr(sys, "_MEIPASS", app_dir))
        ui_dir = bundle_dir / "wordbook" / "ui"
        db_path = app_dir / "data" / "vocab.db"
        launch_target: Path | str = exe_path
    else:
        repo_root = Path(__file__).resolve().parents[2]
        ui_dir = Path(__file__).resolve().parent / "ui"
        db_path = repo_root / "data" / "vocab.db"
        runner = repo_root / "run_wordbook.py"
        python_exe = Path(sys.executable).resolve()
        pythonw_exe = python_exe.with_name("pythonw.exe")
        py_bin = pythonw_exe if pythonw_exe.exists() else python_exe
        launch_target = f'"{py_bin}" "{runner}"'
    return ui_dir, db_path, launch_target


def _show_error_dialog(title: str, message: str) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
    except Exception:
        print(f"{title}: {message}", file=sys.stderr)


def main() -> None:
    ui_dir, db_path, launch_target = resolve_runtime_paths()
    index_html = ui_dir / "index.html"

    if not db_path.exists():
        _show_error_dialog(
            "WordBook 启动失败",
            f"未找到词库文件：\n{db_path}\n\n请确认 data\\vocab.db 与程序在同一目录下。",
        )
        sys.exit(1)

    if not index_html.exists():
        _show_error_dialog(
            "WordBook 启动失败",
            f"未找到界面资源文件：\n{index_html}",
        )
        sys.exit(1)

    db = VocabDB(db_path)
    autostart = AutoStartManager()
    api = WordBookAPI(db=db, autostart=autostart, launch_target=launch_target)

    webview.create_window(
        title="WordBook · 四六级 / 考研背单词",
        url=index_html.as_uri(),
        js_api=api,
        width=1120,
        height=760,
        min_size=(880, 620),
    )
    webview.start(debug=False)


if __name__ == "__main__":
    main()
