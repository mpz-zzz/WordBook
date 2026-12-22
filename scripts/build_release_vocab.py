"""Generate a clean six-book database for the Windows release, never from user data."""

import argparse
import shutil
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

if __package__:
    from .build_vocab_db import DEFAULT_BOOKS, EXTRA_BOOKS, ROOT_DIR, build_database
else:
    from build_vocab_db import DEFAULT_BOOKS, EXTRA_BOOKS, ROOT_DIR, build_database


from wordbook.glossary import Glossary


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
        summary = build_database(books, output, dictionary_path=dictionary)
        if not all(summary["book_counts"].values()) or not summary["dictionary_matches"]:
            raise ValueError("词书为空或词典未匹配，请检查输入文件")
        with closing(sqlite3.connect(output.as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("PRAGMA integrity_check").fetchone() != ("ok",) or db.execute(
                "PRAGMA foreign_key_check"
            ).fetchone():
                raise ValueError("数据库完整性检查未通过")
            for table in ("word_progress", "word_notes", "study_sessions", "study_queue", "deferred_words"):
                if db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone():
                    raise ValueError(f"发行库中存在个人数据 {table}")
            if db.execute("SELECT 1 FROM words WHERE trans_json = '[]' LIMIT 1").fetchone():
                raise ValueError("存在缺少释义的单词")
            glossary = Glossary(output.parent, (row[0] for row in db.execute("SELECT head_word_lower FROM words")))
        batches = [{"name": path.name, "text": path.read_text("utf8")}
                   for path in sorted(glossary_dir.glob("batch_*.json"))]
        glossary.batches(batches, apply=True)
        if not glossary.edited:
            raise ValueError("发行版缺少校订释义")
        data.mkdir(parents=True)
        shutil.copyfile(output, data / "vocab.db")
        shutil.copyfile(glossary.path, data / "meanings.json")
        print("已内置校订释义", len(glossary.edited), "词")
    print(summary["book_counts"], "去重后", summary["unique_words"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-books", type=Path, default=ROOT_DIR / "raw_books")
    parser.add_argument("--dictionary", type=Path, required=True)
    parser.add_argument("--destination", type=Path, default=ROOT_DIR / "dist" / "WordBook")
    args = parser.parse_args()
    build_release(args.raw_books, args.dictionary, args.destination)
