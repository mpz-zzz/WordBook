"""Rank offline Chinese glosses and near spellings without changing the study queue."""

import json
import re
import sqlite3
from collections import Counter
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from threading import Lock, Thread

from wordbook.glossary import builtin_translations
from wordbook.search_index import ENGLISH, HAN, build_index, fingerprint, trigrams

_build_lock = Lock()
_building = set()


def _ensure_index(dictionary: Path, index: Path):
    """A replacement dictionary may need a fresh index. Never block the UI on a build."""
    def worker():
        try:
            build_index(dictionary, index)
        except (OSError, sqlite3.Error):
            pass
        finally:
            with _build_lock:
                _building.discard(index)

    with _build_lock:
        if index not in _building:
            _building.add(index)
            Thread(target=worker, daemon=True).start()


def _distance(a, b):
    """Edit distance including adjacent letter swaps."""
    previous = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            cost = min(previous[j] + 1, row[-1] + 1, previous[j-1] + (x != y))
            if i > 1 and j > 1 and x == b[j-2] and a[i-2] == y:
                cost = min(cost, older[j-2] + 1)
            row.append(cost)
        older, previous = previous, row
    return previous[-1]


@lru_cache(maxsize=2)
def _common(index, stamp):
    with closing(sqlite3.connect(index.as_uri() + "?mode=ro", uri=True)) as db:
        return frozenset(i for i, in db.execute("SELECT rowid FROM terms WHERE terms MATCH 'common'"))


def _candidate_ids(db, index, stamp, q, chinese):
    def ids(match, limit=-1):
        rows = db.execute("SELECT rowid FROM terms WHERE terms MATCH ? LIMIT ?", (match, limit))
        return (i for i, in rows)

    if chinese:
        # Only Han tokens enter MATCH. The original string is checked again below.
        longest = max(HAN.findall(q), key=len)
        terms = " ".join(a + b for a, b in zip(longest, longest[1:])) or longest
        return set(ids("common " + terms, 700)).union(ids(terms, 600))

    grams = set(trigrams(q))
    if len(q) <= 4:
        grams.update(a + b for a, b in zip(q, q[1:]))
    counts = Counter()
    for gram in grams:
        counts.update(ids(gram))
    common = _common(index, stamp)
    popular = Counter({key: counts[key] for key in counts.keys() & common})
    return {key for key, _ in counts.most_common(150) + popular.most_common(150)}


