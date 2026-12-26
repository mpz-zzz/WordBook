"""Pack every ECDICT entry, keeping only fields used by WordBook, and prebuild FTS."""

import argparse
import shutil
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if not __package__:
    sys.path.insert(0, str(ROOT / "src"))

from wordbook.search_index import build_index


def build_dictionary(source: Path, destination: Path) -> int:
    license_file = source.with_name("LICENSE-ECDICT.txt")
    if not source.is_file() or not license_file.is_file():
        raise FileNotFoundError("请准备 stardict.db 和同目录下的 LICENSE-ECDICT.txt")
    data = destination / "data"
    data.mkdir(parents=True, exist_ok=True)
    names = ("stardict.db", "ecdict-search.db")
    for name in names:
        if (data / name).exists():
            raise FileExistsError(data / name)

    with tempfile.TemporaryDirectory(dir=destination) as tmp:
        dictionary, index = (Path(tmp) / name for name in names)
        with closing(sqlite3.connect(dictionary, uri=True)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA cache_size=-65536")
            db.execute("ATTACH DATABASE ? AS original", (source.resolve().as_uri() + "?mode=ro",))
            db.execute("""CREATE TABLE stardict(
                id INTEGER PRIMARY KEY, word TEXT NOT NULL COLLATE NOCASE,
                phonetic TEXT, translation TEXT, definition TEXT, exchange TEXT,
                frq INTEGER, bnc INTEGER, oxford INTEGER)""")
            db.execute("""INSERT INTO main.stardict
                SELECT rowid, word, phonetic, translation, definition, exchange, frq, bnc, oxford
                FROM original.stardict ORDER BY rowid""")
            db.execute("CREATE UNIQUE INDEX word_lookup ON stardict(word)")
            db.commit()
            count = db.execute("SELECT COUNT(*) FROM main.stardict").fetchone()[0]
            if not count or count != db.execute("SELECT COUNT(*) FROM original.stardict").fetchone()[0]:
                raise ValueError("ECDICT 词条数量异常")
        build_index(dictionary, index)
        licenses = destination / "_internal" / "licenses"
        licenses.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(license_file, licenses / license_file.name)
        dictionary.rename(data / names[0])
        index.rename(data / names[1])
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dictionary", type=Path, required=True)
    parser.add_argument("--destination", type=Path, default=ROOT / "dist" / "WordBook")
    args = parser.parse_args()
    print("ECDICT", build_dictionary(args.dictionary, args.destination))
