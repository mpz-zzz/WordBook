"""Bundled Chinese glosses, optional imports and personal corrections. Never update the study or dictionary databases."""
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from threading import RLock

POS = "n v adj adv prep pron conj num int aux art det abbr pref suff phr".split()
BATCH = re.compile(r"batch_\d{4}_([0-9a-f]{12})\.json")
HAN = re.compile(r"[\u3400-\u9fff]")
TEXT = re.compile(r"[\u3400-\u9fff0-9 ，。、；：！？（）《》【】“”‘’…—·～\-％/]+")


def batch_id(keys):
    return hashlib.sha256("\n".join(sorted(keys)).encode("utf8")).hexdigest()[:12]


def _unique(pairs):
    obj = {}
    for k, v in pairs:
        if k in obj:
            raise ValueError(f"重复字段或单词 {k[:40]}")
        obj[k] = v
    return obj


def _text(value, limit):
    return (isinstance(value, str) and len(value) <= limit and value == value.strip()
            and HAN.search(value) and TEXT.fullmatch(value))


def validate_entry(entry):
    if not isinstance(entry, dict) or set(entry) != {"core", "main", "extra"}:
        raise ValueError("每词只接受 core、main 和 extra 三个字段")
    if entry["core"] != "" and not _text(entry["core"], 50):
        raise ValueError("核心提示可留空，或填写 50 字以内的中文")
    seen = set()
    for group, minimum, limit in (("main", 1, 6), ("extra", 0, 12)):
        rows = entry[group]
        if not isinstance(rows, list) or not minimum <= len(rows) <= limit:
            raise ValueError(f"{group} 需要 {minimum} 至 {limit} 条释义")
        for row in rows:
            if not isinstance(row, list) or len(row) != 2 or row[0] not in POS:
                raise ValueError(f"{group} 应为词性和中文组成的二元数组，请核对词性")
            if not _text(row[1], 80):
                raise ValueError("每条释义限 80 字，请用中文和中文标点，去掉首尾空格")
            if tuple(row) in seen:
                raise ValueError("请去掉重复释义")
            seen.add(tuple(row))


def parse_data(text, known, *, batch=None):
    try:
        data = json.loads(text.lstrip("\ufeff"), object_pairs_hook=_unique)
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON 格式有误，第 {e.lineno} 行第 {e.colno} 列") from e
    if not isinstance(data, dict):
        raise ValueError("文件顶层必须是单词对象")
    if batch is not None:
        match = BATCH.fullmatch(batch)
        if not match or not data or match[1] != batch_id(data):
            raise ValueError("请保留原批次文件名和全部单词键，不确定的词填 null")
    for word, entry in data.items():
        if known is not None and word not in known:
            raise ValueError(f"当前词库中没有 {word[:40]}")
        if batch is not None and entry is None:
            continue
        try:
            validate_entry(entry)
        except ValueError as e:
            raise ValueError(f"{word} · {e}") from e
    return data


def _write(path, data):
    # Keep the previous file intact if validation, serialization or writing fails.
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
    try:
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf8")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def _plain(entry, extra=False):
    rows = entry["main"] + (entry["extra"] if extra else [])
    return "；".join(f"{pos}. {text}" for pos, text in rows)


def read_builtin_batches(folder, known=None):
    """Validate the complete six-book source, requiring a usable entry for every headword."""
    result = {}
    for path in sorted(folder.glob("batch_*.json")):
        text = path.read_text("utf8")
        rows = parse_data(text, known, batch=path.name)
        overlap = result.keys() & rows.keys()
        if overlap:
            raise ValueError(f"内置释义重复收录 {min(overlap)}")
        result.update(rows)
    if not result or (known is not None and result.keys() != known):
        raise ValueError("内置释义未覆盖全部词头，请检查校订批次")
    for word, entry in result.items():
        if entry is None:
            raise ValueError(f"内置释义缺失 {word}")
    return result


@lru_cache(maxsize=1)
def builtin_glosses():
    if getattr(sys, "frozen", False):
        return json.loads(Path(__file__).with_name("builtin-meanings.json").read_bytes())
    return read_builtin_batches(Path(__file__).resolve().parents[2] / "glossary")


@lru_cache(maxsize=1)
def builtin_translations():
    """Plain text for offline lookup when the study DB has no stored translations."""
    return {key: _plain(entry, True) for key, entry in builtin_glosses().items()}


