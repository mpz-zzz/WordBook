"""Isolated reader tests. No user data, network, or Windows registration required."""
import base64
import io
import json
import sqlite3
import zipfile
from pathlib import Path
from unittest.mock import patch
import pytest

from tests.test_db import _seed_db
from wordbook.db import VocabDB
from wordbook.reader import Reader, extract_text, open_resource


@pytest.fixture
def reader(tmp_path):
    path=tmp_path/"vocab.db"
    _seed_db(path)
    return Reader(VocabDB(path))


def test_examples_and_doc_persistence(reader):
    library=reader.library()
    assert len(library["items"])==4
    for a in library["items"]:
        doc=reader.library(a["id"])["article"]
        assert a["sample"] and len(doc["ps"])==len(doc["zh"])
        assert not reader.delete(a["id"])
    new=reader.save(dict(title="Read it",exam="六级",ps=["At the gate."],zh=["在门口。"]))
    doc=reader.library(new)["article"]
    doc.update(marks=[{"from":0,"to":0,"start":0,"end":2,"text":"At","kind":"word"}],scroll=42)
    reader.save(doc)
    loaded=Reader(reader.db).library()["article"]
    assert loaded==doc
    assert reader.delete(new)
    assert reader.library()["article"]["sample"]


def test_existing_word_never_resets_progress(reader):
    db=reader.db
    card=db.lookup_card("campus")
    db.set_favorite(card["id"],True)
    db.set_mastered(card["id"],True)
    for _ in range(2):
        assert reader.add("campus","","The campus is quiet.","Title")["total"]==1
    word=db.lookup_card("campus")
    assert word["is_mastered"] and word["is_favorite"]
    assert word["books"]==["CET4","Reading"]
    assert len(word["sentences"])==2 and word["sentences"][0]["sContent"]=="The campus is quiet."
    assert not db.get_study_words("Reading")
    db.set_mastered(card["id"],False)
    assert db.get_study_words("Reading")[0]["head_word"]=="campus"
    assert db.get_stats("ALL")["total"]==3


def test_add_custom_and_reopen(reader):
    with pytest.raises(ValueError):
        reader.add("custom","","","")
    reader.add("microcontroller","微控制器","A microcontroller.","Electronics")
    db=VocabDB(reader.db.db_path)
    assert db.lookup_card("microcontroller")["trans"][0]["tranCn"]=="微控制器"
    assert len(db.get_study_words("CET4,Reading"))==3
    assert len(db.get_study_words("Reading","random"))==1
    assert db.get_stats("CET4")["total"]==2


def test_dictionary_inflections(reader):
    with sqlite3.connect(reader.dictionary) as c:
        c.execute("CREATE TABLE stardict(word TEXT, exchange TEXT)")
        c.execute("INSERT INTO stardict VALUES('abandoned','0:abandon/1:pd')")
    m=reader.match(["campus's","abandoned","abandon","toString"])
    assert m["resolved"]["campus's"]=="campus"
    assert m["resolved"]["abandoned"]=="abandon"
    assert "KaoYan" in m["words"]["abandon"]["books"]


def test_small_local_files():
    assert extract_text("txt",base64.b64encode("The river.\n河流".encode()))["text"]=="The river.\n河流"
    body=io.BytesIO()
    with zipfile.ZipFile(body,"w") as z:
        z.writestr("word/document.xml",'<w:document xmlns:w="urn:docx"><w:body><w:p><w:r><w:t>Hello </w:t></w:r>'
                   '<w:r><w:t>reader.</w:t></w:r></w:p><w:p><w:r><w:t>It works.</w:t></w:r></w:p></w:body></w:document>')
    assert extract_text("docx",base64.b64encode(body.getvalue()))["text"]=="Hello reader.\n\nIt works."
    assert "error" in extract_text("txt","")
    assert "error" in extract_text("exe","")
    assert "error" in extract_text("pdf","")


def test_real_pdf_text_and_blank_page():
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
    w=PdfWriter()
    page=w.add_blank_page(width=612,height=792)
    stream=io.BytesIO()
    w.write(stream)
    assert "OCR" in extract_text("pdf",base64.b64encode(stream.getvalue()))["error"]
    font=DictionaryObject({NameObject("/Type"):NameObject("/Font"),NameObject("/Subtype"):NameObject("/Type1"),
                          NameObject("/BaseFont"):NameObject("/Helvetica")})
    page[NameObject("/Resources")]=DictionaryObject({
        NameObject("/Font"):DictionaryObject({NameObject("/F1"):font})})
    text=DecodedStreamObject()
    text.set_data(b"BT /F1 14 Tf 100 700 Td (Hello from a paper.) Tj ET")
    page[NameObject("/Contents")]=w._add_object(text)
    stream=io.BytesIO()
    w.write(stream)
    assert extract_text("pdf",base64.b64encode(stream.getvalue()))["text"]=="Hello from a paper."


