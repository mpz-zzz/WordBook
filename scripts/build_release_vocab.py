"""Generate a clean six-book database for the Windows release, never from user data."""

import argparse
import json
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

if __package__:
    from .build_vocab_db import DEFAULT_BOOKS, EXTRA_BOOKS, ROOT_DIR, build_database
else:
    from build_vocab_db import DEFAULT_BOOKS, EXTRA_BOOKS, ROOT_DIR, build_database


from wordbook.glossary import read_builtin_batches


def add_exam_words(db):
    """Extend a fresh six-book vocabulary using the same grading list as the UI."""
    root = Path(__file__).resolve().parents[1]
    phones = json.loads((root / "scripts/kaoyan-additions.json").read_bytes())
    source = (root / "src/wordbook/ui/kaoyan-data.js").read_text("utf8")
    grades = json.loads(source.split("=", 1)[1].strip().removesuffix(";"))["grades"]
    for key, (word, us, uk) in phones.items():
        db.execute("INSERT OR IGNORE INTO words(head_word,head_word_lower,us_phone,uk_phone) VALUES(?,?,?,?)",
                   (word, key, us, uk))
    ids = dict(db.execute("SELECT head_word_lower,id FROM words"))
    if grades.keys() - ids.keys():
        raise ValueError("考研分级表和六本词书不匹配")
    book = set(row[0] for row in db.execute("SELECT word_id FROM word_books WHERE book_code='KaoYan'"))
    rank = db.execute("SELECT max(word_rank) FROM word_books WHERE book_code='KaoYan'").fetchone()[0]
    for key in sorted(grades, key=lambda k: (-grades[k][1], k)):
        if ids[key] not in book:
            rank += 1
            db.execute("INSERT INTO word_books(word_id,book_code,word_rank) VALUES(?, 'KaoYan', ?)",
                       (ids[key], rank))


def build_release(raw_books: Path, dictionary: Path, destination: Path, *,
                  glossary_dir: Path = ROOT_DIR / "glossary") -> None:
    books = [(code, raw_books / path.name) for code, path in DEFAULT_BOOKS + EXTRA_BOOKS]
    for path in [dictionary, *(path for _, path in books)]:
        if not path.is_file():
            raise FileNotFoundError(path)
    data = destination / "data"
    if data.exists():
        raise FileExistsError(f"请使用全新的发行目录，已保留 {data}")

    with tempfile.TemporaryDirectory() as tmp:
        output = Path(tmp) / "vocab.db"
        summary = build_database(books, output, builtin_only=True)
        if not all(summary["book_counts"].values()):
            raise ValueError("词书为空，请检查输入文件")
        if glossary_dir == ROOT_DIR / "glossary":
            with closing(sqlite3.connect(output)) as db, db:
                add_exam_words(db)
                summary["book_counts"]["KaoYan"] = db.execute(
                    "SELECT count(*) FROM word_books WHERE book_code='KaoYan'").fetchone()[0]
                summary["unique_words"] = db.execute("SELECT count(*) FROM words").fetchone()[0]
        with closing(sqlite3.connect(output.as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("PRAGMA integrity_check").fetchone() != ("ok",) or db.execute(
                "PRAGMA foreign_key_check"
            ).fetchone():
                raise ValueError("数据库完整性检查未通过")
            for table in ("word_progress", "word_notes", "study_sessions", "study_queue", "deferred_words"):
                if db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone():
                    raise ValueError(f"发行库中存在个人数据 {table}")
            if db.execute("SELECT 1 FROM words WHERE trans_json <> '[]' LIMIT 1").fetchone():
                raise ValueError("发行库不应保存重复释义")
            known = {row[0] for row in db.execute("SELECT head_word_lower FROM words")}
        builtin = read_builtin_batches(glossary_dir, known)
        data.mkdir(parents=True)
        shutil.copyfile(output, data / "vocab.db")
        print("程序内置校订释义", len(builtin), "词")
    print(summary["book_counts"], "去重后", summary["unique_words"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-books", type=Path, default=ROOT_DIR / "raw_books")
    parser.add_argument("--dictionary", type=Path, required=True)
    parser.add_argument("--destination", type=Path, default=ROOT_DIR / "dist" / "WordBook")
    args = parser.parse_args()
    build_release(args.raw_books, args.dictionary, args.destination)
