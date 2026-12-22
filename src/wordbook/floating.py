"""Native Windows launcher. WinForms is imported only after pywebview starts its UI thread."""

import ctypes
import hashlib
import json
import logging
import os
import struct
from pathlib import Path


def restore_position(raw, areas, size):
    """Work areas use desktop pixels, including negative coordinates on other displays."""
    left, top, right, bottom = areas[0]
    try:
        x, y = json.loads(raw)
        if type(x) is not int or type(y) is not int:
            raise ValueError
    except (ValueError, TypeError):
        x, y = right - size * 3 // 2, (top + bottom - size) // 2

    def fit(area):
        l, t, r, b = area
        return max(l, min(x, r - size)), max(t, min(y, b - size))

    return min(map(fit, areas), key=lambda p: (p[0]-x)**2 + (p[1]-y)**2)


class LaunchSignal:
    """One running window per local database. Another launch asks it to come forward."""

    def __init__(self, database: Path, login: bool):
        import ctypes.wintypes as wt

        key = hashlib.sha256(os.path.normcase(str(database.resolve())).encode()).hexdigest()[:32]
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.CreateEventW.argtypes = (wt.LPVOID, wt.BOOL, wt.BOOL, wt.LPCWSTR)
        self.kernel.CreateEventW.restype = wt.HANDLE
        self.kernel.SetEvent.argtypes = (wt.HANDLE,)
        self.kernel.WaitForSingleObject.argtypes = (wt.HANDLE, wt.DWORD)
        self.kernel.CloseHandle.argtypes = (wt.HANDLE,)
        self.handle = self.kernel.CreateEventW(None, False, False, "Local\\WordBook-" + key)
        self.existing = bool(self.handle) and ctypes.get_last_error() == 183
        if self.existing and not login:
            self.kernel.SetEvent(self.handle)

    def requested(self):
        return self.handle and self.kernel.WaitForSingleObject(self.handle, 0) == 0

    def close(self):
        if self.handle:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


