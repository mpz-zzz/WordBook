// One note per spelling, shared by every book and every view of the word.
const wordNotes = (() => {
  const notes = new Map();
  const key = word => word.trim().replace(/\s+/g, " ").replaceAll("’", "'").toLowerCase();
  let editing = "", busy = false;

  // Match exact headwords across all books. Never borrow a lemma's progress.
  const cards = new Map();
  async function index(spellings) {
    const keys = [...new Set(spellings)].filter(k => !cards.has(k));
    if (!keys.length) return;
    const {words} = await api().reader_match(keys);
    for (const k of keys) {
      let word = Object.hasOwn(words, k) ? words[k] : null;
      if (!word && (k.length > 64 || !/^[a-z]+(?:['-][a-z]+)*$/.test(k))) {
        const rows = await api().list_words("all","ALL",k,"ALL","ALL");
        word = rows.find(w => key(w.head_word) === k);
      }
      if (!word && notes.has(k)) {
        const entry = await api().reader_lookup(k);
        word = {head_word:k, books:[], trans:entry?.translation ? [{tranCn:entry.translation}] : []};
      }
      if (word) cards.set(k,word);
    }
  }
  function sync(word) {
    const saved = cards.get(key(word.head_word));
    if (saved) Object.assign(saved, word);
  }
  function list() {
    const query = key(state.searchQuery);
    const all = [...notes.keys()].map(k => cards.get(k) || {head_word:k,books:[],trans:[]});
    const result = all.filter(w => !query || key([w.head_word, notes.get(key(w.head_word)),
      ...glossUI.rows(w).map(t=>t.tranCn)].join(" ")).includes(query));
    return {words:result.reverse(), total:all.length};
  }
  function count() {
    byId("badge-notes").textContent = notes.size;
  }

  function paint(el) {
    const text = notes.get(key(el.dataset.word));
    el.classList.toggle("filled", !!text);
    el.textContent = text || "＋ 笔记";
    el.title = text ? "编辑笔记" : "添加笔记";
  }

  function control(word) {
    const el = document.createElement("button");
    el.className = "word-note";
    el.dataset.word = word;
    el.onclick = () => open(word);
    paint(el);
    return el;
  }

  function card(word) {
    const preview = byId("card-note");
    const text = notes.get(key(word));
    preview.classList.toggle("hidden", !text);
    preview.querySelector(".card-note-text").textContent = text || "";
    byId("note-new").classList.toggle("hidden", !!text);
    preview.querySelector("button").onclick = byId("note-new").onclick = () => open(word);
  }

  function open(word) {
    if (busy || document.querySelector("dialog[open]")) return;
    editing = word;
    const input = byId("note-text");
    byId("note-word").textContent = word;
    input.value = notes.get(key(word)) || "";
    byId("note-error").textContent = "";
    input.oninput();
    byId("note-dialog").showModal();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  async function save() {
    if (busy) return;
    const dialog = byId("note-dialog");
    const input = byId("note-text");
    busy = true;
    input.readOnly = true;
    byId("note-save").disabled = true;
    try {
      const text = await api().save_word_note(editing, input.value);
      if (text) notes.set(key(editing), text);
      else notes.delete(key(editing));
      for (const el of document.querySelectorAll(".word-note[data-word]")) {
        if (key(el.dataset.word) === key(editing)) paint(el);
      }
      const current = currentCard();
      if (current && key(current.head_word) === key(editing)) card(current.head_word);
      if (text && !cards.has(key(editing))) {
        try { await index([key(editing)]); }
        catch { showToast("笔记已保存，暂时无法加载该词的学习状态"); }
      }
      dialog.close();
      count();
      if (state.activeTab === "notes") renderManageView();
      showToast(text ? "笔记已保存" : "笔记已清除");
    } catch {
      byId("note-error").textContent = "保存失败，请检查词库是否可写后重试。";
    } finally {
      input.readOnly = false;
      byId("note-save").disabled = false;
      busy = false;
    }
  }

  async function init(saved) {
    for (const [word, text] of Object.entries(saved)) notes.set(word, text);
    count();
    const dialog = byId("note-dialog");
    const input = byId("note-text");
    input.oninput = () => {
      byId("note-count").textContent = input.value.length + " / " + input.maxLength;
      const clearing = !input.value.trim() && notes.has(key(editing));
      byId("note-save").textContent = clearing ? "清除笔记" : "保存笔记";
      byId("note-save").disabled = !clearing && !input.value.trim();
    };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.ctrlKey && e.key.toLowerCase() === "f") e.preventDefault();
      if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        if (!e.repeat) byId("note-save").click();
      }
    };
    byId("note-save").onclick = save;
    byId("note-cancel").onclick = () => { if (!busy) dialog.close(); };
    try { await index(notes.keys()); }
    catch { showToast("部分笔记的学习状态未能加载"); }
  }
  return {init, card, control, open, index, sync, list, lookup: k => cards.get(key(k))};
})();