def _candidates(dictionary, q, chinese, result):
    index = dictionary.with_name("ecdict-search.db")
    stamp = fingerprint(dictionary)
    keys = None
    if index.is_file():
        try:
            with closing(sqlite3.connect(index.as_uri() + "?mode=ro", uri=True)) as db:
                db.execute("PRAGMA trusted_schema=OFF")
                if db.execute("SELECT source FROM metadata").fetchone() == (stamp,):
                    if result["entry"] and not chinese:
                        with closing(sqlite3.connect(dictionary.as_uri() + "?mode=ro", uri=True)) as src:
                            hit = src.execute(
                                "SELECT 1 FROM stardict WHERE word = ? AND "
                                "(oxford = 1 OR frq BETWEEN 1 AND 25000 OR bnc BETWEEN 1 AND 25000)",
                                (q,),
                            ).fetchone()
                        if hit:
                            return None
                    keys = _candidate_ids(db, index, stamp, q, chinese)
        except sqlite3.Error:
            pass
    if keys is None and dictionary.stat().st_size > 8_000_000:
        _ensure_index(dictionary, index)
        result["indexing"] = True
        return []

    with closing(sqlite3.connect(dictionary.as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        if keys is None:
            return db.execute("SELECT word, translation, 0, 0 FROM stardict").fetchall()
        if not chinese and len(q) <= 5:
            # A swap in a very short word may destroy every shared trigram.
            swaps = [q[:i] + q[i+1] + q[i] + q[i+2:] for i in range(len(q)-1)]
            keys.update(i for i, in db.execute(
                "SELECT rowid FROM stardict WHERE word IN (" + ",".join("?" * len(swaps)) + ")", swaps))
        rows = []
        values = sorted(keys)
        for start in range(0, len(values), 800):
            chunk = values[start:start+800]
            rows.extend(db.execute("SELECT word, translation, frq, bnc FROM stardict WHERE rowid IN ("
                                   + ",".join("?" * len(chunk)) + ")", chunk))
        return rows


def _local(vocab, q, chinese):
    with closing(sqlite3.connect(vocab.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        if chinese:
            rows = db.execute("SELECT head_word, trans_json FROM words WHERE trans_json = '[]' OR instr(trans_json, ?) > 0", (q,))
        else:
            rows = db.execute("""SELECT head_word, trans_json FROM words
                                 WHERE abs(length(head_word) - ?) <= 3""", (len(q),))
        matches = []
        for word, trans in rows:
            gloss = (builtin_translations().get(word.lower(), "") if trans == "[]" else
                     "；".join(t.get("tranCn", "") for t in json.loads(trans)))
            if not chinese or q in gloss:
                matches.append((word, gloss, 0, 0))
        return matches


def _sound_key(word):
    word = word.replace("ph", "f").replace("ck", "k").replace("ie", "ei")
    return re.sub(r"(.)\1+", r"\1", word)


def _rank(rows, q, chinese):
    ranked = []
    limit = 1 if len(q) <= 4 else 2 if len(q) <= 8 else 3
    for word, gloss, frq, bnc in rows:
        word_lower = word.lower()
        gloss = (gloss or "").strip()
        freq = min(frq or 999999, bnc or 999999)
        rare = freq == 999999
        if chinese:
            if q not in gloss:
                continue
            senses = re.split(r"[,，、;；\n]", re.sub(r"\[.*?\]|\b[a-z]+\.", "", gloss))
            position = next((i for i, sense in enumerate(senses)
                             if sense.strip() in (q, q + "的")), None)
            # Prefer primary meanings over incidental matches in very common words.
            score = (position is None, rare, min(position or 0, 4), freq, gloss.index(q), len(word))
        else:
            if not ENGLISH.fullmatch(word_lower) or word_lower == q or abs(len(word_lower) - len(q)) > limit:
                continue
            if len(q) > 4 and len(set(q) & set(word_lower)) < 2:
                continue
            edits = _distance(q, word_lower)
            if edits > limit:
                continue
            # Similar sounds and missing doubled letters are common spelling slips.
            sounds_alike = _sound_key(q) == _sound_key(word_lower)
            score = (edits + 1.3 * rare - 1.1 * sounds_alike,
                     not word_lower.startswith(q[0]), freq, len(word))
        offset = max(0, gloss.find(q) - 8) if chinese else 0
        preview = ("…" if offset else "") + " ".join(gloss[offset:].split())
        ranked.append((score, word, preview[:58] + ("…" if len(preview) > 58 else "")))
    if chinese:
        # Avoid padding a solid set of results with rare names and spelling variants.
        familiar = [item for item in ranked if not item[0][0] and not item[0][1]]
        if len(familiar) >= 4:
            ranked = familiar
    return [{"word": word, "translation": gloss} for _, word, gloss in sorted(ranked)[:8 if chinese else 5]]


def add_matches(vocab, query, result):
    q = query.lower()
    chinese = bool(HAN.search(q))
    if not chinese and not ENGLISH.fullmatch(q):
        return
    if result["entry"] and any(label == "原形" for label, _ in result["entry"]["forms"]):
        return
    result["reverse"] = chinese
    rows = []
    if result["available"]:
        try:
            rows = _candidates(vocab.resolve().with_name("stardict.db"), q, chinese, result)
        except (OSError, sqlite3.Error):
            pass
    if rows is None:
        return
    if not rows or chinese:
        existing = {row[0].lower() for row in rows}
        rows.extend(row for row in _local(vocab, q, chinese) if row[0].lower() not in existing)
    matches = _rank(rows, q, chinese)
    # Keep exact entries intact, including unusual spellings that are also dictionary entries.
    if result["entry"]:
        matches = [m for m in matches if _sound_key(q) == _sound_key(m["word"].lower())
                   or _distance(q, m["word"].lower()) <= (2 if len(q) >= 8 else 1)][:2]
    result["matches"] = matches
