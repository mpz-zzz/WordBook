"""Packaged readings and durable user shelves. Article IDs remain local."""
import hashlib
import json
import unicodedata
from functools import lru_cache
from pathlib import Path

BUILTINS = {"sample":"原创练习","te":"经济学人", "ky":"考研真题","cet":"四六级真题"}
RESERVED = {"全部文章","我的导入",*BUILTINS.values()}
ROOT = Path(__file__).parent

def fingerprint(ps):
    return hashlib.sha256("\n".join(ps).encode()).hexdigest()

@lru_cache(maxsize=1)
def catalog():
    rows = json.loads((ROOT / "ui/readings.json").read_bytes())
    pack = ROOT / "reading-pack.json"
    if pack.is_file():
        rows.extend(json.loads(pack.read_bytes()))
    articles = {a["id"]: a for a in rows}
    if len(articles) != len(rows):
        raise ValueError("内置文章编号重复")
    return articles

def ensure(c):
    c.execute("CREATE TABLE IF NOT EXISTS articles(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT,exam TEXT,body TEXT,sample INTEGER NOT NULL DEFAULT 0)")
    c.execute("CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY,value TEXT)")
    c.execute("CREATE TABLE IF NOT EXISTS shelves(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL, normalized TEXT UNIQUE NOT NULL)")
    c.execute("CREATE TABLE IF NOT EXISTS article_info(article INTEGER PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,builtin INTEGER UNIQUE,shelf TEXT NOT NULL DEFAULT 'user',retired INTEGER NOT NULL DEFAULT 0)")
    # A v1.7.0 database already has library_v2, but only the four practice texts.
    # Only match by content on the initial legacy conversion. Later user imports
    # keep their own IDs, category, editable status, and reading position.
    old = {}
    legacy = not c.execute("SELECT 1 FROM prefs WHERE key='library_v2'").fetchone()
    if legacy:
        for i, raw in c.execute("SELECT id,body FROM articles ORDER BY id"):
            old.setdefault(fingerprint(json.loads(raw)["ps"]), i)
            c.execute("INSERT OR IGNORE INTO article_info(article) VALUES(?)", (i,))
    installed = {row[0] for row in c.execute(
        "SELECT builtin FROM article_info WHERE builtin IS NOT NULL")}
    # Keep legacy practice texts in upgraded libraries without seeding them
    # into a new library that already has the full reading pack.
    has_pack = (ROOT / "reading-pack.json").is_file()
    for n, a in catalog().items():
        if n in installed or (has_pack and a["kind"] == "sample"):
            continue
        i = old.pop(fingerprint(a["ps"]), None) if old else None
        if i is None:
            focus = {"ky": "KaoYan", "cet": "CET4" if a["exam"] == "四级" else "CET6"}
            body = json.dumps({"ps": a["ps"], "zh": a.get("zh", []),
                               "focus": focus.get(a["kind"], "Current")}, ensure_ascii=False)
            i = c.execute("INSERT INTO articles(title,exam,body,sample) VALUES(?,?,?,1)",
                          (a["title"], a["exam"], body)).lastrowid
            c.execute("INSERT INTO article_info(article,builtin,shelf) VALUES(?,?,'')", (i,n))
        else:
            c.execute("UPDATE article_info SET builtin=?,shelf='',retired=0 WHERE article=?", (n,i))
    if legacy:
        c.execute("INSERT INTO prefs VALUES('library_v2','1')")


def names(c):
    return {"c"+str(i):n for i,n in c.execute("SELECT id,name FROM shelves ORDER BY id")}

def listing(c):
    items=[]
    for i,t,e,n,s in c.execute("""SELECT a.id,a.title,a.exam,m.builtin,m.shelf
        FROM articles a JOIN article_info m ON m.article=a.id WHERE m.retired=0
        ORDER BY m.builtin IS NOT NULL, m.builtin DESC, a.id DESC"""):
        meta=catalog().get(n)
        item=dict(id=i,title=t,exam=e,sample=bool(meta),shelf=s)
        if meta:
            item.update({k:meta[k] for k in ("kind","words","ref","title","origin","suffix")})
        items.append(item)
    # Use the same order for the first article, directory and next/previous controls.
    issues = iter(sorted((a for a in items if a.get("kind") == "te"), key=lambda a: a["ref"]))
    return [next(issues) if a.get("kind") == "te" else a for a in items]

def validate_name(c,value,skip=""):
    name=" ".join(str(value or "").split())
    norm=unicodedata.normalize("NFKC",name).casefold()
    if not name or len(name)>24 or any(unicodedata.category(x) in ("Cc","Cf") for x in name):
        raise ValueError("请输入 1 至 24 个字符的分类名。")
    if norm in RESERVED or c.execute("SELECT 1 FROM shelves WHERE normalized=? AND 'c'||id<>?",(norm,skip)).fetchone():
        raise ValueError("该分类已存在，请换一个名字。")
    return name,norm

def create(c,name):
    return "c"+str(c.execute("INSERT INTO shelves(name,normalized) VALUES(?,?)",validate_name(c,name)).lastrowid)

def destination(c,value):
    if value not in {"user",*BUILTINS,*names(c)}:
        raise ValueError("分类不存在，请重新选择。")
    return value

def manage(c,action,key,value,article):
    if action=="create":
        key=create(c,value)
    elif action in ("rename","remove"):
        if key not in names(c):
            raise ValueError("请选择自建分类。")
        if action=="rename":
            c.execute("UPDATE shelves SET name=?,normalized=? WHERE id=?",(*validate_name(c,value,key),int(key[1:])))
        else:
            c.execute("UPDATE article_info SET shelf=CASE WHEN builtin IS NULL THEN 'user' ELSE '' END WHERE shelf=?",(key,))
            c.execute("DELETE FROM shelves WHERE id=?",(int(key[1:]),))
    elif action in ("move","createMove"):
        row=c.execute("SELECT builtin FROM article_info WHERE article=? AND retired=0",(article,)).fetchone()
        if not row:
            raise ValueError("未找到文章。")
        if action=="createMove":
            key=create(c,value)
        if row[0] is not None:
            if key and key not in names(c):
                raise ValueError("自带文章仅可附加到自建分类。")
        else:
            destination(c,key)
        c.execute("UPDATE article_info SET shelf=? WHERE article=?",(key,article))
    else:
        raise ValueError("未知分类操作。")
    return dict(key=key,shelves=names(c),items=listing(c))
