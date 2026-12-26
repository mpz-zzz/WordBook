"""Build data/vocab.db from kajweb/dict exam vocabulary ZIP archives."""

from __future__ import annotations

import argparse
from contextlib import closing
import json
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

if getattr(sys, "frozen", False):
    ROOT_DIR = Path(sys.executable).resolve().parent
    if ROOT_DIR.name == "_internal":
        ROOT_DIR = ROOT_DIR.parent
else:
    ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR / "src") not in sys.path:
    sys.path.insert(0, str(ROOT_DIR / "src"))

from wordbook.schema import init_schema
from wordbook.meanings import merge_database

DEFAULT_BOOKS = [
    ("CET4", ROOT_DIR / "raw_books" / "1521164635506_CET4_2.zip"),
    ("CET6", ROOT_DIR / "raw_books" / "1524052554766_CET6_2.zip"),
    ("KaoYan", ROOT_DIR / "raw_books" / "1521164654696_KaoYan_2.zip"),
]

EXTRA_BOOKS = [
    ("IELTS", ROOT_DIR / "raw_books" / "1521164657744_IELTS_2.zip"),
    ("TOEFL", ROOT_DIR / "raw_books" / "1521164640451_TOEFL_2.zip"),
    ("GRE", ROOT_DIR / "raw_books" / "1521164637271_GRE_2.zip"),
]


def parse_word_entry(raw: dict[str, Any]) -> dict[str, Any]:
    """Extract normalized word fields from one kajweb/dict JSON object."""
    head_word = str(raw.get("headWord", "")).strip()
    word_rank = int(raw.get("wordRank", 0) or 0)
    content = (
        raw.get("content", {})
        .get("word", {})
        .get("content", {})
    )

    us_phone = str(content.get("usphone") or content.get("phone") or "").strip()
    uk_phone = str(content.get("ukphone") or "").strip()

    trans = [
        {
            "pos": str(item.get("pos", "")).strip(),
            "tranCn": str(item.get("tranCn", "")).strip(),
        }
        for item in (content.get("trans") or [])
        if str(item.get("tranCn", "")).strip()
    ]

    sentences = [
        {
            "sContent": str(item.get("sContent", "")).strip(),
            "sCn": str(item.get("sCn", "")).strip(),
        }
        for item in ((content.get("sentence") or {}).get("sentences") or [])
        if str(item.get("sContent", "")).strip()
    ][:3]

    phrases = [
        {
            "pContent": str(item.get("pContent", "")).strip(),
            "pCn": str(item.get("pCn", "")).strip(),
        }
        for item in ((content.get("phrase") or {}).get("phrases") or [])
        if str(item.get("pContent", "")).strip()
    ][:5]

    synonyms = [
        {
            "pos": str(item.get("pos", "")).strip(),
            "tran": str(item.get("tran", "")).strip(),
            "hwds": [
                str(h.get("w", "")).strip()
                for h in (item.get("hwds") or [])
                if str(h.get("w", "")).strip()
            ][:5],
        }
        for item in ((content.get("syno") or {}).get("synos") or [])
        if item.get("hwds")
    ][:3]

    return {
        "head_word": head_word,
        "head_word_lower": head_word.lower(),
        "word_rank": word_rank,
        "us_phone": us_phone,
        "uk_phone": uk_phone,
        "trans": trans,
        "sentences": sentences,
        "phrases": phrases,
        "synonyms": synonyms,
    }


def _iter_raw_zip_entries(zip_path: Path):
    """Yield raw decoded JSON dicts from a book ZIP."""
    with zipfile.ZipFile(zip_path, "r") as zf:
        json_names = [n for n in zf.namelist() if n.lower().endswith(".json")]
        if not json_names:
            raise ValueError(f"No .json file found inside {zip_path}")
        with zf.open(json_names[0], "r") as fh:
            for raw_line in fh:
                line = raw_line.decode("utf-8").strip()
                if not line:
                    continue
                yield json.loads(line)


def _iter_zip_entries(zip_path: Path):
    """Yield parsed word dicts from the JSON lines inside a book ZIP."""
    for raw in _iter_raw_zip_entries(zip_path):
        yield parse_word_entry(raw)


