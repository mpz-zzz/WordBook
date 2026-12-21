"""Combine exam-book senses by part of speech, with optional ECDICT additions."""

import json
import re
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

_ALIASES = {"vt": "v", "vi": "v", "a": "adj", "ad": "adv", "interj": "int"}
_POS = re.compile(r"^([a-z]+(?:\.[a-z]+)*)\.\s*(.*)$", re.I)
_DOMAIN = re.compile(r"^\[[^\]]{1,12}\]")
_BRACKETS = str.maketrans("（），；", "(),;")


def _pos(raw):
    codes = re.split(r"[&./]", raw.strip(' "').lower())
    parts = (_ALIASES.get(c.strip(), c.strip()) for c in codes)
    return "/".join(dict.fromkeys(p for p in parts if p))


def _senses(text):
    # Commas within usage hints such as “转移(注意力、兴趣等)” are not separators.
    depth = start = 0
    for i, char in enumerate(text):
        if char in "(（[【" and any(c in text[i+1:] for c in ")）]】"):
            depth += 1
        elif char in ")）]】":
            depth = max(0, depth - 1)
        elif not depth and char in ",，;；":
            yield text[start:i]
            start = i + 1
    yield text[start:]


def _clean(text):
    text = re.sub(r"\.{3,}|…+", "…", text.strip().strip("。"))
    return re.sub(r"^把(?=做成|制成)", "把…", text)


def _key(text):
    key = re.sub(r"[\s()]", "", text.translate(_BRACKETS))
    return key.replace("把…做成", "把…制成").replace("…", "")


def merge_meanings(books, translation="", previous=()):
    """Return normal trans rows, marking overflow rows with more=True.

    Rank by independent book support and dictionary agreement. Original
    order breaks ties because the sources lack per-sense frequency data.
    """
    groups = defaultdict(dict)
    votes, dictionary, first = Counter(), {}, {}
    dict_order = {}
    specialist = {}

    def add(pos, text, origin, seen):
        pos = _pos(pos)
        text = _clean(text)
        if not text:
            return
        # Domain and register labels can apply to a whole comma-separated phrase.
        if "[" in text:
            parts = re.split(r"[；;]\s*(?=\[)", text)
            for part in parts:
                if _DOMAIN.match(part):
                    specialist.setdefault(_key(part), part)
            text = "" if _DOMAIN.match(parts[0]) else parts[0]
            if not text:
                return
        if origin == "dict":
            dict_order.setdefault(pos, len(dict_order))
        for index, raw in enumerate(_senses(text)):
            gloss = _clean(raw)
            if not gloss:
                continue
            sense = (pos, _key(gloss))
            if sense in seen:
                continue
            seen.add(sense)
            if _DOMAIN.match(gloss):
                specialist.setdefault(_key(gloss), gloss)
                continue
            old = groups[pos].setdefault(sense, gloss)
            if "…" in gloss and "…" not in old:
                groups[pos][sense] = gloss
            if origin == "book":
                votes[sense] += 1
                first[sense] = min(first.get(sense, index), index)
            elif origin == "dict":
                dictionary[sense] = index

    for entries in books:
        seen = set()
        for item in entries:
            add(item["pos"], item["tranCn"], "book", seen)
    seen = set()
    for line in translation.splitlines():
        match = _POS.match(line.strip())
        if match:
            add(*match.groups(), "dict", seen)
        elif _DOMAIN.match(line.strip()):
            add("", line, "dict", seen)
    # Preserve additional senses from earlier imports, without counting a
    # previous merged result as another vote on every --extend-from run.
    seen = set()
    for item in previous:
        add(item.get("pos", ""), item["tranCn"], "previous", seen)

    def rank(sense):
        order = dictionary.get(sense, 999)
        return (-votes[sense], order, first.get(sense, 999))

    def pos_rank(pos):
        entries = groups[pos]
        agreement = any(votes[k] and k in dictionary for k in entries)
        return (not any(votes[k] for k in entries), "/" in pos, not agreement,
                dict_order.get(pos, 999), -max(votes[k] for k in entries), pos != "n")

    primary, extra = [], []
    for pos in sorted(groups, key=pos_rank):
        entries = groups[pos]
        main, tail = [], []
        book_pos = any(votes[k] for k in entries)
        limit = 4 if len(groups) == 1 else 3
        for sense in sorted(entries, key=rank):
            # Mixed POS fields do not map individual meanings to a single POS.
            if "/" in pos and any((p, sense[1]) in groups.get(p, {}) for p in pos.split("/")):
                continue
            text = entries[sense]
            # Fill a sparse gloss from the dictionary without displacing exam senses.
            supplement = (dictionary.get(sense, 999) < 2 and len(main) < (2 if book_pos else 3)
                          and (pos in ("n", "v") or dict_order.get(pos, 999) < 2))
            if (len(primary) < 3 and len(main) < limit and (votes[sense] or supplement)
                    and not (len(main) >= 2 and len(text) > 14)
                    and (not main or sum(map(len, main)) + len(text) <= 30)):
                main.append(text)
            else:
                tail.append(text)
        if main:
            primary.append({"pos": pos, "tranCn": "；".join(main)})
        if tail:
            extra.append({"pos": pos, "tranCn": "；".join(tail), "more": True})
    known = {sense[1] for group in groups.values() for sense in group}
    for text in specialist.values():
        if _key(_DOMAIN.sub("", text)) in known:
            continue
        extra.append({"pos": "", "tranCn": text, "more": True})
    if not primary and extra:
        item = extra.pop(0)
        item.pop("more")
        primary.append(item)
    return primary + extra


def merge_database(conn, contributions, dictionary_path: Path | None):
    """Read the exact indexed headword only. No fuzzy matches or network access."""
    def update(lexicon):
        matched = 0
        for word_id, key, original in conn.execute("SELECT id, head_word_lower, trans_json FROM words"):
            if key not in contributions:
                continue
            row = lexicon.execute(
                "SELECT translation FROM stardict WHERE word = ? COLLATE NOCASE LIMIT 1", (key,)
            ).fetchone() if lexicon else None
            translation = (row[0] or "") if row else ""
            matched += bool(translation)
            merged = merge_meanings(contributions[key].values(), translation, json.loads(original))
            if merged:
                conn.execute("UPDATE words SET trans_json=? WHERE id=?",
                             (json.dumps(merged, ensure_ascii=False), word_id))
        return matched

    if dictionary_path is None:
        return update(None)
    uri = dictionary_path.resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as lexicon:
        lexicon.execute("PRAGMA trusted_schema=OFF")
        return update(lexicon)
