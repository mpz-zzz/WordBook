"""Application entrypoint for WordBook desktop app."""

from __future__ import annotations

import ctypes
import sys
import sqlite3
from threading import Event, Thread
from pathlib import Path

import webview

from wordbook.api import WordBookAPI
from wordbook.autostart import AutoStartManager
from wordbook.db import VocabDB
from wordbook.floating import FloatingButton, LaunchSignal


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

    try:
        db = VocabDB(db_path)
    except (OSError, sqlite3.Error) as exc:
        _show_error_dialog("WordBook 无法打开词库", f"请检查目录写入权限和磁盘空间。\n{exc}")
        return
    login = "--autostart" in sys.argv[1:]
    signal = LaunchSignal(db_path, login)
    if signal.existing:
        signal.close()
        return
    floating = FloatingButton(db, ui_dir / "wordbook.ico", signal)
    start_hidden = login and floating.enabled
    api = WordBookAPI(db=db, autostart=AutoStartManager(), launch_target=launch_target,
                      floating=floating, quiet_start=start_hidden)

    window = webview.create_window(
        title="WordBook",
        url=index_html.as_uri(),
        js_api=api,
        hidden=start_hidden,
        maximized=True,
        text_select=True,
        width=1120,
        height=760,
        min_size=(880, 620),
    )
    # FormClosing runs on the UI thread. Let the bridge drain pending edits before closing.
    closing = False
    flushed = Event()

    def finish_close():
        try:
            window.evaluate_js("window.flushStudy ? window.flushStudy() : Promise.resolve(true)",
                               lambda _: flushed.set())
            flushed.wait(4)
        finally:
            flushed.set()
            window.destroy()

    def on_closing():
        nonlocal closing
        if floating.enabled and not floating.exiting:
            window.native.Hide()
            return False
        if flushed.is_set() or not window.events.loaded.is_set():
            return True
        if not closing:
            closing = True
            Thread(target=finish_close, daemon=True).start()
        return False

    window.events.closing += on_closing
    window.events.before_show += floating.attach
    try:
        webview.start(debug=False, icon=str(ui_dir / "wordbook.ico"))
    finally:
        signal.close()


if __name__ == "__main__":
    main()