def build_database(books: list[tuple[str, Path]], db_path: Path, *,
                   extend_from: Path | None = None,
                   dictionary_path: Path | None = None,
                   builtin_only: bool = False) -> dict[str, Any]:
    """Build separately, then create the destination without overwriting study data."""
    if builtin_only and extend_from is not None:
        raise ValueError("内置词库必须从空库构建")
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        raise FileExistsError(f"已保留现有数据库 {db_path}。请用 --output 指定新文件。")
    with tempfile.TemporaryDirectory(dir=db_path.parent) as work:
        temporary = Path(work) / "vocab.db"
        if extend_from is not None:
            uri = extend_from.resolve().as_uri() + "?mode=ro"
            with closing(sqlite3.connect(uri, uri=True)) as old, closing(sqlite3.connect(temporary)) as copy:
                old.execute("SELECT id, head_word_lower FROM words LIMIT 1")
                old.backup(copy)
        if dictionary_path is None:
            folders = [db_path.parent]
            if extend_from:
                folders.append(extend_from.parent)
            dictionary_path = next((d / "stardict.db" for d in folders if (d / "stardict.db").is_file()), None)
        summary = _populate_database(books, temporary, dictionary_path, builtin_only=builtin_only)
        with temporary.open("rb") as source, db_path.open("xb") as target:
            shutil.copyfileobj(source, target)
    return {**summary, "db_path": str(db_path)}


