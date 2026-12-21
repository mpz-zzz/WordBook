"""Rebuildable, offline search index for ECDICT. The source database stays read-only."""

import re
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

HAN = re.compile(r"[\u3400-\u9fff]+")
ENGLISH = re.compile(r"[a-z]{3,40}")
VERSION = 1


def trigrams(word: str):
    padded = "0" + word + "0"
    return [padded[i:i + 3] for i in range(len(word))]


def _tokens(word, translation, common):
    tokens = ["common"] if common else []
    for run in HAN.findall(translation or ""):
        tokens.extend(run)
        tokens.extend(a + b for a, b in zip(run, run[1:]))
    word = word.lower()
    if ENGLISH.fullmatch(word):
        tokens.extend(trigrams(word))
        if len(word) <= 7:
            tokens.extend(a + b for a, b in zip(word, word[1:]))
    return " ".join(tokens)


def fingerprint(path):
    stat = path.stat()
    return str((VERSION, stat.st_size, stat.st_mtime_ns))


def build_index(dictionary: Path, target: Path):
    """Create a contentless index, publishing only after a successful complete build."""
    stamp = fingerprint(dictionary)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        output = Path(temp) / "search.db"
        with closing(sqlite3.connect(dictionary.resolve().as_uri() + "?mode=ro", uri=True)) as src, \
                closing(sqlite3.connect(output)) as db:
            src.execute("PRAGMA trusted_schema = OFF")
            db.execute("PRAGMA journal_mode = OFF")
            db.execute("PRAGMA synchronous = OFF")
            db.execute("PRAGMA cache_size = -65536")
            db.execute("CREATE TABLE metadata (source TEXT)")
            db.execute("INSERT INTO metadata VALUES (?)", (stamp,))
            db.execute("""CREATE VIRTUAL TABLE terms USING fts5(
                tokens, tokenize='ascii', content='', detail=none, columnsize=0)""")
            rows = src.execute("""SELECT rowid, word, translation, (frq > 0 OR bnc > 0 OR oxford = 1)
                                  FROM stardict ORDER BY rowid""")
            db.executemany("INSERT INTO terms(rowid, tokens) VALUES (?, ?)",
                           ((i, _tokens(w, t, c)) for i, w, t, c in rows))
            db.execute("INSERT INTO terms(terms) VALUES ('optimize')")
            db.commit()
        if stamp != fingerprint(dictionary):
            raise OSError("Dictionary changed during indexing")
        output.replace(target)
