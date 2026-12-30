// Personal groups deliberately have their own search and selection. A group may
// span several books and even include entries found only in the offline dictionary.
const personalLinks = (() => {
  let groups = [], mine = false, focus = "";
  let formsMode = false, selectedForm = "", previousFocus = "", otherFilter = "";
  const key = word => word.trim().replaceAll("’", "'").toLowerCase();
  const groupOf = k => groups.find(g => g.members.some(m => m.key === k));
  const connects = (edge, k) => edge.a === k || edge.b === k;
  const pairOf = (a, b) => groupOf(a)?.edges.find(e => connects(e, a) && connects(e, b));
  function make(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    return el;
  }
  function button(cls, text, action) {
    const el = make("button", cls, text);
    el.onclick = action;
    return el;
  }
  async function refresh(data) {
    groups = data;
    byId("link-mine").textContent = "我的关联 (" + groups.length + ")";
    try { await wordNotes.index(groups.flatMap(g => g.members.map(m => m.key))); }
    catch { showToast("部分关联词的学习状态未能加载"); }
  }
  function related(group, k) {
    const members = new Map(group.members.map(m => [m.key, m]));
    return group.edges.filter(edge => connects(edge, k)).map(edge => {
      const member = members.get(edge.a === k ? edge.b : edge.a);
      return {word: member.word, member, note: edge.note};
    });
  }

  function briefMeaning(member) {
    const first = glossUI.rows({head_word: member.key})?.[0]?.tranCn;
    if (first) return first;
    // Dictionary-only links keep a plain-text translation with the saved pair.
    const line = (member.meaning || "").trim().split(/[\n;；]/, 1)[0];
    return /[\u3400-\u9fff]/.test(line) ? line.replace(/^[a-z]+\.\s*/i, "").split(", ", 1)[0] : "";
  }

  let targets = [];
  function card(word, get = byId, readerJump = null) {
    const inReader = !!readerJump;
    if (!inReader) targets = [];
    const k = key(word), group = groupOf(k);
    get("link-new").onclick = () => open(word);
    const pairs = get("card-pairs");
    pairs.replaceChildren();
    get("card-links").classList.toggle("hidden", !group);
    if (!group) return;
    // Notes describe individual edges, not every member of the connected group.
    const choices = related(group, k);
    if (inReader) {
      get("link-edit").onclick = () => selectTarget("编辑", other => open(word, other), choices);
      get("link-jump").onclick = () => selectTarget("跳转", readerJump, choices);
    } else targets = choices;
    for (const {word: other, member, note} of choices) {
      const row = button("card-pair", "", () => open(word, other));
      const brief = briefMeaning(member);
      row.append(make("strong", "", other));
      if (brief) row.append(make("span", "card-pair-brief", brief));
      if (note) row.append(make("span", "card-pair-note", note));
      row.title = note ? "编辑关联说明：" + note : "添加关联说明";
      pairs.append(row);
    }
    const graphButton = get("link-current");
    graphButton.title = "查看 " + group.members.length + " 个单词的关联图和说明";
    graphButton.onclick = () => {
      setMode(true);
      focus = k;
      byId("link-filter").value = "";
      switchTab("relations");
    };
  }
  function controls() {
    const visible = mine && state.activeTab === "relations";
    byId("link-controls").classList.toggle("hidden", !visible);
    byId("relation-controls").classList.toggle("hidden", visible || state.activeTab !== "relations");
    for (const id of ["book-button", "filter-button"]) {
      byId(id).parentElement.classList.toggle("hidden", visible || state.activeTab === "notes");
    }
    if (visible || state.activeTab === "notes") byId("filter-chips").classList.add("hidden");
  }
  function setMode(value) {
    mine = !!value;
    const filter = byId("link-filter");
    if (formsMode !== (value === "forms")) {
      [filter.value, otherFilter] = [otherFilter, filter.value];
      [focus, previousFocus] = [previousFocus, focus];
    }
    formsMode = value === "forms";
    filter.placeholder = formsMode ? "搜索原形、变形、原句或标题" : "搜索我的关联或说明";
    filter.setAttribute("aria-label", filter.placeholder);
    byId("link-keys").setAttribute("aria-label", formsMode ? "变形收藏快捷键" : "我的关联快捷键");
    byId("view-relations").classList.toggle("personal", mine);
    byId("view-relations").classList.toggle("form-links", formsMode);
    const tab = formsMode ? "link-forms" : mine ? "link-mine" : "link-auto";
    for (const id of ["link-auto", "link-mine", "link-forms"]) {
      const active = id === tab;
      byId(id).classList.toggle("active", active);
      byId(id).setAttribute("aria-pressed", String(active));
    }
  }

  let matches = [], displayed = [], currentGroup;

  function selectWord(k, scroll = false) {
    focus = k;
    for (const card of byId("link-detail").querySelectorAll(".link-word")) {
      const selected = card.dataset.key === k;
      card.classList.toggle("selected", selected);
      card.querySelector(".link-name").setAttribute("aria-pressed", String(selected));
    }
    if (scroll) {
      const selected = byId("link-detail").querySelector(".selected");
      if (document.activeElement.closest(".link-word, .link-wire")) {
        selected.querySelector(".link-name").focus({preventScroll:true});
      }
      selected.scrollIntoView({block:"nearest"});
    }
  }

  function wordCard(m, role = "") {
    const card = make("article", "link-word");
    card.dataset.key = m.key;
    const header = make("div", "link-word-head");
    const name = button("link-name", m.word, () => selectWord(m.key));
    const tools = make("div", "link-word-tools");
    tools.append(button("", "发音", () => speakWord(m.word)),
      button("", "笔记", () => wordNotes.open(m.word)));
    if (!role) {
      const word = wordNotes.lookup(m.key);
      if (word?.id) tools.append(button(word.is_mastered ? "is-known" : "", word.is_mastered ? "取消标熟" : "标熟",
        () => queueChange("mastered", word)));
      tools.append(button("", "＋ 关联", () => open(m.word)));
    }
    else card.append(make("span", "form-role", role));
    header.append(name, tools);
    card.append(header, role ? make("div", "link-meaning", "正在查词…") : glossUI.renderMember(m));
    card.onfocusin = () => selectWord(m.key);
    card.onclick = () => selectWord(m.key);
    return card;
  }

  // Keep the reading pair's identity separate from user-created graph edges.
  function syncForm(row) {
    if (!formsMode) return;
    if (formStars.has(row.raw, row.base)) selectedForm = formStars.key(row);
    render();
  }
  function showForm(row) {
    setMode("forms");
    selectedForm = formStars.key(row);
    focus = key(row.raw);
    byId("link-filter").value = "";
    if (state.activeTab === "relations") {
      updateControls();
      render();
    } else switchTab("relations");
  }

  async function fillFormCards(group, cards, label) {
    const entries = await Promise.all(group.members.map(async m => {
      try { return await api().reader_lookup(m.key); }
      catch { return null; }
    }));
    if (!cards[0].isConnected) return;
    const types = (entries[0]?.forms || []).filter(([name, word]) =>
      name !== "原形" && key(word) === group.members[1].key).map(([name]) => name);
    if (types.length) label.textContent = [...new Set(types)].join(" / ");
    cards.forEach((card, i) => {
      const member = group.members[i], entry = entries[i];
      const box = card.querySelector(".link-meaning");
      box.replaceChildren();
      if (entry?.phonetic) box.append(make("div", "form-phone", "/" + entry.phonetic + "/"));
      const senses = glossUI.rows({head_word: member.key});
      if (senses?.length) {
        const gloss = make("div", "form-senses");
        gloss.innerHTML = formatTransHtml(senses);
        box.append(gloss);
      } else {
        const text = entry?.translation || entry?.definition;
        box.append(make("div", "form-definition", text || (i ? "原形为 " + group.row.base : "暂无离线释义")));
      }
    });
  }

  function formDetail(group, pane) {
    currentGroup = group;
    const {row, members} = group;
    displayed = members.map(m => m.key);
    selectedForm = formStars.key(row);
    if (!displayed.includes(focus)) focus = displayed[0];
    const stack = make("div", "form-stack");
    const board = make("div", "link-board");
    const cards = [wordCard(members[0], "原形"), wordCard(members[1], "原文变形")];
    const wire = make("div", "link-wire");
    const label = make("span", "link-label", "词形变化");
    label.title = "根据离线词典显示可能的变形类型";
    wire.append(label);
    board.append(cards[0], wire, cards[1]);

    const sample = make("section", "form-sample");
    const head = make("div", "form-source-head");
    const title = make("div", "form-source-title");
    title.append(make("strong", "", row.title || "阅读原文"),
      make("span", "", row.p < 0 ? "标题" : "第 " + (row.p+1) + " 段"));
    const back = button("form-return", "回到原文 ↗", () => reading.locateForm(row));
    head.append(title, back);
    const foot = make("div", "form-sample-foot");
    const date = new Date(row.time);
    const time = Number.isFinite(date.getTime()) ? date.toLocaleDateString("zh-CN") + " 收藏" : "";
    const remove = button("form-unstar", "★ 已收藏", async () => {
      remove.disabled = true;
      await queueChange("formStar", row);
      if (remove.isConnected) remove.disabled = false;
    });
    remove.title = "取消变形收藏，保留原词和自建关联";
    remove.setAttribute("aria-label", "取消变形收藏 " + row.raw);
    foot.append(make("span", "", time), remove);
    sample.append(head, formStars.makeQuote(row), foot);
    stack.append(board, sample);
    pane.replaceChildren(stack);
    pane.scrollTop = 0;
    selectWord(focus);
    fillFormCards(group, cards, label);
  }

  function renderForms(list, pane, q) {
    matches = formStars.find(q).map(({row}) => ({
      row, members: [row.base, row.raw].map(word => ({word, key:key(word)}))
    }));
    list.replaceChildren();
    if (!matches.length) {
      currentGroup = null;
      const empty = make("div", "empty-state");
      const error = formStars.unavailable();
      empty.append(make("h2", "", error ? "变形收藏读取失败" : q ? "没有匹配的变形" : "还没有收藏变形"),
        make("p", "", error ? "原有记录已保留。" : q ? "可以搜索原形、变形、原句或文章标题。" :
          "在英语阅读中选中变形词，点击「收藏变形」，这里就会显示两张词卡和原句。"));
      pane.replaceChildren(empty);
      return;
    }
    const selected = matches.find(g => formStars.key(g.row) === selectedForm) || matches[0];
    for (const group of matches) {
      const row = group.row;
      const item = button("cluster-item", "", () => {
        const prev = list.querySelector(".active");
        prev?.classList.remove("active");
        prev?.removeAttribute("aria-current");
        item.classList.add("active");
        item.setAttribute("aria-current", "true");
        focus = group.members[0].key;
        formDetail(group, pane);
        item.scrollIntoView({block:"nearest"});
      });
      const top = make("div", "cluster-item-top");
      top.append(make("span", "cluster-item-title", row.base + "  →  " + row.raw));
      item.append(top, make("div", "cluster-item-sub", row.title));
      item.title = row.base + " → " + row.raw + "\n" + row.title;
      if (group === selected) {
        item.classList.add("active");
        item.setAttribute("aria-current", "true");
      }
      list.append(item);
    }
    formDetail(selected, pane);
    list.querySelector(".active").scrollIntoView({block:"nearest"});
  }

  function renderDetail(group) {
    const pane = byId("link-detail");
    currentGroup = group;
    const members = new Map(group.members.map(m => [m.key, m]));
    const hub = group.edges.length === group.members.length - 1 && group.edges.length &&
      group.members.find(m => group.edges.every(edge => connects(edge, m.key)));
    const board = make("div", "link-board");
    function label(edge, showPair = false) {
      const a = members.get(edge.a).word, b = members.get(edge.b).word;
      const pair = a + " — " + b;
      const note = button("link-label", edge.note || "＋ 添加说明", () => open(a,b));
      if (showPair) note.prepend(make("strong", "", pair));
      note.title = "编辑关联 · " + pair + (edge.note ? "\n" + edge.note : "");
      note.setAttribute("aria-label", note.title);
      return note;
    }
    if (hub) {
      const first = wordCard(hub);
      if (group.edges.length > 1) first.classList.add("shared");
      first.style.gridRow = "1 / span " + group.edges.length;
      board.append(first);
      for (const edge of group.edges) {
        const wire = make("div","link-wire");
        wire.append(label(edge));
        board.append(wire, wordCard(members.get(edge.a === hub.key ? edge.b : edge.a)));
      }
    } else if (members.size === 3 && group.edges.length === 3) {
      const [top,left,right] = group.members;
      const between = (a,b) => label(group.edges.find(e => connects(e,a.key) && connects(e,b.key)));
      board.classList.add("triangle");
      const arms = make("div", "triangle-arms");
      arms.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M19.25 100 L40 0 M60 0 L80.75 100" vector-effect="non-scaling-stroke"/></svg>';
      arms.append(between(top,left),between(top,right));
      const base = make("div","link-wire");
      base.append(between(left,right));
      board.append(wordCard(top),arms,wordCard(left),base,wordCard(right));
    } else {
      // Show each card and each edge once in larger cycles and chains.
      board.classList.add("link-network");
      for (const m of group.members) board.append(wordCard(m));
      const pairs = make("div","network-pairs");
      for (const edge of group.edges) pairs.append(label(edge,true));
      board.append(pairs);
    }
    displayed = [...new Set([...board.querySelectorAll(".link-word")].map(el => el.dataset.key))];
    pane.replaceChildren(board);
    pane.scrollTop = 0;
    selectWord(focus, true);
  }

  function handleShortcut(e, id, combo) {
    const search = byId("link-filter");
    if (!formsMode && (id === "undo" || id === "redo")) {
      e.preventDefault();
      if (!e.repeat && state.history[id].at(-1)?.kind === "mastered") queueChange(id);
      return;
    }
    if (id === "lookup") {
      e.preventDefault();
      search.focus();
      search.select();
      return;
    }
    if (formsMode && (id === "undo" || id === "redo")) {
      e.preventDefault();
      if (!e.repeat && state.history[id].at(-1)?.kind === "formStar") queueChange(id);
      return;
    }
    if (!currentGroup) return;
    // A custom binding takes precedence over the four navigation aliases.
    const action = ["speak", "note", "link", "linkEdit", "linkJump"].includes(id);
    const prev = id === "prev" || (!action && id !== "next" && combo === "ArrowUp");
    const next = id === "next" || (!action && id !== "prev" && combo === "ArrowDown");
    if (prev || next) {
      e.preventDefault();
      const i = matches.indexOf(currentGroup) + (prev ? -1 : 1);
      if (matches[i]) byId("link-list").children[i].click();
      return;
    }
    if (!action && (combo === "ArrowLeft" || combo === "ArrowRight")) {
      e.preventDefault();
      const i = displayed.indexOf(focus) + (combo === "ArrowLeft" ? -1 : 1);
      selectWord(displayed[(i + displayed.length) % displayed.length], true);
      return;
    }
    if (!action) return;
    e.preventDefault();
    if (e.repeat) return;
    const word = currentGroup.members.find(m => m.key === focus).word;
    if (id === "speak") return speakWord(word);
    if (id === "note") return wordNotes.open(word);
    if (formsMode) {
      if (id === "linkJump") selectWord(displayed.find(k => k !== focus), true);
      return;
    }
    if (id === "link") return open(word);
    const choices = related(currentGroup, focus);
    if (id === "linkEdit") selectTarget("编辑", other => open(word, other), choices);
    else selectTarget("跳转", other => selectWord(key(other), true), choices);
  }

  function render() {
    const list = byId("link-list"), pane = byId("link-detail");
    const q = key(byId("link-filter").value);
    if (formsMode) return renderForms(list, pane, q);
    matches = groups.filter(g => g.members.some(m => m.key.includes(q) || key(glossUI.meaning(m)).includes(q))
      || g.edges.some(e => key(e.note).includes(q)));
    list.replaceChildren();
    if (!matches.length) {
      currentGroup = null;
      const empty = make("div", "empty-state");
      empty.append(make("h2", "", q ? "没有匹配的关联" : "还没有自建关联"),
        make("p", "", q ? "换个单词、词义或说明试试。" : "在背词卡片按 L，搜索另一个单词，写下你的联想。"));
      pane.replaceChildren(empty);
      return;
    }
    const selected = matches.find(g => g.members.some(m => m.key === focus)) || matches[0];
    if (q) {
      const match = selected.members.find(m => m.key.includes(q));
      if (match) focus = match.key;
    }
    if (!selected.members.some(m => m.key === focus)) focus = selected.members[0].key;
    for (const group of matches) {
      const item = button("cluster-item", "", () => {
        focus = group.members[0].key;
        render();
      });
      const top = make("div", "cluster-item-top");
      top.append(make("span", "cluster-item-title", group.members[0].word),
        make("span", "cluster-item-count", group.members.length + " 词"));
      item.append(top, make("div", "cluster-item-sub", group.members.slice(1).map(m => m.word).join(" · ")));
      item.classList.toggle("active", selected === group);
      list.append(item);
    }
    renderDetail(selected);
    list.querySelector(".active").scrollIntoView({block: "nearest"});
  }

  let source, target, busy = false, confirmRemove = false, timer, generation = 0, highlight;
  function resetSearch() {
    clearTimeout(timer);
    generation++;
    highlight = -1;
    byId("link-results").replaceChildren();
  }
  function choose(word) {
    resetSearch();
    target = word;
    const a = key(source), b = key(word), existing = pairOf(a,b);
    const first = groupOf(a), second = groupOf(b);
    byId("link-to").textContent = word;
    byId("link-search").value = word;
    byId("link-picker").classList.toggle("hidden", !!existing);
    byId("link-title").textContent = existing ? "编辑关联" : "添加关联";
    byId("link-remove").classList.toggle("hidden", !existing);
    const note = byId("link-note");
    note.disabled = false;
    if (existing) note.value = existing.note;
    note.focus();
    byId("link-save").disabled = false;
    byId("link-save-label").textContent = existing ? "保存说明" : "保存关联";
    byId("link-status").textContent = existing ? "这两个词已经关联，可以修改说明。"
      : first && second && first !== second ? "保存后会合并两个已有的关联组，保留原来的说明。"
      : first && first === second ? "为同组的两个词添加一条直接连线。"
      : first || second ? "将加入已有的关联组（当前 " + (first || second).members.length + " 词）。"
      : "保存后可在「关联学习 → 我的关联」中查看。";
  }
  function search(query = byId("link-search").value.trim()) {
    resetSearch();
    target = "";
    const status = byId("link-status");
    byId("link-to").textContent = "待选择";
    byId("link-note").disabled = true;
    byId("link-save").disabled = true;
    status.textContent = query ? "正在查找…" : "选择搜索结果后，可以填写关联说明。";
    if (!query) return;
    const token = generation;
    timer = setTimeout(async () => {
      let result;
      try {
        result = await api().lookup(query);
      } catch {
        if (token === generation) status.textContent = "查词失败，请重试。";
        return;
      }
      if (token !== generation) return;
      const choices = new Map();
      function add(word, gloss) {
        const k = key(word);
        if (k !== key(source) && !choices.get(k)?.gloss) choices.set(k, {word, gloss});
      }
      if (result.entry) add(result.entry.word, result.entry.revised || result.entry.translation || result.entry.definition);
      for (const m of result.matches) add(m.word, m.translation);
      for (const word of result.suggestions) add(word, "");
      for (const {word, gloss} of choices.values()) {
        const item = button("link-result", "", () => choose(word));
        item.append(make("strong", "", word), make("span", "", gloss));
        if (groupOf(key(word))) item.append(make("small", "", "已入组"));
        byId("link-results").append(item);
      }
      status.textContent = choices.size ? "点击选词，或用 ↑ ↓ 选择后按 Enter。"
        : "未找到其他单词，请换个关键词。";
    }, 160);
  }
  function open(word, other = "") {
    if (busy || byId("link-dialog").open) return;
    source = word;
    confirmRemove = false;
    byId("link-title").textContent = "添加关联";
    byId("link-from").textContent = word;
    byId("link-search").value = byId("link-note").value = "";
    byId("link-picker").classList.remove("hidden");
    byId("link-remove").classList.add("hidden");
    byId("link-remove-label").textContent = "解除关联";
    byId("link-save-label").textContent = "保存关联";
    search();
    byId("link-dialog").showModal();
    if (other) choose(other);
    else byId("link-search").focus();
  }
  async function save(remove) {
    if (busy || !target) return;
    if (remove && !confirmRemove) {
      confirmRemove = true;
      byId("link-remove-label").textContent = "确认解除";
      byId("link-status").textContent = "再按 Ctrl+D 确认删除连线和说明，学习记录会保留。";
      return;
    }
    busy = true;
    const dialog = byId("link-dialog");
    dialog.inert = true;
    try {
      await refresh(remove ? await api().remove_link(source, target)
        : await api().save_link(source, target, byId("link-note").value));
    } catch {
      byId("link-status").textContent = "保存失败，请检查词条和 data 目录的写入权限后重试。";
      return;
    } finally {
      busy = false;
      dialog.inert = false;
    }
    dialog.close();
    if (state.activeTab === "study") {
      const current = currentCard();
      if (current) card(current.head_word);
    } else if (state.activeTab === "reader") {
      reading.syncLinks();
    } else {
      focus = groupOf(key(source)) ? key(source) : key(target);
      byId("link-filter").value = "";
      render();
    }
    showToast(remove ? "已解除这条关联" : "已保存到「我的关联」");
  }
  function selectTarget(action, apply, choices) {
    const dialog = byId("link-jump-dialog");
    const list = byId("link-jump-list");
    if (!choices && byId("meaning-body").inert) return showToast("请先显示中文，再" + action + "关联词");
    choices ??= targets;
    if (!choices.length) return showToast("当前单词没有自建关联");
    if (choices.length === 1) return apply(choices[0].word);
    byId("link-jump-title").textContent = "选择要" + action + "的关联词";
    byId("link-jump-help").textContent = "↑ ↓ 选择，Enter " + action + "，数字 1–9 直接选择";
    list.replaceChildren();
    choices.forEach(({word, note}, i) => {
      const row = button("link-choice", "", () => {
        dialog.close();
        apply(word);
      });
      if (i < 9) row.append(make("kbd", "", String(i + 1)));
      row.append(make("strong", "", word));
      if (note) row.append(make("span", "card-pair-note", note));
      list.append(row);
    });
    dialog.showModal();
    list.firstElementChild.focus();
  }

  function bindCardActions(jump) {
    const dialog = byId("link-jump-dialog");
    const list = byId("link-jump-list");
    byId("link-jump").onclick = () => selectTarget("跳转", jump);
    byId("link-edit").onclick = () => {
      const word = currentCard().head_word;
      selectTarget("编辑", other => open(word, other));
    };
    byId("link-jump-cancel").onclick = () => dialog.close();
    dialog.onkeydown = e => {
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const rows = [...list.children];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const i = rows.indexOf(document.activeElement);
        const next = e.key === "ArrowDown" ? i + 1 : (i <= 0 ? rows.length - 1 : i - 1);
        rows[next % rows.length].focus();
      } else if (/^[1-9]$/.test(e.key)) {
        e.preventDefault();
        if (!e.repeat) rows[Number(e.key) - 1]?.click();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) document.activeElement.closest("button")?.click();
      } else if (e.key === " ") {
        e.preventDefault();
      }
    };
  }
  async function init(jump) {
    bindCardActions(jump);
    byId("link-auto").onclick = () => {
      if (!mine) return;
      setMode(false);
      updateControls();
      loadClusters();
    };
    byId("link-mine").onclick = () => {
      setMode(true);
      updateControls();
      render();
    };
    byId("link-forms").onclick = () => {
      setMode("forms");
      updateControls();
      render();
    };
    byId("link-filter").oninput = () => {
      if (formsMode) selectedForm = "";
      render();
    };
    const filter = byId("link-filter");
    filter.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        if (e.key === "Escape") {
          filter.value = "";
          render();
        }
        filter.blur();
      }
    };
    const dialog = byId("link-dialog");
    let composing = false;
    dialog.onclose = () => {
      if (!dialog.open) {
        composing = false;
        resetSearch();
      }
    };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onkeydown = e => {
      e.stopPropagation();
      if (composing || e.isComposing || e.keyCode === 229 || e.altKey || e.metaKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey && key === "f") e.preventDefault();
      let action;
      if (!e.ctrlKey && key === "escape") action = "link-cancel";
      if (e.ctrlKey && key === "enter") action = "link-save";
      if (e.ctrlKey && key === "d" && !byId("link-remove").classList.contains("hidden")) action = "link-remove";
      if (!action) return;
      e.preventDefault();
      if (!busy && !e.repeat) byId(action).click();
    };
    byId("link-note").oninput = () => {
      if (!confirmRemove) return;
      confirmRemove = false;
      byId("link-remove-label").textContent = "解除关联";
      byId("link-status").textContent = "已取消解除，按 Ctrl+Enter 保存说明。";
    };
    byId("link-cancel").onclick = () => dialog.close();
    byId("link-save").title = "Ctrl + Enter 保存";
    byId("link-save").onclick = () => save(false);
    byId("link-remove").onclick = () => save(true);
    const input = byId("link-search");
    // WebView2 may send the last input while the IME is still composing.
    // Invalidate the previous selection and pending lookup before the new commit.
    input.addEventListener("compositionstart", () => {
      composing = true;
      search("");
    });
    input.addEventListener("compositionend", () => {
      composing = false;
      if (dialog.open) search();
    });
    input.addEventListener("input", e => {
      if (!composing && !e.isComposing) search();
    });
    input.onkeydown = e => {
      if (composing || e.isComposing || e.keyCode === 229 || e.ctrlKey) return;
      const rows = [...byId("link-results").children];
      if (!rows.length) return;
      if (e.key === "Enter") {
        e.preventDefault();
        rows[Math.max(highlight, 0)].click();
      } else if (["ArrowDown","ArrowUp"].includes(e.key)) {
        e.preventDefault();
        highlight = (Math.max(highlight, e.key === "ArrowDown" ? -1 : 0) +
          (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
        rows.forEach((row,i) => row.classList.toggle("active", i === highlight));
        rows[highlight].scrollIntoView({block: "nearest"});
      }
    };
    try {
      await refresh(await api().get_personal_groups());
    } catch {
      showToast("读取自建关联失败，请检查 data/associations.db。");
    }
  }
  function position() {
    if (!mine) return {mode:"auto"};
    return {mode:formsMode?"forms":"mine", focus, pair:formsMode?selectedForm:""};
  }
  function restore(view) {
    if (view.mode !== "mine" && view.mode !== "forms") return;
    setMode(view.mode === "forms" ? "forms" : true);
    if (typeof view.focus === "string") focus = view.focus;
    if (formsMode && typeof view.pair === "string") selectedForm = view.pair;
  }
  return {init, card, setMode, controls, render, position, restore, handleShortcut, showForm, syncForm, active: () => mine};
})();
