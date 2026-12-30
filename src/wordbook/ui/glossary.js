// Built-in glosses can be overridden by imports and personal corrections.
const glossUI = (() => {
  let entries = new Map(), personal = new Set(), info;
  let files = [], busy = false, editing = "", confirmAction = "";
  const spelling = word => word.head_word.toLowerCase();
  const button = (text, handler) => {
    const el = document.createElement("button");
    el.className = "gloss-link";
    el.textContent = text;
    el.onclick = handler;
    return el;
  };
  function rows(word) {
    const entry = entries.get(spelling(word));
    return entry ? entryRows(entry) : word.trans;
  }
  function entryRows(entry) {
    return [...entry.main.map(([pos, tranCn]) => ({pos, tranCn})),
      ...entry.extra.map(([pos, tranCn]) => ({pos, tranCn, more:true}))];
  }
  function describe(entry) {
    return [entry.core, ...entry.main.map(([pos, value]) => pos + ". " + value)].filter(Boolean).join("；");
  }
  function meaning(member) {
    const entry = entries.get(member.key);
    return entry ? describe(entry) : member.meaning;
  }

  function renderMember(member) {
    const el = document.createElement("div");
    el.className = "link-meaning";
    const entry = entries.get(member.key);
    if (!entry) {
      el.textContent = member.meaning;
      return el;
    }
    if (entry.core) el.append(entry.core);
    el.insertAdjacentHTML("beforeend", formatTransHtml(entryRows(entry), {showAll:true}));
    return el;
  }

  function fullMeaningHtml(word) {
    const core = entries.get(spelling(word))?.core;
    const hint = core ? `<div class="gloss-core">${escapeHtml(core)}</div>` : "";
    return hint + formatTransHtml(rows(word), {showAll:true});
  }

  function renderCard(word, root = byId("card-trans")) {
    const key = spelling(word);
    const tools = document.createElement("div");
    tools.className = "gloss-tools";
    const title = document.createElement("span");
    title.textContent = personal.has(key) ? "我的释义" : "释义";
    tools.append(title);
    tools.append(button("修正", () => openEditor(word)));
    root.replaceChildren(tools);
    root.insertAdjacentHTML("beforeend", fullMeaningHtml(word));
  }
  async function read() {
    info = await api().get_glossary();
    entries = new Map(Object.entries(info.entries));
    personal = new Set(info.personal);
    byId("gloss-count").textContent = "内置校订 " + info.builtin.toLocaleString() + " 词　·　词库共 " +
      info.total.toLocaleString() + " 词　·　个人修正 " + personal.size + " 词";
    if (info.error) showToast("部分校订未加载，请检查「中文释义管理」");
  }
  async function refresh() {
    await read();
    if (state.activeTab === "study") {
      const scroll = main.scrollTop;
      renderStudyView();
      main.scrollTop = scroll;
    } else if (state.activeTab === "relations") {
      if (personalLinks.active()) personalLinks.render();
      else renderClusterDetail();
    } else if (state.activeTab === "reader") await reading.refresh();
    else await loadManageWords(false);
  }
  function message(id, text) {
    byId(id).textContent = text;
  }
  async function run(dialog, status, action) {
    if (busy) return;
    busy = true;
    dialog.inert = true;
    try {
      await action();
    } catch (err) {
      message(status, err.message || "操作失败，请检查文件及目录权限。");
    } finally {
      dialog.inert = false;
      busy = false;
    }
  }
  function check(result) {
    if (result.error) throw new Error(result.error);
    return result;
  }
  function resetManager() {
    files = [];
    confirmAction = "";
    byId("gloss-sample").replaceChildren();
    byId("gloss-apply").disabled = true;
    byId("gloss-undo").disabled = !info.canUndo || !!info.error;
    byId("gloss-pick").disabled = !!info.error;
    byId("gloss-export").disabled = !!info.error;
    message("gloss-info", info.error || "导入前会校验单词清单和格式，并预览前六个变化。");
  }
  function manager() {
    const dialog = byId("gloss-manager"), input = byId("gloss-files");
    byId("gloss-open").onclick = () => {
      closeMenus();
      resetManager();
      dialog.showModal();
    };
    byId("gloss-close").onclick = () => dialog.close();
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclose = () => { files = []; input.value = ""; };
    byId("gloss-pick").onclick = () => { input.value = ""; input.click(); };
    input.onchange = () => run(dialog, "gloss-info", async () => {
      resetManager();
      const picked = [...input.files];
      if (!picked.length) return;
      if (picked.some(f => f.size > 512*1024) || picked.reduce((n,f) => n+f.size,0) > 24000000)
        throw new Error("每个 JSON 文件不能超过 512 KB，单次合计不超过 24 MB。请分批导入。");
      message("gloss-info", "正在检查文件…");
      files = await Promise.all(picked.map(async f => ({name:f.name, text:await f.text()})));
      const data = check(await api().import_glosses(files, false));
      message("gloss-info", "新增 " + data.new + " 词，替换 " + data.replaced + " 词，未变 " +
        data.unchanged + " 词，跳过 " + data.skipped + " 词。保留个人修正 " + data.protected + " 词。");
      for (const [word, entry] of Object.entries(data.preview)) {
        const row = document.createElement("p"), name = document.createElement("strong");
        name.textContent = word;
        row.append(name, "　" + describe(entry));
        byId("gloss-sample").append(row);
      }
      byId("gloss-apply").disabled = !(data.new + data.replaced);
    });
    byId("gloss-apply").onclick = () => run(dialog, "gloss-info", async () => {
      check(await api().import_glosses(files, true));
      await refresh();
      resetManager();
      message("gloss-info", "已导入，返回学习页面即可查看。");
    });
    byId("gloss-undo").onclick = () => run(dialog, "gloss-info", async () => {
      if (confirmAction !== "undo") {
        resetManager();
        confirmAction = "undo";
        return message("gloss-info", "再次点击「撤销上次导入」恢复上次导入前的版本。个人修正不受影响。");
      }
      check(await api().undo_glosses());
      await refresh();
      resetManager();
      message("gloss-info", "已撤销上次导入。");
    });
  }

  function exporter() {
    const dialog = byId("gloss-exporter"), query = byId("export-query"), book = byId("export-book");
    const list = byId("export-list"), all = byId("export-all"), filter = byId("export-filter");
    const prefill = byId("export-prefill"), current = byId("export-current");
    const selected = new Set(), catalog = new Map();
    let results = [], onlySelected = false, limit = 60;
    for (const [code, name] of Object.entries({...BOOK_LABELS, Reading:"阅读生词"})) {
      book.add(new Option(name, code));
    }
    function summary() {
      const count = selected.size;
      const checked = results.filter(k => selected.has(k)).length;
      all.checked = !!checked && checked === results.length;
      all.indeterminate = !!checked && checked < results.length;
      all.disabled = !results.length;
      filter.setAttribute("aria-pressed", String(onlySelected));
      filter.textContent = onlySelected ? "显示全部" : "只看已选";
      byId("export-clear").disabled = byId("export-save").disabled = !count;
      message("export-total", "已选 " + count.toLocaleString() + " 词");
      message("export-count", "（" + results.length.toLocaleString() + "）");
      message("export-batch", count ? Math.ceil(count / 50) + " 份 JSON · 每份最多 50 词" : "每份最多 50 词");
      const custom = [...selected].filter(k => personal.has(k)).length;
      const empty = [...selected].filter(k => !entries.has(k)).length;
      const hints = [prefill.checked ? "包含当前显示的释义。" : "所有词的值均为 null，由 AI 填写。"];
      if (prefill.checked && empty) hints.push(empty + " 词暂无校订释义，将填 null。");
      if (custom) hints.push(custom + " 词有个人修正，导入后仍优先显示个人版本。");
      hints.push("随附 AI 校订提示词，不含笔记或学习记录。");
      message("export-hint", hints.join(""));
    }
    function render(reset = true) {
      if (reset) { limit = 60; list.scrollTop = 0; }
      const q = query.value.trim().toLowerCase(), prefix = [], rest = [];
      for (const [k, row] of catalog) {
        if (onlySelected && !selected.has(k)) continue;
        if (book.value && !row.books.includes(book.value)) continue;
        if (!q || k.startsWith(q)) prefix.push(k);
        else if (k.includes(q) || row.search.includes(q)) rest.push(k);
      }
      results = prefix.concat(rest);
      const fragment = document.createDocumentFragment();
      for (const k of results.slice(0, limit)) {
        const label = document.createElement("label"), box = document.createElement("input");
        const head = document.createElement("strong"), text = document.createElement("span");
        box.type = "checkbox";
        box.checked = selected.has(k);
        box.onchange = () => {
          if (box.checked) selected.add(k); else selected.delete(k);
          byId("export-result").hidden = true;
          if (onlySelected) render(false); else summary();
        };
        head.textContent = k;
        text.textContent = (personal.has(k) ? "个人修正 · " : "") + catalog.get(k).gloss;
        text.title = text.textContent;
        label.append(box, head, text);
        fragment.append(label);
      }
      if (!results.length) {
        const empty = document.createElement("p");
        empty.textContent = onlySelected && !selected.size ? "还没有选择单词" : "没有匹配的单词，请切换词书或修改搜索内容。";
        fragment.append(empty);
      }
      if (results.length > limit) fragment.append(button("显示更多", () => { limit += 60; render(false); }));
      list.replaceChildren(fragment);
      summary();
    }
    function resetFilters() {
      onlySelected = false;
      query.value = book.value = "";
    }
    function addWords(words) {
      for (const k of words) selected.add(k);
      resetFilters();
      onlySelected = true;
      byId("export-result").hidden = true;
      render();
    }
    byId("gloss-export").onclick = () => run(byId("gloss-manager"), "gloss-info", async () => {
      const rows = await api().glossary_catalog();
      catalog.clear();
      for (const [k, books] of rows) {
        const entry = entries.get(k);
        const gloss = entry ? describe(entry) : "暂无校订释义";
        catalog.set(k, {books:books.split(","), gloss, search:gloss + (entry?.extra.map(r => r[1]).join(" ") || "")});
      }
      for (const k of selected) if (!catalog.has(k)) selected.delete(k);
      const card = state.activeTab === "study" && state.studyMode === "card" && currentCard();
      const key = card && spelling(card);
      current.hidden = !catalog.has(key);
      current.textContent = key ? "＋ 当前词 " + key : "";
      current.onclick = () => addWords([key]);
      resetFilters();
      render();
      dialog.showModal();
      query.focus();
    });
    query.oninput = book.onchange = () => render();
    filter.onclick = () => {
      onlySelected = !onlySelected;
      query.value = book.value = "";
      render();
    };
    all.onchange = () => {
      for (const k of results) { if (all.checked) selected.add(k); else selected.delete(k); }
      byId("export-result").hidden = true;
      render(false);
    };
    byId("export-clear").onclick = () => {
      selected.clear();
      onlySelected = false;
      byId("export-result").hidden = true;
      render();
    };
    const bulk = byId("export-bulk"), input = byId("export-words"), paste = byId("export-paste");
    paste.onclick = () => {
      bulk.hidden = !bulk.hidden;
      paste.setAttribute("aria-expanded", String(!bulk.hidden));
      if (!bulk.hidden) input.focus();
    };
    byId("export-add").onclick = () => {
      const matched = new Set(), missing = new Set();
      for (const line of input.value.toLowerCase().replaceAll("’","'").split(/[\n\r,，;；、\t]+/)) {
        const value = line.trim();
        if (!value) continue;
        for (const word of catalog.has(value) ? [value] : value.split(/\s+/)) {
          if (catalog.has(word)) matched.add(word); else missing.add(word);
        }
      }
      const before = selected.size;
      if (matched.size) addWords(matched);
      input.value = [...missing].join("\n");
      message("export-feedback", "新增 " + (selected.size - before) + " 词，已选词自动去重。" +
        (missing.size ? "未匹配 " + missing.size + " 项，已留在上方。" : ""));
    };
    prefill.onchange = () => { byId("export-result").hidden = true; summary(); };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    byId("export-close").onclick = () => dialog.close();
    const folder = byId("export-folder");
    byId("export-save").onclick = () => run(dialog, "export-status", async () => {
      byId("export-result").hidden = false;
      folder.hidden = true;
      message("export-status", "请选择保存位置，软件会新建一个模板文件夹。");
      const result = check(await api().export_glosses([...selected], prefill.checked));
      if (result.cancelled) return message("export-status", "已取消导出，选词已保留。");
      folder.hidden = false;
      message("export-status", "已导出 " + result.words + " 词，共 " + result.files + " 份 JSON 和一份提示词。保存位置为 " + result.path);
      folder.scrollIntoView({block:"nearest"});
    });
    folder.onclick = () => run(dialog, "export-status", async () => check(await api().open_gloss_export()));
  }

  function addRow(pos = "v", text = "", extra = false) {
    const row = document.createElement("div");
    const part = document.createElement("select"), kind = document.createElement("select");
    const value = document.createElement("input");
    part.setAttribute("aria-label", "词性");
    kind.setAttribute("aria-label", "显示位置");
    for (const p of info.pos) part.add(new Option(p, p));
    part.value = pos;
    value.maxLength = 80;
    value.placeholder = "中文释义及适用语境";
    value.value = text;
    kind.add(new Option("常用", "main"));
    kind.add(new Option("更多", "extra"));
    kind.value = extra ? "extra" : "main";
    row.append(part, value, kind, button("删除", () => row.remove()));
    byId("gloss-rows").append(row);
    return value;
  }
  function openEditor(word) {
    editing = spelling(word);
    confirmAction = "";
    const current = entries.get(editing);
    message("gloss-edit-title", "修正释义 · " + word.head_word);
    byId("gloss-core").value = current?.core || "";
    byId("gloss-rows").replaceChildren();
    const source = rows(word);
    // Legacy imports may contain broken POS labels, OCR debris or very long technical lists.
    const editable = current ? source : source.filter(item =>
      info.pos.includes(item.pos) && item.tranCn.length <= 80 &&
      /^[\u3400-\u9fff0-9 ，。、；：！？（）《》【】“”‘’…—·～\-％/]+$/u.test(item.tranCn));
    for (const item of editable) addRow(item.pos, item.tranCn, item.more);
    if (!editable.length) addRow("n");
    byId("gloss-reset").hidden = !personal.has(editing);
    message("gloss-msg", "常用 1–6 条，更多最多 12 条，每条最多 80 字。" +
      (source.length > editable.length ? "部分原始义项格式不符，未自动填入，可手动补充。" : "请核对词性和用法。"));
    byId("gloss-editor").showModal();
  }
  function editor() {
    const dialog = byId("gloss-editor");
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.oninput = () => { confirmAction = ""; };
    byId("gloss-cancel").onclick = () => dialog.close();
    byId("gloss-add").onclick = () => addRow().focus();
    const save = entry => run(dialog, "gloss-msg", async () => {
      check(await api().save_gloss(editing, entry));
      await refresh();
      dialog.close();
      showToast(entry ? "已保存个人修正" : "已清除个人修正");
    });
    byId("gloss-save").onclick = () => {
      const entry = {core:byId("gloss-core").value.trim(), main:[], extra:[]};
      for (const row of byId("gloss-rows").children) {
        const [part, value, kind] = row.children;
        entry[kind.value].push([part.value, value.value.trim()]);
      }
      save(entry);
    };
    byId("gloss-reset").onclick = () => {
      if (confirmAction === "reset") return save(null);
      confirmAction = "reset";
      message("gloss-msg", "再次点击清除个人修正，恢复默认释义。");
    };
  }
  async function init() {
    await read();
    manager();
    exporter();
    editor();
  }
  return {init, renderCard, renderMember, fullMeaningHtml, rows, meaning};
})();
