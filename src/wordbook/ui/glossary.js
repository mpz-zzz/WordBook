// Keep the original book data on each word. Revisions are a separate, replaceable layer.
const glossUI = (() => {
  let entries = new Map(), personal = new Set(), info, shortcut, shortcutLabel;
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
    if (!entry) return word.trans;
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

  function setShortcut(combo, label) {
    shortcut = combo;
    shortcutLabel = label;
    const summary = document.querySelector("#card-trans .extra-meanings > summary");
    if (!summary) return;
    summary.setAttribute("aria-keyshortcuts", combo.replace("Ctrl", "Control"));
    const kbd = document.createElement("kbd");
    kbd.textContent = label;
    summary.replaceChildren("更多释义 ", kbd);
  }
  function toggle() {
    const details = document.querySelector("#card-trans .extra-meanings");
    if (!details) return showToast("这个单词没有更多释义");
    if (byId("meaning-body").inert) {
      state.cardChineseOverride = true;
      updateCardMask();
      details.open = true;
    } else {
      details.open = !details.open;
    }
    if (details.open) details.scrollIntoView({block:"nearest"});
  }
  function renderCard(word) {
    const root = byId("card-trans"), key = spelling(word), entry = entries.get(key);
    const tools = document.createElement("div");
    tools.className = "gloss-tools";
    const title = document.createElement("span");
    title.textContent = personal.has(key) ? "我的释义" : entry ? "校订释义" : "常用释义";
    tools.append(title);
    let original;
    if (entry) {
      original = document.createElement("div");
      original.className = "gloss-original";
      original.hidden = true;
      original.innerHTML = formatTransHtml(word.trans.map(t => ({...t, more:false})));
      const show = button("查看原释义", () => {
        original.hidden = !original.hidden;
        show.textContent = original.hidden ? "查看原释义" : "收起原释义";
        show.setAttribute("aria-expanded", String(!original.hidden));
      });
      show.setAttribute("aria-expanded", "false");
      tools.append(show);
    }
    tools.append(button("修正", () => openEditor(word)));
    root.replaceChildren(tools);
    if (entry?.core) {
      const core = document.createElement("div");
      core.className = "gloss-core";
      core.textContent = entry.core;
      root.append(core);
    }
    root.insertAdjacentHTML("beforeend", formatTransHtml(rows(word)));
    if (original) root.append(original);
    setShortcut(shortcut, shortcutLabel);
  }
  async function read() {
    info = await api().get_glossary();
    entries = new Map(Object.entries(info.entries));
    personal = new Set(info.personal);
    byId("gloss-count").textContent = "已导入 " + info.count.toLocaleString() + " / " +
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
    } else await loadManageWords(false);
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
        throw new Error("请检查文件大小，选择 results 中的 JSON，或分批导入。");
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
      message("gloss-msg", "再次点击清除个人修正，恢复已导入的释义或原词库内容。");
    };
  }
  async function init() {
    await read();
    manager();
    editor();
  }
  return {init, setShortcut, toggle, renderCard, rows, meaning};
})();
