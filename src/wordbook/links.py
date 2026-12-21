"""Personal word links. Groups are the connected components of the saved pairs."""

import sqlite3
from collections import defaultdict
from contextlib import closing
from pathlib import Path

from wordbook.dictionary import lookup, normalize_query


def _key(word):
    return normalize_query(word).casefold()


class PersonalLinks:
    def __init__(self, vocab: Path):
        self.vocab = vocab
        self.path = vocab.with_name("associations.db")

    def groups(self):
        if not self.path.exists():
            return []
        with closing(sqlite3.connect(self.path)) as db:
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='links'").fetchone():
                return []
            nodes = {}
            neighbors = defaultdict(list)
            edges = defaultdict(list)
            for row in db.execute("""
                SELECT a, b, note, x.word, x.meaning, y.word, y.meaning
                FROM links JOIN entries x ON x.key=a JOIN entries y ON y.key=b
                ORDER BY links.rowid
            """):
                a, b, note, first, m1, second, m2 = row
                nodes[a] = {"key": a, "word": first, "meaning": m1}
                nodes[b] = {"key": b, "word": second, "meaning": m2}
                neighbors[a].append(b)
                neighbors[b].append(a)
                edges[a].append({"a": a, "b": b, "note": note})

        groups = []
        seen = set()
        for root in nodes:
            if root in seen:
                continue
            queue = [root]
            seen.add(root)
            pairs = []
            for key in queue:
                pairs.extend(edges[key])
                for other in neighbors[key]:
                    if other not in seen:
                        seen.add(other)
                        queue.append(other)
            groups.append({"members": [nodes[k] for k in queue], "edges": pairs})
        return groups

    def save(self, word, other, note):
        a, b = _key(word), _key(other)
        if not a or not b or a == b or len(note) > 500:
            raise ValueError("请选择两个不同的单词，说明最多 500 字。")
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS entries(key TEXT PRIMARY KEY, word TEXT, meaning TEXT)")
            db.execute("""CREATE TABLE IF NOT EXISTS links(
                a TEXT NOT NULL, b TEXT NOT NULL, note TEXT NOT NULL,
                PRIMARY KEY(a, b), CHECK(a < b))""")
            # Keep short definitions so saved groups also work without the optional dictionary.
            for key, text in ((a, word), (b, other)):
                if db.execute("SELECT 1 FROM entries WHERE key=?", (key,)).fetchone():
                    continue
                entry = lookup(self.vocab, text)["entry"]
                if not entry or _key(entry["word"]) != key:
                    raise ValueError("找不到该单词，请从搜索结果中选择。")
                meaning = entry["translation"] or entry["definition"]
                db.execute("INSERT OR IGNORE INTO entries VALUES(?,?,?)",
                           (key, entry["word"], meaning[:500]))
            db.execute("""INSERT INTO links VALUES(?,?,?)
                          ON CONFLICT(a,b) DO UPDATE SET note=excluded.note""",
                       (*sorted((a, b)), note.strip()))
        return self.groups()

    def remove(self, word, other):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("DELETE FROM links WHERE a=? AND b=?", sorted((_key(word), _key(other))))
            db.execute("DELETE FROM entries WHERE key NOT IN (SELECT a FROM links UNION SELECT b FROM links)")
        return self.groups()