def _populate_database(books: list[tuple[str, Path]], db_path: Path, dictionary_path: Path | None,
                       *, builtin_only: bool) -> dict[str, Any]:
    conn = sqlite3.connect(db_path)
    book_counts: dict[str, int] = {}
    contributions = defaultdict(lambda: defaultdict(list))

    try:
        init_schema(conn)
        word_id_by_lower = dict(conn.execute("SELECT head_word_lower, id FROM words"))
        for book_code, zip_path in books:
            for idx, entry in enumerate(_iter_zip_entries(zip_path), start=1):
                if not entry["head_word"]:
                    continue
                lower = entry["head_word_lower"]
                if not builtin_only:
                    contributions[lower][book_code].extend(entry["trans"])
                rank = entry["word_rank"] or idx

                if lower not in word_id_by_lower:
                    cur = conn.execute(
                        """
                        INSERT INTO words (
                            head_word, head_word_lower, us_phone, uk_phone,
                            trans_json, sentences_json, phrases_json, synonyms_json
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            entry["head_word"],
                            lower,
                            entry["us_phone"],
                            entry["uk_phone"],
                            "[]" if builtin_only else json.dumps(entry["trans"], ensure_ascii=False),
                            json.dumps(entry["sentences"], ensure_ascii=False),
                            json.dumps(entry["phrases"], ensure_ascii=False),
                            json.dumps(entry["synonyms"], ensure_ascii=False),
                        ),
                    )
                    word_id_by_lower[lower] = int(cur.lastrowid)

                word_id = word_id_by_lower[lower]
                conn.execute(
                    """
                    INSERT OR IGNORE INTO word_books (word_id, book_code, word_rank)
                    VALUES (?, ?, ?)
                    """,
                    (word_id, book_code, rank),
                )
            book_counts[book_code] = conn.execute(
                "SELECT COUNT(*) FROM word_books WHERE book_code=?", (book_code,)
            ).fetchone()[0]

        matched = 0 if builtin_only else merge_database(conn, contributions, dictionary_path)
        conn.commit()
    finally:
        conn.close()

    cluster_summary = populate_clusters_from_zips(books, db_path)
    return {
        "unique_words": len(word_id_by_lower),
        "book_counts": book_counts,
        "dictionary_matches": matched,
        **cluster_summary,
    }


def populate_clusters_from_zips(
    books: list[tuple[str, Path]], db_path: Path
) -> dict[str, int]:
    """Rebuild word_clusters and word_cluster_members in-place without touching user progress."""
    conn = sqlite3.connect(db_path)
    init_schema(conn)

    try:
        rows = conn.execute("SELECT id, head_word, head_word_lower FROM words").fetchall()
        vocab_id = {r[2]: int(r[0]) for r in rows}
        display_word = {r[2]: r[1] for r in rows}

        root_adj: dict[str, set[str]] = defaultdict(set)
        syno_candidates: list[tuple[str, str, frozenset[str]]] = []

        for _book_code, zip_path in books:
            for raw in _iter_raw_zip_entries(zip_path):
                hw = str(raw.get("headWord", "")).strip().lower()
                if hw not in vocab_id:
                    continue
                content = raw.get("content", {}).get("word", {}).get("content", {})

                for rel in (content.get("relWord") or {}).get("rels") or []:
                    for item in rel.get("words") or []:
                        target = str(item.get("hwd", "")).strip().lower()
                        if target in vocab_id and target != hw:
                            root_adj[hw].add(target)
                            root_adj[target].add(hw)

                for syn in (content.get("syno") or {}).get("synos") or []:
                    hwds = [
                        str(w.get("w", "")).strip().lower()
                        for w in (syn.get("hwds") or [])
                    ]
                    members = frozenset(
                        [hw] + [t for t in hwds if t in vocab_id and t != hw]
                    )
                    if len(members) >= 3:
                        pos = str(syn.get("pos", "")).strip()
                        tran = str(syn.get("tran", "")).strip()
                        sub = f"{pos}. {tran}" if pos and tran else (tran or pos)
                        syno_candidates.append((hw, sub, members))

        # Build connected components for root families (>= 2 words).
        seen_root: set[str] = set()
        root_clusters: list[tuple[str, str, list[str]]] = []
        for word in sorted(root_adj.keys()):
            if word in seen_root:
                continue
            stack = [word]
            comp: list[str] = []
            while stack:
                cur = stack.pop()
                if cur in seen_root:
                    continue
                seen_root.add(cur)
                comp.append(cur)
                stack.extend(root_adj[cur] - seen_root)
            if len(comp) >= 2:
                comp.sort()
                anchor = min(comp, key=lambda w: (len(w), w))
                preview = " · ".join(display_word[w] for w in comp[:5])
                if len(comp) > 5:
                    preview += f" 等 {len(comp)} 词"
                root_clusters.append((display_word[anchor], preview, comp))

        # Deduplicate per-sense synonym groups by exact member set (largest first).
        syno_candidates.sort(key=lambda x: (-len(x[2]), x[0]))
        seen_syno_sets: set[frozenset[str]] = set()
        syno_clusters: list[tuple[str, str, list[str]]] = []
        for center, sub, members in syno_candidates:
            if members in seen_syno_sets:
                continue
            seen_syno_sets.add(members)
            syno_clusters.append((display_word[center], sub, sorted(members)))

        conn.execute("DELETE FROM word_cluster_members")
        conn.execute("DELETE FROM word_clusters")

        for cluster_type, items in [
            ("root", root_clusters),
            ("syno", syno_clusters),
            ("confusable", _build_confusable_clusters(vocab_id, display_word, root_adj)),
        ]:
            for title, subtitle, members in items:
                cur = conn.execute(
                    """
                    INSERT INTO word_clusters (cluster_type, title, subtitle, word_count)
                    VALUES (?, ?, ?, ?)
                    """,
                    (cluster_type, title, subtitle, len(members)),
                )
                cluster_id = int(cur.lastrowid)
                conn.executemany(
                    "INSERT INTO word_cluster_members (cluster_id, word_id) VALUES (?, ?)",
                    [(cluster_id, vocab_id[m]) for m in members],
                )

        conn.commit()
        conf_count = int(
            conn.execute(
                "SELECT COUNT(*) FROM word_clusters WHERE cluster_type = 'confusable'"
            ).fetchone()[0]
        )
    finally:
        conn.close()

    return {
        "root_clusters": len(root_clusters),
        "syno_clusters": len(syno_clusters),
        "confusable_clusters": conf_count,
    }


def _damerau_dist(a: str, b: str) -> int:
    la, lb = len(a), len(b)
    if abs(la - lb) > 2:
        return 3
    d = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        d[i][0] = i
    for j in range(lb + 1):
        d[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
    return d[la][lb]


def _is_simple_inflection(a: str, b: str) -> bool:
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    return long in (
        short + "s",
        short + "es",
        short + "d",
        short + "ed",
        short + "r",
        short + "er",
        short + "n",
        short + "y",
        short + "e",
        short + "ly",
    )


def _build_confusable_clusters(
    vocab_id: dict[str, int],
    display_word: dict[str, str],
    root_adj: dict[str, set[str]],
) -> list[tuple[str, str, list[str]]]:
    """Build look-alike / confusable word groups excluding same-root inflections."""
    alpha_words = sorted(w for w in vocab_id if w.isalpha() and len(w) >= 4)

    buckets: dict[tuple, list[str]] = defaultdict(list)
    for w in alpha_words:
        for i in range(len(w)):
            buckets[("del", w[:i] + w[i + 1 :])].append(w)
        buckets[("self", w)].append(w)
        buckets[("anagram", "".join(sorted(w)))].append(w)
        if len(w) >= 5:
            buckets[("pre2", w[:2], len(w))].append(w)
        if len(w) >= 6:
            buckets[("pre3", w[:3])].append(w)
            buckets[("suf4", w[-4:])].append(w)

    cand_pairs: set[tuple[str, str]] = set()
    for group in buckets.values():
        if len(group) < 2 or len(group) > 60:
            continue
        for i in range(len(group)):
            a = group[i]
            for j in range(i + 1, len(group)):
                b = group[j]
                if a != b:
                    cand_pairs.add((a, b) if a < b else (b, a))

    conf_adj: dict[str, set[str]] = defaultdict(set)
    for a, b in cand_pairs:
        if b in root_adj.get(a, ()) or _is_simple_inflection(a, b):
            continue
        d = _damerau_dist(a, b)
        matched = False
        if d == 1:
            matched = True if min(len(a), len(b)) >= 5 else (a[0] == b[0])
        elif d == 2 and min(len(a), len(b)) >= 6 and a[:3] == b[:3]:
            matched = True
        elif sorted(a) == sorted(b) and a[0] == b[0]:
            matched = True
        if matched:
            conf_adj[a].add(b)
            conf_adj[b].add(a)

    seen_sets: set[frozenset[str]] = set()
    clusters: list[tuple[str, str, list[str]]] = []
    for center, nbrs in sorted(conf_adj.items(), key=lambda x: (-len(x[1]), x[0])):
        members = frozenset([center] + sorted(nbrs)[:9])
        if len(members) >= 2 and members not in seen_sets:
            seen_sets.add(members)
            ordered = sorted(members)
            preview = " · ".join(display_word[w] for w in ordered[:5])
            if len(ordered) > 5:
                preview += f" 等 {len(ordered)} 词"
            clusters.append((display_word[center], preview, ordered))
    return clusters


def build_demo(db_path: Path) -> dict[str, Any]:
    """Use a few original examples to exercise the same importer as a full build."""
    examples = {
        "CET4": [("write", "v", "写"), ("writer", "n", "作者"), ("rewrite", "v", "改写")],
        "CET6": [("begin", "v", "开始"), ("start", "v", "启动"), ("commence", "v", "开始")],
        "KaoYan": [("adapt", "v", "适应"), ("adopt", "v", "采纳"), ("adept", "adj", "熟练的")],
    }
    with tempfile.TemporaryDirectory() as work:
        books = []
        for code, entries in examples.items():
            path = Path(work) / f"{code}.zip"
            lines = []
            for rank, (head, pos, meaning) in enumerate(entries, 1):
                content = {"trans": [{"pos": pos, "tranCn": meaning}]}
                if head == "write":
                    content["relWord"] = {"rels": [{"words": [{"hwd": "writer"}, {"hwd": "rewrite"}]}]}
                if head == "begin":
                    content["syno"] = {"synos": [{
                        "pos": "v", "tran": "开始", "hwds": [{"w": "start"}, {"w": "commence"}],
                    }]}
                lines.append(json.dumps({
                    "headWord": head, "wordRank": rank, "content": {"word": {"content": content}},
                }))
            with zipfile.ZipFile(path, "w") as archive:
                archive.writestr(f"{code}.json", "\n".join(lines))
            books.append((code, path))
        return build_database(books, db_path)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build or migrate WordBook vocab.db")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--extend-from", type=Path, help="Copy this database and add books, retaining all progress")
    mode.add_argument("--demo", action="store_true", help="Build a nine-word sample without external files")
    mode.add_argument(
        "--migrate-clusters",
        type=Path,
        default=None,
        help="Populate relation clusters on an existing vocab.db while preserving progress",
    )
    parser.add_argument("--dictionary", type=Path, help="ECDICT stardict.db for supplemental meanings")
    parser.add_argument("--output", type=Path, help="New database file (default: data/vocab.db)")
    args = parser.parse_args()
    books = DEFAULT_BOOKS + [(code, path) for code, path in EXTRA_BOOKS if path.is_file()]
    if args.dictionary and (args.demo or args.migrate_clusters):
        parser.error("--dictionary 仅用于新建或扩充学习词库。")
    try:
        if args.migrate_clusters is not None:
            if args.output is not None or not args.migrate_clusters.is_file():
                parser.error("--migrate-clusters 需要一个已有数据库，不能与 --output 一起使用。")
            summary = populate_clusters_from_zips(books, args.migrate_clusters)
        else:
            db_path = args.output or ROOT_DIR / "data" / "vocab.db"
            summary = build_demo(db_path) if args.demo else build_database(
                books, db_path, extend_from=args.extend_from, dictionary_path=args.dictionary
            )
    except (OSError, ValueError, sqlite3.Error, zipfile.BadZipFile) as exc:
        parser.error(str(exc))
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