class FloatingButton:
    def __init__(self, db, icon, signal):
        self.db, self.icon, self.signal = db, icon, signal
        self.form = self.main = None
        self.enabled = db.get_settings().get("floating_enabled") == "1"
        self.exiting = False
        self.waiting_for_open = False
        self.drag = None
        self.moved = False

    def attach(self, window):
        """before_show runs on the native GUI thread, before a hidden login launch."""
        from System.Windows import Forms

        self.main = window.native
        self.waiting_for_open = window.hidden
        self.forms = Forms
        self.timer = Forms.Timer()
        self.timer.Interval = 500
        self.timer.Tick += self._tick
        self.timer.Start()
        self.main.FormClosed += self._dispose
        self.main.FormClosing += self._system_close
        if self.enabled:
            try:
                self._show_button()
            except Exception:
                logging.exception("Cannot show WordBook floating button")
                self.enabled = False
                window.hidden = False
                self.waiting_for_open = False

    def _system_close(self, sender, args):
        reason = self.forms.CloseReason
        if args.CloseReason == reason.WindowsShutDown:
            self.exiting = True
            args.Cancel = False

    def _tick(self, sender, args):
        if self.exiting:
            return
        if self.signal.requested():
            self.show_main()
        if self.enabled and self.form:
            if self.drag and self.form.Capture:
                return
            self.drag = None
            if not self.form.Visible:
                self.form.Show()
            if self.form.WindowState == self.forms.FormWindowState.Minimized:
                self.form.WindowState = self.forms.FormWindowState.Normal
            # Monitor unplug, taskbar movement and resolution changes.
            if not any(s.WorkingArea.Contains(self.form.Bounds) for s in self.forms.Screen.AllScreens):
                self._place(self.form.Left, self.form.Top)

    def _place(self, x=None, y=None):
        screens = sorted(self.forms.Screen.AllScreens, key=lambda s: not s.Primary)
        areas = [(r.Left, r.Top, r.Right, r.Bottom) for r in (s.WorkingArea for s in screens)]
        raw = self.db.get_settings().get("floating_position") if x is None else json.dumps([x, y])
        self.form.Location = self.drawing.Point(*restore_position(raw, areas, self.form.Width))

    def _show_button(self):
        if self.form is None:
            self._create()
        self._place()
        self.form.Show()

    def _create(self):
        from System import Drawing
        from System.Windows import Forms
        from System.Drawing.Drawing2D import GraphicsPath

        self.drawing, self.forms = Drawing, Forms
        form = Forms.Form()
        form.Text = "WordBook · 悬浮窗"
        form.FormBorderStyle = getattr(Forms.FormBorderStyle, "None")
        form.ShowInTaskbar = False
        form.MinimizeBox = False
        form.MaximizeBox = False
        form.TopMost = True
        form.StartPosition = Forms.FormStartPosition.Manual
        form.AutoScaleMode = getattr(Forms.AutoScaleMode, "None")
        graphics = self.main.CreateGraphics()
        size = round(52 * graphics.DpiX / 96)
        graphics.Dispose()
        form.MinimumSize = form.MaximumSize = Drawing.Size(size, size)
        form.ClientSize = Drawing.Size(size, size)
        form.BackColor = Drawing.Color.White
        form.Cursor = Forms.Cursors.Hand
        outline = GraphicsPath()
        outline.AddEllipse(0, 0, size, size)
        form.Region = Drawing.Region(outline)
        outline.Dispose()
        # Framework Icon.ToBitmap misreads compressed ICO frames. Decode the
        # largest embedded PNG directly to retain the transparent edges.
        from System.IO import MemoryStream
        data = self.icon.read_bytes()
        count = struct.unpack_from("<H", data, 4)[0]
        length, offset = max(struct.unpack_from("<II", data, 14 + i * 16) for i in range(count))
        self.logo_stream = MemoryStream(data[offset:offset + length])
        self.logo = Drawing.Bitmap(self.logo_stream)
        self.border = Drawing.Pen(Drawing.Color.FromArgb(210, 192, 255), max(2, size // 26))
        form.Paint += self._paint
        form.MouseDown += self._down
        form.MouseMove += self._move
        form.MouseUp += self._up
        form.FormClosing += self._button_closing
        self.tip = Forms.ToolTip()
        self.tip.SetToolTip(form, "点击打开或收起 WordBook · 拖动移位 · 右键退出")
        menu = Forms.ContextMenuStrip()
        menu.Items.Add("打开 WordBook").Click += self._open
        menu.Items.Add("退出 WordBook").Click += self._quit
        form.ContextMenuStrip = menu
        self.form = form

    def _paint(self, sender, event):
        from System.Drawing.Drawing2D import SmoothingMode, InterpolationMode

        g, size = event.Graphics, sender.ClientSize.Width
        g.SmoothingMode = SmoothingMode.AntiAlias
        g.InterpolationMode = InterpolationMode.HighQualityBicubic
        inset = max(1, size // 40)
        g.DrawEllipse(self.border, inset, inset, size - 2*inset - 1, size - 2*inset - 1)
        pad = round(size * .14)
        g.DrawImage(self.logo, self.drawing.Rectangle(pad, pad, size-2*pad, size-2*pad))

    def _down(self, sender, e):
        if e.Button == self.forms.MouseButtons.Left:
            self.drag = (e.X, e.Y)
            self.moved = False
            sender.Capture = True

    def _move(self, sender, e):
        if not self.drag or not sender.Capture:
            return
        dx, dy = e.X - self.drag[0], e.Y - self.drag[1]
        if not self.moved and max(abs(dx), abs(dy)) < max(4, sender.Width // 12):
            return
        self.moved = True
        self._place(sender.Left + dx, sender.Top + dy)

    def _up(self, sender, e):
        if not self.drag or e.Button != self.forms.MouseButtons.Left:
            return
        self.drag = None
        sender.Capture = False
        if self.moved:
            try:
                self.db.update_setting("floating_position", json.dumps([sender.Left, sender.Top]))
            except Exception:
                self.forms.MessageBox.Show("位置未保存，请检查数据库写入权限。", "WordBook")
        elif self.main.Visible and self.main.WindowState != self.forms.FormWindowState.Minimized:
            self.main.Hide()
        else:
            self.show_main()

    def show_main(self):
        if self.main.IsDisposed or self.exiting:
            return
        self.waiting_for_open = False
        # Apply before Show so a previously restored window opens maximized.
        self.main.WindowState = self.forms.FormWindowState.Maximized
        self.main.Show()
        self.main.BringToFront()
        self.main.Activate()

    def _open(self, sender, args):
        self.show_main()

    def _quit(self, sender, args):
        self.exiting = True
        self.main.Close()

    def _button_closing(self, sender, args):
        if not self.exiting and args.CloseReason == self.forms.CloseReason.UserClosing:
            args.Cancel = True
            self.show_main()

    def set_enabled(self, enabled):
        """The JS bridge is on a worker thread. Change native forms only on their thread."""
        from System import Action

        result = {"ok": False, "enabled": self.enabled}

        def apply():
            if self.exiting:
                return
            try:
                if enabled:
                    self._show_button()
                    self.main.Activate()
                self.db.update_setting("floating_enabled", "1" if enabled else "0")
                self.enabled = enabled
                if not enabled and self.form:
                    self.form.Hide()
                result.update(ok=True, enabled=enabled)
            except Exception:
                if self.form and not self.enabled:
                    self.form.Hide()
                logging.exception("Could not change floating window preference")

        self.main.Invoke(Action(apply))
        return result

    def _dispose(self, sender, args):
        self.exiting = True
        self.timer.Dispose()
        if self.form:
            self.form.ContextMenuStrip.Dispose()
            self.form.Dispose()
            self.tip.Dispose()
            self.logo.Dispose()
            self.logo_stream.Dispose()
            self.border.Dispose()
