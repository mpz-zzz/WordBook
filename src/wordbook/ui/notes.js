// One note per spelling, shared by every book and every view of the word.
const wordNotes = (() => {
  const notes = new Map();
  const key = word => word.trim().replace(/\s+/g, " ").replaceAll("’", "'").toLowerCase();
  let editing = "", busy = false;

  function paint(el) {
    const text = notes.get(key(el.dataset.word));
    el.classList.toggle("filled", !!text);
    el.classList.toggle("hidden", !text && el.classList.contains("note-preview"));
    el.textContent = text || "＋ 笔记";
    el.title = text ? "编辑笔记" : "添加笔记";
  }

  function control(word, preview = false) {
    const el = document.createElement("button");
    el.className = "word-note" + (preview ? " note-preview" : "");
    el.dataset.word = word;
    el.onclick = () => open(word);
    paint(el);
    return el;
  }

  function card(word) {
    byId("card-note").replaceChildren(control(word, true));
    byId("note-new").classList.toggle("hidden", notes.has(key(word)));
    byId("note-new").onclick = () => open(word);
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
      for (const el of document.querySelectorAll(".word-note")) {
        if (key(el.dataset.word) === key(editing)) paint(el);
      }
      const current = state.studyWords[state.studyIndex];
      if (current && key(current.head_word) === key(editing)) card(current.head_word);
      dialog.close();
      showToast(text ? "笔记已保存" : "笔记已清除");
    } catch {
      byId("note-error").textContent = "保存失败，请检查词库是否可写后重试。";
    } finally {
      input.readOnly = false;
      byId("note-save").disabled = false;
      busy = false;
    }
  }

  function init(saved) {
    for (const [word, text] of Object.entries(saved)) notes.set(word, text);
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
  }
  return {init, card, control};
})();
