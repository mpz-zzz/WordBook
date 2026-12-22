"""Export clean reference material from six raw book ZIPs, never study history."""
from pathlib import Path
import argparse
import json
import sys
from collections import defaultdict

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"src"))
from wordbook.glossary import batch_id
from wordbook.meanings import merge_meanings
from build_vocab_db import _iter_raw_zip_entries, parse_word_entry

BOOKS = ("CET4", "CET6", "KaoYan", "IELTS", "TOEFL", "GRE")
PILOT = """sustain present wholesome combination instrumental sandwich mean miss charge
critical fine issue novel discipline approach address account faculty appreciate sanction
subject spring book significant assume company practice minute resume run bank economy
observe benefit maintain convey compromise support release object record conduct produce
apply cover matter condition figure claim match bear""".split()


def export(folder, out, dictionary=None):
    import sqlite3
    data = {}
    contributions = defaultdict(dict)
    for book in BOOKS:
        paths = list(folder.glob(f"*_{book}_2.zip"))
        if len(paths) != 1:
            raise ValueError(f"缺少或重复的词书 {book}")
        for raw in _iter_raw_zip_entries(paths[0]):
            item = parse_word_entry(raw)
            key = item["head_word_lower"]
            if not key:
                continue
            ref = data.setdefault(key, {"books": {}, "examples": [], "phrases": []})
            contributions[key].setdefault(book, []).extend(item["trans"])
            details = raw["content"]["word"]["content"]
            ref["books"][book] = [[t.get("pos", ""), t.get("tranCn", ""), t.get("tranOther", "")]
                                  for t in details.get("trans") or []]
            for field, values, label in (("examples", item["sentences"], "sContent"),
                                          ("phrases", item["phrases"], "pContent")):
                for row in values:
                    text = row[label]
                    if text not in ref[field] and len(ref[field]) < (2 if field == "examples" else 4):
                        ref[field].append(text)
    db = sqlite3.connect(dictionary.resolve().as_uri()+"?mode=ro", uri=True) if dictionary else None
    try:
        for key, ref in data.items():
            row = db.execute("SELECT translation,definition FROM stardict WHERE word = ? COLLATE NOCASE LIMIT 1",
                             (key,)).fetchone() if db else None
            translation = (row[0] or "") if row else ""
            merged = merge_meanings(contributions[key].values(), translation)
            ref["reference"] = [[t["pos"], t["tranCn"]] for t in merged]
            if row and row[1]:
                ref["english"] = row[1][:380]
    finally:
        if db:
            db.close()
    priority = {k for k, v in data.items() if set(v["books"]).intersection(BOOKS[:3])}
    first = [k for k in PILOT if k in priority]
    sets = [first + sorted(priority.difference(first)), sorted(data.keys()-priority)]
    tasks = out/"tasks"
    tasks.mkdir(parents=True, exist_ok=False)
    (out/"results").mkdir(exist_ok=False)
    manifest = []
    for group in sets:
        for start in range(0, len(group), 50):
            keys = group[start:start+50]
            name = f"batch_{len(manifest)+1:04d}_{batch_id(keys)}.json"
            body = "{\n"+",\n".join(json.dumps(k)+": "+json.dumps(data[k], ensure_ascii=False,
                        separators=(",", ":")) for k in keys)+"\n}\n"
            (tasks/name).write_text(body, "utf8")
            manifest.append({"file":name, "words":len(keys)})
    (out/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2),"utf8")
    print(len(data), len(priority),len(manifest),manifest[0],first)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("books",type=Path)
    cli.add_argument("output",type=Path)
    cli.add_argument("--dictionary",type=Path)
    args = cli.parse_args()
    export(args.books,args.output,args.dictionary)