def test_offline_and_opt_in_request(reader,monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY",raising=False)
    with patch("wordbook.reader.request.urlopen") as http:
        assert "error" in reader.ask("Hello")
        assert not http.called
        reader.configure("EXAMPLE","gpt-5-mini")
        reply={"output":[{"type":"reasoning"},{"type":"message","content":[{"type":"output_text","text":"你好"}]}]}
        http.return_value=io.BytesIO(json.dumps(reply).encode())
        assert reader.ask("Hello")=={"answer":"你好"}
        req=http.call_args.args[0]
        assert req.full_url=="https://api.openai.com/v1/responses"
        payload=json.loads(req.data)
        assert not payload['store'] and payload["input"]=="Hello" and b'EXAMPLE' not in req.data
    assert not Reader(reader.db).library()["ready"]
    assert not open_resource("file:///private")


@pytest.mark.parametrize("exam", ["考研英语一","考研英语二","四级","六级","雅思","托福","GRE"])
def test_import_each_exam(reader,exam):
    reader.library()
    key=reader.save(dict(title="Paper",exam=exam,ps=["A full passage."]))
    assert reader.library(key)["article"]["exam"]==exam


def test_shelves_persist_and_removal_preserves_articles(reader):
    sample = reader.library()["article"]
    key = reader.shelves("create", value="Science")["key"]
    assert "error" in reader.shelves("create", value=" science ")
    reader.shelves("move", key, article=sample["id"])
    article = reader.save(dict(title="Morning", exam="其他", ps=["It is early."], shelf=key))
    assert Reader(reader.db).library(article)["article"]["shelf"] == key
    assert reader.shelves("rename", key, "Daily")["shelves"][key] == "Daily"
    reader.shelves("remove", key)
    assert reader.library(article)["article"]["shelf"] == "user"
    assert reader.library(sample["id"])["article"]["shelf"] == ""
    assert not reader.delete(sample["id"])


def test_upgrade_adds_catalog_once_without_overwriting_imports(reader, monkeypatch):
    from wordbook import catalog
    first = reader.library()["article"]
    key = reader.shelves("create", value="Reading Club")["key"]
    reader.shelves("move", key, article=first["id"])
    reader.save(dict(first, scroll=310))
    user_id = reader.save(dict(title="Personal", exam="其他", ps=["Shared text."], shelf=key))
    original = reader.library(user_id)["article"]
    plus = dict(catalog.catalog())
    # The publication ID can equal an existing local article ID.
    plus[user_id] = dict(id=user_id, title="Paper", ref="Set 1", exam="六级", kind="cet",
                         ps=["Shared text."], words=2, origin="topic", suffix="")
    monkeypatch.setattr(catalog, "catalog", lambda: plus)
    with sqlite3.connect(reader.path) as c:
        assert c.execute("SELECT value FROM prefs WHERE key='library_v2'").fetchone()
    for _ in range(2):
        upgraded = Reader(reader.db).library()
        assert upgraded["article"] == original
        assert len(upgraded["items"]) == 6
    new = next(a for a in upgraded["items"] if a.get("kind") == "cet")
    assert new["id"] != user_id and new["sample"]
    assert reader.library(new["id"])["article"]["focus"] == "CET6"
    old = reader.library(first["id"])["article"]
    assert old["scroll"] == 310 and old["shelf"] == key
    assert reader.delete(user_id) and not reader.delete(new["id"])


def test_catalog_rejects_conflicting_ids(tmp_path, monkeypatch):
    from wordbook import catalog
    monkeypatch.setattr(catalog, "ROOT", tmp_path)
    (tmp_path / "ui").mkdir()
    for file in (tmp_path / "ui/readings.json", tmp_path / "reading-pack.json"):
        file.write_text('[{"id": 1}]', encoding="utf8")
    with pytest.raises(ValueError, match="编号重复"):
        catalog.catalog.__wrapped__()

def test_full_pack_on_fresh_install_and_upgrade(reader, tmp_path, monkeypatch):
    from wordbook import catalog
    samples = list(catalog.catalog().values())
    previous = reader.library()["article"]
    reader.save(dict(previous, scroll=270))
    folder = tmp_path / "catalog"
    (folder / "ui").mkdir(parents=True)
    (folder / "ui/readings.json").write_text(json.dumps(samples), "utf8")
    article = dict(id=51, title="Study", ref="2024", exam="四级", kind="cet",
                   ps=["Practice reading."], words=2, origin="topic", suffix="")
    (folder / "reading-pack.json").write_text(json.dumps([article]), "utf8")
    monkeypatch.setattr(catalog, "ROOT", folder)
    monkeypatch.setattr(catalog, "catalog", catalog.catalog.__wrapped__)
    fresh = tmp_path / "fresh"
    fresh.mkdir()
    _seed_db(fresh / "vocab.db")
    new = Reader(VocabDB(fresh / "vocab.db"))
    for _ in range(2):
        assert [a["kind"] for a in new.library()["items"]] == ["cet"]
        assert len(reader.library()["items"]) == 5
        assert reader.library(previous["id"])["article"]["scroll"] == 270
