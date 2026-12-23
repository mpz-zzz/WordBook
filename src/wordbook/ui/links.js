// Personal groups deliberately have their own search and selection. A group may
// span several books and even include entries found only in the offline dictionary.
const personalLinks = (() => {
  let groups = [], mine = false, focus = "";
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
  function refresh(data) {
    groups = data;
    byId("link-mine").textContent = "我的关联 (" + groups.length + ")";
  }
  let targets = [];
  function card(word) {
    targets = [];
    const k = key(word), group = groupOf(k);
    byId("link-new").onclick = () => open(word);
    const pairs = byId("card-pairs");
    pairs.replaceChildren();
    byId("card-links").classList.toggle("hidden", !group);
    if (!group) return;
    // Notes describe individual edges, not every member of the connected group.
    const names = new Map(group.members.map(m => [m.key, m.word]));
    for (const edge of group.edges) {
      if (!connects(edge, k)) continue;
      const other = names.get(edge.a === k ? edge.b : edge.a);
      targets.push({word: other, note: edge.note});
      const row = button("card-pair", "", () => open(word, other));
      row.append(make("strong", "", other));
      if (edge.note) row.append(make("span", "card-pair-note", edge.note));
      row.title = edge.note ? "编辑关联说明：" + edge.note : "添加关联说明";
      pairs.append(row);
    }
    const graphButton = byId("link-current");
    graphButton.title = "查看 " + group.members.length + " 个单词的关联图和说明";
    graphButton.onclick = () => {
      focus = k;
      byId("link-filter").value = "";
      setMode(true);
      switchTab("relations");
    };
  }
  function controls() {
    const visible = mine && state.activeTab === "relations";
    byId("link-controls").classList.toggle("hidden", !visible);
    byId("relation-controls").classList.toggle("hidden", visible || state.activeTab !== "relations");
    for (const id of ["book-button", "filter-button"]) {
      byId(id).parentElement.classList.toggle("hidden", visible);
    }
    if (visible) byId("filter-chips").classList.add("hidden");
  }
  function setMode(value) {
    mine = value;
    byId("view-relations").classList.toggle("personal", mine);
    for (const id of ["link-auto", "link-mine"]) {
      const active = (id === "link-mine") === mine;
      byId(id).classList.toggle("active", active);
      byId(id).setAttribute("aria-pressed", String(active));
    }
  }

  // Place words one column per hop. An edge within a column curves around
  // the nodes. Only explicitly saved pairs are drawn, including cycles.
  function graph(group) {
    const neighbors = new Map(group.members.map(m => [m.key, []]));
    for (const {a, b} of group.edges) {
      neighbors.get(a).push(b);
      neighbors.get(b).push(a);
    }
    const root = group.members.reduce((best, m) =>
      neighbors.get(m.key).length > neighbors.get(best.key).length ? m : best);
    const levels = [[root.key]], seen = new Set([root.key]);
    for (const level of levels) {
      const next = [];
      for (const k of level) {
        for (const other of neighbors.get(k)) {
          if (!seen.has(other)) next.push(other);
          seen.add(other);
        }
      }
      if (next.length) levels.push(next);
    }
    // Each gap gets space for its own notes. Curves that return to the same
    // column have a separate lane so they cannot label a different connection.
    const halfNode = 68;
    const pos = new Map();
    const gaps = levels.map((level, col) => {
      level.forEach((k, row) => pos.set(k, {col, row, count: level.length}));
      return {loops: [], across: []};
    });
    for (const edge of group.edges) {
      let a = pos.get(edge.a), b = pos.get(edge.b);
      if (a.col > b.col || (a.col === b.col && a.row > b.row)) [a, b] = [b, a];
      const gap = gaps[a.col];
      (a.col === b.col ? gap.loops : gap.across).push({a, b, edge});
    }
    function laneWidth(lane, loop, labelSize) {
      if (!lane.length) return 0;
      if (!lane.some(line => line.edge.note)) return loop ? 40 : 72;
      return labelSize + (loop ? 40 : 48);
    }
    const height = Math.max(118, ...levels.map(l => l.length * 66 + 20),
      ...gaps.map(g => 38 * Math.max(g.loops.length, g.across.length) + 12));
    // Share the space left after the word boxes and the visible ends of
    // each connector. Allow scrolling only once previews would be too short.
    const available = byId("link-detail").clientWidth - 48;
    let fixed = 32 + levels.length * 2 * halfNode, annotated = 0;
    for (const {loops, across} of gaps) {
      fixed += laneWidth(loops, true, 0) + laneWidth(across, false, 0);
      if (loops.some(line => line.edge.note)) annotated++;
      if (across.some(line => line.edge.note)) annotated++;
    }
    const noteWidth = Math.max(72, Math.min(160, Math.floor((available - fixed) / (annotated || 1))));
    let width = 16;
    gaps.forEach(({loops, across}, col) => {
      for (const k of levels[col]) {
        const p = pos.get(k);
        p.x = width + halfNode;
        p.y = height * (p.row + 0.5) / p.count;
      }
      width += 2 * halfNode;
      width += laneWidth(loops, true, noteWidth) + laneWidth(across, false, noteWidth);
    });
    width += 16;
    const scroll = make("div", "link-map");
    const canvas = make("div", "link-canvas");
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    canvas.style.setProperty("--note-width", noteWidth + "px");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("aria-hidden", "true");
    canvas.append(svg);

    function drawLane(lane, loop) {
      // Separate labels even when two lines would cross at the same midpoint.
      lane.sort((p, q) => (p.a.y + p.b.y) - (q.a.y + q.b.y));
      let top = 20;
      const inset = laneWidth(lane, loop, noteWidth) / 2 + (loop ? 12 : 0);
      lane.forEach(({a, b, edge}, index) => {
        const start = a.x + halfNode, end = loop ? start : b.x - halfNode;
        const x = loop ? start + inset : end - inset;
        const bottom = height - 20 - 38 * (lane.length - index - 1);
        const y = Math.min(bottom, Math.max(top, (a.y + b.y) / 2));
        top = y + 38;
        const path = document.createElementNS(svg.namespaceURI, "path");
        const pad = edge.note ? noteWidth * 0.4 : 0;
        const left = (start + x - pad) / 2, right = (end + x + pad) / 2;
        const dy = (b.y - a.y) / 4;
        const curve = loop
          ? ["C", x, a.y, x, y - dy, x, y, "S", x, b.y, end, b.y]
          : ["C", left, a.y, left, y, x - pad, y, "H", x + pad, "C", right, y, right, b.y, end, b.y];
        path.setAttribute("d", ["M", start, a.y, ...curve].join(" "));
        const lit = connects(edge, focus);
        path.classList.toggle("lit", lit);
        svg.append(path);
        if (!edge.note) return;
        const preview = edge.note.trim().replace(/\s*\n\s*/g, " · ");
        const label = make("span", "link-edge-note", preview);
        label.classList.toggle("lit", lit);
        label.title = edge.note;
        label.style.left = x + "px";
        label.style.top = y + "px";
        label.onmouseenter = () => path.classList.add("highlight");
        label.onmouseleave = () => path.classList.remove("highlight");
        canvas.append(label);
      });
    }
    for (const {loops, across} of gaps) {
      drawLane(loops, true);
      drawLane(across, false);
    }
    for (const m of group.members) {
      const node = button("link-node", m.word, () => {
        focus = m.key;
        renderDetail(group);
      });
      node.classList.toggle("active", focus === m.key);
      node.title = m.word + "\n" + glossUI.meaning(m);
      node.style.left = pos.get(m.key).x + "px";
      node.style.top = pos.get(m.key).y + "px";
      canvas.append(node);
    }
    scroll.append(canvas);
    return scroll;
  }

  function renderDetail(group) {
    const pane = byId("link-detail");
    const selected = group.members.find(m => m.key === focus);
    const header = make("div", "link-overview");
    const row = make("div", "link-row");
    row.append(make("strong", "", selected.word),
      button("rel-chip", "发音", () => speakWord(selected.word)),
      button("btn btn-primary btn-sm", "＋ 继续关联", () => open(selected.word)));
    header.append(row, wordNotes.control(selected.word), make("p", "link-meaning", glossUI.meaning(selected)),
      graph(group), make("p", "link-caption", "点击单词查看释义或继续关联 · " +
        group.members.length + " 个单词，" + group.edges.length + " 条关联"));
    pane.replaceChildren(header);
    const names = new Map(group.members.map(m => [m.key, m.word]));
    const edges = [...group.edges].sort((x,y) => Number(connects(y, focus)) - Number(connects(x, focus)));
    for (const edge of edges) {
      const a = names.get(edge.a), b = names.get(edge.b);
      const item = make("div", "link-record");
      const row = make("div", "link-row");
      row.append(make("strong", "", a + "  —  " + b),
        button("text-btn", "编辑关联", () => open(a, b)));
      item.classList.toggle("lit", connects(edge, focus));
      item.append(row, make("p", "", edge.note || "还没有说明"));
      pane.append(item);
    }
    pane.scrollTop = 0;
    const node = pane.querySelector(".link-node.active");
    node.scrollIntoView({block: "nearest", inline: "nearest"});
  }

  function render() {
    const list = byId("link-list"), pane = byId("link-detail");
    const q = key(byId("link-filter").value);
    const matches = groups.filter(g => g.members.some(m => m.key.includes(q) || key(m.meaning).includes(q) || key(glossUI.meaning(m)).includes(q))
      || g.edges.some(e => key(e.note).includes(q)));
    list.replaceChildren();
    if (!matches.length) {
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
      refresh(remove ? await api().remove_link(source, target)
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
    } else {
      focus = groupOf(key(source)) ? key(source) : key(target);
      byId("link-filter").value = "";
      render();
    }
    showToast(remove ? "已解除这条关联" : "已保存到「我的关联」");
  }
  function bindCardActions(jump) {
    const dialog = byId("link-jump-dialog");
    const list = byId("link-jump-list");
    function selectTarget(action, apply) {
      if (byId("meaning-body").inert) return showToast("请先显示中文，再" + action + "关联词");
      if (!targets.length) return showToast("当前单词没有自建关联");
      if (targets.length === 1) return apply(targets[0].word);
      byId("link-jump-title").textContent = "选择要" + action + "的关联词";
      byId("link-jump-help").textContent = "↑ ↓ 选择，Enter " + action + "，数字 1–9 直接选择";
      list.replaceChildren();
      targets.forEach(({word, note}, i) => {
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
    byId("link-filter").oninput = render;
    window.addEventListener("resize", () => {
      const map = byId("link-detail").querySelector(".link-map");
      if (!mine || state.activeTab !== "relations" || !map) return;
      const next = graph(groupOf(focus));
      const {scrollLeft, scrollTop} = map;
      map.replaceWith(next);
      next.scrollTo(scrollLeft, scrollTop);
    });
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
      refresh(await api().get_personal_groups());
    } catch {
      showToast("读取自建关联失败，请检查 data/associations.db。");
    }
  }
  return {init, card, setMode, controls, render, active: () => mine};
})();
