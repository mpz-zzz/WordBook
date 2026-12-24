"""Read-only English dictionary lookup, independent of the current study queue."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path

from wordbook.glossary import builtin_translations
from wordbook.search import add_matches

FORM_NAMES = {
    "0": "原形", "p": "过去式", "d": "过去分词", "i": "现在分词",
    "3": "第三人称单数", "s": "复数", "r": "比较级", "t": "最高级",
}


def normalize_query(text: str) -> str:
    return " ".join(text.split()).replace("’", "'")[:100]


def _entry(row: sqlite3.Row) -> dict:
    forms = []
    for pair in (row["exchange"] or "").split("/"):
        code, _, word = pair.partition(":")
        if code in FORM_NAMES and word:
            forms.append([FORM_NAMES[code], word])
    return {
        "word": row["word"], "phonetic": row["phonetic"] or "",
        "translation": row["translation"] or "", "definition": row["definition"] or "",
        "forms": forms,
    }


def _read(path: Path, query: str, general: bool) -> list[sqlite3.Row]:
    # Prefix search uses the word index. Treat punctuation as literal input.
    pattern = query.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA trusted_schema = OFF")
        if general:
            return conn.execute(
                """SELECT word, phonetic, translation, definition, exchange FROM stardict
                   WHERE word LIKE ? ESCAPE '!' ORDER BY word COLLATE NOCASE LIMIT 7""",
                (pattern,),
            ).fetchall()
        return conn.execute(
            """SELECT head_word AS word, us_phone, uk_phone, trans_json FROM words
               WHERE head_word_lower LIKE ? ESCAPE '!' ORDER BY head_word_lower LIMIT 7""",
            (pattern.lower(),),
        ).fetchall()


def lookup(vocab_path: Path, text: str) -> dict:
    query = normalize_query(text)
    result = {"entry": None, "source": "", "suggestions": [], "available": False, "matches": [], "reverse": False}
    if not query:
        return result
    dictionary = vocab_path.with_name("stardict.db")
    if dictionary.is_file():
        try:
            rows = _read(dictionary, query, True)
        except sqlite3.Error:
            rows = []
        else:
            result["available"] = True
        if rows and rows[0]["word"].casefold() == query.casefold():
            result.update(entry=_entry(rows.pop(0)), source="ECDICT")
        result["suggestions"] = [r["word"] for r in rows[:6]]
    if not result["entry"]:
        rows = _read(vocab_path, query, False)
        if rows and rows[0]["word"].casefold() == query.casefold():
            row = rows.pop(0)
            meanings = [
                " ".join(filter(None, (t.get("pos"), t.get("tranCn"))))
                for t in json.loads(row["trans_json"])
            ]
            result.update(source="WordBook", entry={
                "word": row["word"], "phonetic": row["us_phone"] or row["uk_phone"] or "",
                "translation": "\n".join(meanings) or builtin_translations().get(query.lower(), ""),
                "definition": "", "forms": [],
            })
        if not result["suggestions"]:
            result["suggestions"] = [r["word"] for r in rows[:6]]
    add_matches(vocab_path, query, result)
    return result
