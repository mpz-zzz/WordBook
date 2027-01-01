// One map drives both keyboard dispatch and visible hints. Persist only overrides.
function bindShortcuts(saved, dictionary) {
  const common = {
    phraseBank:["打开或关闭短语库","Ctrl+J"],
    phraseBooks:["选择短语库","Ctrl+B"],
    phraseOrder:["切换排序","Ctrl+O"],
    grade0:["全部等级","Ctrl+0"],
    grade1:["S 级 / 核心","Ctrl+1"],
    grade2:["A 级 / 常用","Ctrl+2"],
    grade3:["B 级 / 拓展","Ctrl+3"],
    grade4:["C 级","Ctrl+4"],
    grade5:["D 级","Ctrl+5"],
  };
  const cards = {
    phrasePage:["进入背短语","Ctrl+Shift+P"],
    psDetail:["查看完整解析","D"],
    psChinese:["始终显示中文","C"],
    psAuto:["自动发音","A"],
    psShuffle:["重新洗牌","R"],
    psPending:["待背列表","1"],
    psStarred:["收藏列表","2"],
    psMastered:["已熟列表","3"],
    psDeferred:["暂不背列表","4"],
  };
  const browser = {
    pbFavorite:["收藏或取消收藏","Ctrl+D"],
    pbExpand:["展开或收起全部解析","Ctrl+E"],
    pbRelated:["定位相关表达","Ctrl+I"],
    pbBack:["返回关联前的短语","Ctrl+Shift+Enter"],
    pbReset:["重置筛选，保留搜索词","Ctrl+Shift+F"],
  };
  const phraseActions={...common,...cards,...browser};
  const help=byId("phrase-keys"), bank=byId("pb-dialog");
  const openHelp=()=>{
    const lookup=bank.open;
    byId("phrase-keys-title").textContent=lookup?"英语短语库 · 快捷键":"背短语 · 快捷键";
    const entries=lookup?[["搜索短语","Ctrl+F"],["切换结果","↑ / ↓"],["滚动解析","PgUp / PgDn"],["关闭短语库","Esc"]]:
      Object.entries(phraseStudy.hints).map(([id,title])=>[title,label(active[id]).replace("Option","Alt")]);
    for(const [id,[title]] of Object.entries({...common,...(lookup?browser:cards)})){
      entries.push([!lookup&&id.startsWith("grade")?title.split(" / ")[0]:title,label(active[id]).replace("Option","Alt")]);
    }
    if(!lookup)entries.push(["选库时移动","↑ / ↓"],["勾选或取消","空格 / Enter"],["收起选库","Esc"]);
    byId("phrase-key-list").replaceChildren(...entries.map(([title,key])=>{
      const row=document.createElement("div"),kbd=document.createElement("kbd");
      kbd.textContent=key;row.append(title,kbd);return row;
    }));
    help.showModal();
  };
  byId("pb-help").onclick=openHelp;
  const actions = {
    prev: ["上一个", "Shift+Space", "btn-prev"],
    next: ["下一个", "Space", "btn-next"],
    reveal: ["显隐中文", "Alt", "meaning-mask"],
    expand: ["例句与短语", "E", "usage-toggle"],
    speak: ["发音", "V", "btn-speak"],
    favorite: ["收藏", "F", "btn-favorite"],
    formStar: ["阅读 · 收藏变形", "Shift+F"],
    defer: ["暂不背", "P", "btn-defer"],
    master: ["标熟移出", "M", "btn-master"],
    affix: ["构词表", "Ctrl+K", "affix-open"],
    lookup: ["查词", "Ctrl+F", "lookup-input"],
    jump: ["查词跳转", "Ctrl+Enter"],
    note: ["笔记", "N", "note-new"],
    link: ["关联", "L", "link-new"],
    linkEdit: ["编辑关联", "Shift+L", "link-edit"],
    linkJump: ["关联词跳转", "Ctrl+L", "link-jump"],
    undo: ["撤销", "Ctrl+Z", "toast-undo"],
    redo: ["重做", "Ctrl+Y"],
    ...phraseActions,
  };
  const ids = Object.keys(actions);
  const defaults = Object.fromEntries(ids.map(id => [id, actions[id][1]]));
  const aliases = {Space:"空格", Alt:"Option", ArrowUp:"↑", ArrowDown:"↓", ArrowLeft:"←", ArrowRight:"→"};
  const label = combo => combo.split("+").map(k => aliases[k] || k).join("+");
  const valid = combo => typeof combo === "string" &&
    /^(?:(?:Shift\+)?Alt|(?:Ctrl\+)?(?:Shift\+)?(?:[A-Z0-9]|Space|Arrow(?:Left|Right|Up|Down)|Enter|,|\.|\/|;|\[|\]|-|=))$/.test(combo);

  // Search still needs printable characters and the standard editing commands.
  const usableJump = combo => /^(Ctrl\+|(?:Shift\+)?(?:Alt|Enter|Space|Arrow\w+)$)/.test(combo)
    && !/^Ctrl\+(?:[ACVXYZ]|Shift\+Z)$/.test(combo);
  // The phrase finder keeps its search field focused while navigating.
  const fits = (id,combo) => id==="jump"?usableJump(combo):
    Object.hasOwn(common,id)||Object.hasOwn(browser,id)||id==="phrasePage" ?
      combo.startsWith("Ctrl+")&&!/^Ctrl\+(Shift\+)?(A|C|V|X|Z|Y|ArrowLeft|ArrowRight)$/.test(combo)&&combo!=="Ctrl+F" : true;
  let active = {...defaults};
  try {
    const overrides = JSON.parse(saved || "{}");
    // Keep existing bindings if an older version already used a new default.
    function migrate(id, alternatives) {
      if (overrides[id] || !Object.values(overrides).includes(defaults[id])) return;
      const taken = ids.map(action => overrides[action] ?? defaults[action]);
      overrides[id] = alternatives.find(key => !taken.includes(key));
    }
    migrate("formStar", [..."SGVFMPTURKJLOEDCIABXYQZWHN"].map(k => "Shift+" + k));
    migrate("expand", ["Shift+E", ..."DRTGHJKOUIBXC"]);
    migrate("jump", ["Ctrl+Shift+Enter", "Shift+Enter", "Enter", ..."JGBKLDIRUOPMN".split("").map(k => "Ctrl+" + k)]);
    migrate("linkJump", ["Ctrl+Shift+L", "Ctrl+J", ..."JGKRTUIOBDXCA"]);
    migrate("linkEdit", ["Ctrl+Shift+L", ..."LEJKRTUIOBDXCAG".split("").map(k => "Shift+" + k)]);
    migrate("affix", ["A", "Shift+A", ..."BGHJKQRTUWXY".split("").map(k => "Shift+" + k)]);
    for(const id of Object.keys(phraseActions)){
      migrate(id,[..."JBOGEDPKLIMNQRSTUW0123456789"].map(k=>"Ctrl+Shift+"+k));
    }
    const keys = ids.map(id => overrides[id] ?? defaults[id]);
    if (keys.every((key,i)=>valid(key)&&fits(ids[i],key)) && new Set(keys).size === ids.length) {
      ids.forEach((id, i) => { active[id] = keys[i]; });
    }
  } catch { /* Ignore malformed preferences without interrupting startup. */ }

  function hints() {
    const bar = document.querySelector(".shortcut-bar");
    bar.replaceChildren();
    for (const id of ids) {
      if (id === "formStar" || Object.hasOwn(phraseActions,id)) continue;
      const [name,,target] = actions[id];
      const key = label(active[id]);
      const help = key.replace("Option", "Alt");
      const el = target && byId(target);
      if (el) {
        el.setAttribute("aria-keyshortcuts", active[id].replace("Ctrl", "Control"));
        el.title = (el.dataset.actionTitle || name) + " (" + help + ")";
      }
      if (id === "note" || id === "link") el.textContent = "＋ " + name + " (" + key + ")";
      else if (id === "linkJump" || id === "linkEdit" || id === "affix") el.querySelector("kbd").textContent = key;
      else if (id === "lookup") document.querySelector("#lookup > kbd").textContent = key;
      else if (id === "jump") dictionary.setShortcut(active.jump, key);
      else {
        if (id === "undo") el.textContent = "撤销 (" + key + ")";
        if (id === "reveal") document.querySelector(".mask-tip kbd").textContent = key;
        if (id === "expand") el.querySelector("kbd").textContent = key;
        const hint = document.createElement("span");
        hint.dataset.action = id;
        const kbd = document.createElement("kbd");
        kbd.textContent = key;
        hint.title = help;
        hint.append(kbd, " " + name);
        bar.append(hint);
      }
    }
    for (const hint of document.querySelectorAll("#link-keys [data-key], #card-note [data-key]")) {
      hint.textContent = label(active[hint.dataset.key]);
    }
    reading.setShortcuts(active, label);
    phraseStudy.shortcuts(active, label, openHelp);
    phraseBank.shortcuts(active,label);
    document.querySelector('[data-tab="phrases"]').title="背短语 ("+label(active.phrasePage)+")";
    syncTemporaryHints();
  }
  hints();

  const dialog = byId("shortcut-dialog");
  const status = byId("shortcut-status");
  const swap = byId("shortcut-swap");
  const save = byId("shortcut-save");
  const buttons = {};
  let draft, recording, conflict, tap, busy = false;
  function refresh(message = "") {
    for (const id of ids) {
      const waiting = id === recording;
      buttons[id].textContent = waiting ? "请按键…" : label(draft[id]);
      buttons[id].setAttribute("aria-pressed", String(waiting));
      buttons[id].setAttribute("aria-label", actions[id][0] + "，" + buttons[id].textContent);
    }
    status.textContent = message;
    swap.hidden = !conflict;
    save.disabled = Boolean(recording) || busy;
  }
  function stop(message) {
    tap = recording = conflict = null;
    refresh(message);
  }
  for (const id of ids) {
    const section={phraseBank:"短语 · 选库与筛选",phrasePage:"背短语",pbFavorite:"英语短语库"}[id];
    if(section){
      const head=document.createElement("h3");
      head.className="phrase-key-section";head.textContent=section;
      byId("shortcut-grid").append(head);
    }
    const row = document.createElement("div");
    const button = buttons[id] = document.createElement("button");
    button.dataset.shortcut = id;
    button.onclick = () => {
      if (busy) return;
      tap = conflict = null;
      recording = recording === id ? null : id;
      refresh(recording === "jump" ? "仅在查词时生效，可用 Enter、Shift+Enter 或 Ctrl 组合键。" :
        recording ? "按下新快捷键，按 Esc 放弃本次录入。" : "");
    };
    row.append(actions[id][0], button);
    byId("shortcut-grid").append(row);
  }
  byId("shortcut-open").onclick = () => {
    closeMenus();
    draft = {...active};
    stop();
    dialog.showModal();
    buttons.next.focus();
  };
  function assign(combo) {
    conflict = ids.find(id => draft[id] === combo && id !== recording);
    if (!fits(recording,combo) || (conflict && !fits(conflict,draft[recording]))) {
      conflict = null;
      refresh("请使用不影响搜索输入和文字编辑的 Ctrl 组合键。");
      return;
    }
    if (conflict) {
      refresh(label(combo) + " 已用于「" + actions[conflict][0] + "」，可交换或按其他键。");
      return;
    }
    draft[recording] = combo;
    stop();
  }
  swap.onclick = () => {
    if (!conflict) return;
    [draft[recording], draft[conflict]] = [draft[conflict], draft[recording]];
    stop("已交换，保存后生效。");
  };
  byId("shortcut-reset").onclick = () => {
    if (busy) return;
    draft = {...defaults};
    stop("已恢复默认组合，保存后生效。");
  };
  byId("shortcut-cancel").onclick = () => { if (!busy) dialog.close(); };
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  dialog.onclose = () => { tap = recording = conflict = null; };
  save.onclick = async () => {
    if (recording || busy) return;
    busy = true;
    refresh("正在保存…");
    const changes = Object.fromEntries(ids.filter(id => draft[id] !== defaults[id]).map(id => [id, draft[id]]));
    try {
      await api().update_setting("shortcuts", JSON.stringify(changes));
      active = draft;
      hints();
      dialog.close();
      showToast("快捷键已保存");
    } catch {
      status.textContent = "快捷键未保存，请检查数据库写入权限。";
    } finally {
      save.disabled = busy = false;
    }
  };

  function blocked(e) {
    return document.hidden || e.defaultPrevented || e.isComposing || e.keyCode === 229 ||
      e.metaKey || e.getModifierState("AltGraph") || e.target.isContentEditable ||
      e.target.closest?.("#lookup, input:not([type=checkbox]), textarea, select") ||
      !byId("lookup-panel").classList.contains("hidden") ||
      document.querySelector("dialog[open], .menu-host > button[aria-expanded=true]");
  }

  function inLookup(e) {
    return e.target.closest?.("#lookup") && !byId("lookup-panel").classList.contains("hidden") &&
      !document.hidden && !document.querySelector("dialog[open]");
  }

  function dispatch(e, combo) {
    if (dialog.open && recording) {
      e.preventDefault();
      if (e.repeat) return;
      if (valid(combo)) assign(combo);
      else {
        conflict = null;
        refresh("请换用字母、数字、方向键、空格或 Option 等按键。");
      }
      return;
    }
    const id = ids.find(action => active[action] === combo);
    if(bank.open&&!help.open){
      if(Object.hasOwn(common,id)||Object.hasOwn(browser,id)){
        e.preventDefault();
        if(!e.repeat)phraseBank.handle(id);
      }
      return;
    }
    if (inLookup(e)) {
      dictionary.handleKey(e, combo === active.jump);
      return;
    }
    if (blocked(e)) return;
    if(id==="phraseBank"||id==="phrasePage"){
      e.preventDefault();
      if(!e.repeat){
        if(id==="phraseBank")phraseBank.open();
        else switchTab("phrases");
      }
      return;
    }
    if(Object.hasOwn(phraseActions,id)&&state.activeTab!=="phrases")return;
    if (id === "affix") {
      e.preventDefault();
      if (!e.repeat) byId("affix-open").click();
      return;
    }
    if (state.activeTab === "relations" && personalLinks.active()) {
      return personalLinks.handleShortcut(e, id, combo);
    }
    if (state.activeTab === "phrases") return phraseStudy.handle(e,id);
    if (state.activeTab === "reader") return reading.handleShortcut(e, id, combo);
    if (state.activeTab === "notes" && ["lookup","undo","redo"].includes(id)) {
      e.preventDefault();
      if (id === "lookup") {
        byId("search-input").focus();
        byId("search-input").select();
      } else if (!e.repeat) queueChange(id);
      return;
    }
    if (!id || id === "formStar" || id === "jump" || !studyReady) return;
    if (id === "lookup") {
      if (state.activeTab !== "study") return;
      e.preventDefault();
      byId("lookup-input").focus();
      byId("lookup-input").select();
    } else if (id === "undo" || id === "redo") {
      e.preventDefault();
      if (!e.repeat) queueChange(id);
    } else if (state.activeTab === "study" && state.studyMode === "card" && currentCard()) {
      e.preventDefault();
      if (e.repeat) return;
      if (id === "reveal") toggleCardChinese();
      else if (id === "expand") toggleCardUsage();
      else byId(actions[id][2]).click();
    }
  }

  // Option is a tap only if no other key (except Shift) or pointer intervenes.
  function cancelTap() { tap = null; }
  window.addEventListener("blur", cancelTap);
  for (const name of ["pointerdown", "visibilitychange", "focusin", "compositionstart"]) {
    document.addEventListener(name, cancelTap, true);
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Shift") {
      if (tap) tap.shift = true;
      return;
    }
    if (e.key === "Alt" && e.repeat) return;
    const wasPending = tap;
    cancelTap();
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
    if(e.key==="F1"&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&
        (help.open||bank.open||(state.activeTab==="phrases"&&!blocked(e)))){
      e.preventDefault();
      if(!e.repeat){if(help.open)help.close();else openHelp()}
      return;
    }
    if(state.activeTab==="phrases"&&!document.querySelector("dialog[open]")&&phraseStudy.menuKey(e,active.phraseBooks))return;
    if (e.key === "Escape") {
      if (dialog.open && recording) { e.preventDefault(); stop(); }
      else closeMenus();
      return;
    }
    if (e.key === "Alt") {
      if (wasPending || e.ctrlKey || e.metaKey || e.getModifierState("AltGraph")) return;
      const lookupTap = inLookup(e) && active.jump.endsWith("Alt");
      if (dialog.open ? !recording : blocked(e) && !lookupTap) return;
      tap = {code:e.code, shift:e.shiftKey};
      e.preventDefault();
      return;
    }
    if (e.key === "Tab" || e.key === "Control" || e.key === "Meta") return;
    if (e.altKey || e.metaKey || e.getModifierState("AltGraph")) return;
    if (!dialog.open && !inLookup(e) && !(e.ctrlKey&&bank.open) && (e.key === " " || e.key === "Enter")) {
      // Space still turns cards after a click on the summary. Enter toggles it.
      const cardSpace = e.key === " " && e.target.id === "usage-toggle";
      if (!cardSpace && e.target.matches?.("input, summary")) return;
      if (e.key === "Enter" && e.target.closest?.("button")) return;
    }
    const key = e.key === " " ? "Space" : e.shiftKey && /^Digit\d$/.test(e.code)?e.code.slice(-1):e.key.length === 1 ? e.key.toUpperCase() : e.key;
    dispatch(e, (e.ctrlKey ? "Ctrl+" : "") + (e.shiftKey ? "Shift+" : "") + key);
  });
  document.addEventListener("keyup", e => {
    if (!tap || e.key === "Shift") return;
    const pending = tap;
    cancelTap();
    if (e.key === "Alt" && pending.code === e.code && !e.ctrlKey && !e.metaKey) {
      dispatch(e, pending.shift || e.shiftKey ? "Shift+Alt" : "Alt");
    }
  });
}

function syncTemporaryHints() {
  const temporary = !!state.peek;
  for (const hint of document.querySelectorAll(".shortcut-bar [data-action]")) {
    const action = hint.dataset.action;
    if (["prev", "defer", "master"].includes(action)) hint.classList.toggle("hidden", temporary);
    if (action === "next") {
      const name = temporary ? "返回原进度" : "下一个";
      hint.lastChild.textContent = " " + name;
      byId("btn-next").title = name + " (" + hint.title + ")";
    }
  }
}
