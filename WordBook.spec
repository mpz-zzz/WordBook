# -*- mode: python ; coding: utf-8 -*-
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(SPECPATH) / "src"))
from wordbook.glossary import read_builtin_batches

# Bundle one read-only resource, independent of the user's writable data directory.
entries = read_builtin_batches(Path(SPECPATH) / "glossary")
builtin = Path(workpath) / "builtin-meanings.json"
builtin.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), "utf8")

# Bundle the GUI and its managed assemblies together. Windows can mark a
# downloaded ZIP's loose DLLs as Internet files, which .NET Framework rejects.
app = Analysis(
    ['run_wordbook.py'],
    pathex=['src'],
    datas=[('src/wordbook/ui', 'wordbook/ui'), (str(builtin), 'wordbook')],
)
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

# Keep the console importer in one-directory mode so its existing relative
# paths still resolve to raw_books and data beside the executables.
builder = Analysis(['scripts/build_vocab_db.py'], pathex=['src'])
cli = EXE(
    PYZ(builder.pure),
    builder.scripts,
    [],
    exclude_binaries=True,
    name='BuildVocabulary',
    console=True,
    upx=False,
)
bundle = COLLECT(gui, cli, builder.binaries, builder.datas, name='WordBook', upx=False)
