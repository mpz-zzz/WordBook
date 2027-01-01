# -*- mode: python ; coding: utf-8 -*-
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(SPECPATH) / "src"))
from wordbook.glossary import read_builtin_batches

# Bundle one read-only resource, independent of the user's writable data directory.
entries = read_builtin_batches(Path(SPECPATH) / "glossary")
builtin = Path(workpath) / "builtin-meanings.json"
builtin.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), "utf8")

# Licensed edition: include the publication catalog inside the GUI executable only.
resources = [('src/wordbook/ui', 'wordbook/ui'), (str(builtin), 'wordbook')]
if os.environ.get("WORDBOOK_READING_PACK"):
    pack = Path(workpath) / "reading-pack.json"
    pack.write_bytes(Path(os.environ["WORDBOOK_READING_PACK"]).read_bytes())
    resources.append((str(pack), "wordbook"))

# Bundle the GUI and its managed assemblies together. Windows can mark a
# downloaded ZIP's loose DLLs as Internet files, which .NET Framework rejects.
app = Analysis(
    ['run_wordbook.py'],
    pathex=['src'],
    excludes=['playwright','pytest'],
    datas=resources,
)
# Release builds can include the exam examples separately from the source demo.
if os.environ.get("WORDBOOK_EXAM_DATA"):
    exam = Path(os.environ["WORDBOOK_EXAM_DATA"]).resolve()
    def grades(path):
        return json.loads(path.read_text("utf8").split("=", 1)[1].strip().removesuffix(";"))["grades"]
    if grades(exam) != grades(Path(SPECPATH) / "src/wordbook/ui/kaoyan-data.js"):
        raise ValueError("考研例句与分级表不匹配")
    target = os.path.normpath("wordbook/ui/kaoyan-data.js")
    app.datas = [(name, str(exam) if os.path.normpath(name) == target else src, kind)
                 for name, src, kind in app.datas]

# Keep the reading passages and reference dictionary out of the source demo.
if os.environ.get("WORDBOOK_PHRASE_DATA"):
    phrases = Path(os.environ["WORDBOOK_PHRASE_DATA"]).resolve()
    def phrase_ids(path):
        with path.open(encoding="utf8") as stream:
            line = stream.readline().strip()
        rows = json.loads(line.removeprefix("const phraseCatalog = ").removesuffix(";"))
        return [(row["id"], row["name"], row["books"]) for row in rows]
    if phrase_ids(phrases) != phrase_ids(Path(SPECPATH) / "src/wordbook/ui/phrase-bank-data.js"):
        raise ValueError("短语库与内置短语编号、名称或分组不匹配")
    target = os.path.normpath("wordbook/ui/phrase-bank-data.js")
    app.datas = [(name, str(phrases) if os.path.normpath(name) == target else src, kind)
                 for name, src, kind in app.datas]

gui = EXE(
    PYZ(app.pure),
    app.scripts,
    app.binaries,
    app.datas,
    [],
    name='WordBook',
    icon='src/wordbook/ui/wordbook.ico',
    console=False,
    upx=False,
)

# Place the optional importer beside its dependencies, away from the GUI.
builder = Analysis(['scripts/build_vocab_db.py'], pathex=['src'])
cli = EXE(
    PYZ(builder.pure),
    builder.scripts,
    [],
    exclude_binaries=True,
    name='BuildVocabulary',
    contents_directory='.',
    console=True,
    upx=False,
)
bundle = COLLECT(gui, cli, builder.binaries, builder.datas, name='WordBook', upx=False)
root = Path(bundle.name)
(root / 'BuildVocabulary.exe').replace(root / '_internal' / 'BuildVocabulary.exe')