class Glossary:
    def __init__(self, folder, known):
        self.path = folder / "meanings.json"
        self.previous = folder / "meanings.previous.json"
        self.personal = folder / "personal-meanings.json"
        self.known = frozenset(known)
        self.lock = RLock()
        self.errors = []
        try:
            self.builtin = {k: v for k, v in builtin_glosses().items() if k in self.known}
        except (ValueError, OSError, RecursionError) as exc:
            self.builtin = {}
            self.errors.append(f"内置释义无法读取。{str(exc)[:100]}")
        self.edited = self._load(self.path)
        self.mine = self._load(self.personal)
        self._index()

    def _load(self, path):
        try:
            return parse_data(path.read_text("utf8"), self.known) if path.exists() else {}
        except (ValueError, OSError, RecursionError) as exc:
            self.errors.append(f"{path.name} 无法读取，已使用备用释义。{str(exc)[:100]}")
            return {}

    def _index(self):
        self.revisions = self.builtin | self.edited
        self.entries = self.revisions | self.mine
        self.search = {k: v["core"] + " " + _plain(v, True) for k, v in self.entries.items()}

    def snapshot(self):
        with self.lock:
            return {"entries": self.entries, "personal": list(self.mine),
                    "builtin": len(self.builtin), "count": len(self.revisions), "total": len(self.known), "pos": POS,
                    "canUndo": self.previous.is_file(), "error": " ".join(self.errors)}

    def _check(self):
        if self.errors:
            raise ValueError("请先修复或移走无法读取的释义文件，以免覆盖")

    def batches(self, files, apply=False):
        with self.lock:
            self._check()
            if not isinstance(files, list) or not files:
                raise ValueError("请选择校订结果文件")
            all_rows = {}
            for file in files:
                name = file["name"]
                try:
                    rows = parse_data(file["text"], self.known, batch=name)
                    overlap = all_rows.keys() & rows.keys()
                    if overlap:
                        raise ValueError(f"多个批次包含同一单词 {min(overlap)}")
                    all_rows.update(rows)
                except ValueError as e:
                    raise ValueError(f"{name[:60]} · {e}") from e
            updates = {k: v for k, v in all_rows.items() if v is not None}
            changed = {k: v for k, v in updates.items() if v != self.revisions.get(k)}
            replaced = len(changed.keys() & self.revisions.keys())
            if apply and changed:
                merged = self.edited | changed
                _write(self.previous, self.edited)
                _write(self.path, merged)
                self.edited = merged
                self._index()
            return {"new": len(changed) - replaced, "replaced": replaced,
                    "skipped": len(all_rows) - len(updates), "unchanged": len(updates) - len(changed),
                    "protected": len(changed.keys() & self.mine.keys()),
                    "preview": dict(list(changed.items())[:6])}

    def undo(self):
        with self.lock:
            self._check()
            if not self.previous.is_file():
                raise ValueError("暂无可撤销的导入")
            old = parse_data(self.previous.read_text("utf8"), self.known)
            os.replace(self.previous, self.path)
            self.edited = old
            self._index()

    def save_personal(self, word, entry):
        with self.lock:
            self._check()
            if word not in self.known:
                raise ValueError("词条不在当前词库中")
            updated = self.mine.copy()
            if entry is None:
                updated.pop(word, None)
            else:
                validate_entry(entry)
                updated[word] = entry
            _write(self.personal, updated)
            self.mine = updated
            self._index()

    def lookup(self, query, result):
        # Retain ECDICT and custom vocabulary matches, even when revisions exist.
        entries = self.entries
        key = query.strip().lower()
        if result["entry"] and key in entries:
            result["entry"]["revised"] = _plain(entries[key], True)
        if key and HAN.search(key) and entries:
            found = [(text.index(key), word) for word, text in self.search.items() if key in text]
            seen = {r["word"].lower(): r for r in result["matches"]}
            for _, word in sorted(found):
                if word not in entries:
                    continue
                entry = entries[word]
                gloss = _plain(entry, True)
                if key in entry["core"]:
                    gloss = entry["core"] + "；" + gloss
                if word in seen:
                    seen[word]["translation"] = gloss
                elif len(result["matches"]) < 16:
                    result["matches"].append({"word": word, "translation": gloss})
        return result
