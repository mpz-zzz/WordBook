// The table is local, including when the interface is opened via file://.
(() => {
  const dialog = byId("affix-dialog");
  const query = byId("affix-query");
  const scroll = byId("affix-scroll");
  const tabs = byId("affix-tabs");
  const normalize = text => text.normalize("NFKC").toLowerCase().replace(/[‐‑‒–—−]/g, "-").trim();
  const bare = text => text.replace(/-/g, "");
  const entries = affixEntries.map(([spellings, meaning, examples, note = ""]) => {
    const forms = spellings.split(" ");
    const suffix = spellings.startsWith("-");
    return {
      forms, meaning, examples, note, kind: suffix ? "suffix" : "prefix",
      keys: forms.map(bare), words: examples.map(ex => bare(ex.split(" ")[0])),
      description: normalize([meaning, note, ...examples].join(" ")),
    };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || a.keys[0].localeCompare(b.keys[0]));

  // Allow one typo, including adjacent keys entered in reverse order.
  function near(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (a.length !== b.length) return a.length > b.length
      ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
    return a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }

  function find(text, kind) {
    const raw = normalize(text);
    const term = bare(raw).replace(/\s+/g, "");
    const direction = raw.startsWith("-") ? "suffix" : raw.endsWith("-") ? "prefix" : "";
    const scope = entries.filter(e => (kind === "all" || kind === e.kind) && (!direction || direction === e.kind));
    if (!term) return {items: scope};
    const direct = [], fragments = [], close = [];
    const latin = /^[a-z]+$/.test(term);
    for (const entry of scope) {
      const {keys, words, description} = entry;
      let rank;
      if (keys.includes(term)) rank = 0;
      else if (words.includes(term)) rank = 1;
      else if (keys.some(key => key.startsWith(term)) || entry.meaning.includes(term)) rank = 2;
      else if (keys.some(key => key.includes(term))) rank = 3;
      else if (!latin && raw.split(/\s+/).every(part => description.includes(part))) rank = 4;
      else if (latin && term.length >= 3 && words.some(word => word.includes(term))) fragments.push(entry);
      else if (latin && term.length >= 3) {
        const similar = keys.filter(k => near(term, k));
        if (similar.length) close.push({entry, rank: similar.some(k => k.length === term.length) ? 0 : 1});
        else if (term.length >= 5 && words.some(word => near(term, word))) close.push({entry, rank: 2});
      }
      if (rank !== undefined) direct.push({entry, rank});
    }
    if (!direct.length && fragments.length) return {items: fragments};
    const results = direct.length ? direct : close;
    return {items: results.sort((a, b) => a.rank - b.rank).map(r => r.entry), fuzzy: results === close && close.length > 0};
  }

  function add(parent, tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }

  function makeRow(entry) {
    const tr = document.createElement("tr");
    const heading = add(tr, "th", "");
    heading.scope = "row";
    add(heading, "strong", entry.forms[0]);
    add(heading, "small", entry.kind === "prefix" ? "前缀" : "后缀");
    if (entry.forms.length > 1) add(heading, "div", entry.forms.slice(1).join("  "));
    const meaning = add(tr, "td", entry.meaning);
    if (entry.note) add(meaning, "p", entry.note);
    const examples = add(tr, "td", "");
    for (const sample of entry.examples) {
      const split = sample.indexOf(" ");
      const line = add(examples, "div", "");
      const word = sample.slice(0, split);
      const suffix = entry.kind === "suffix";
      const key = entry.keys.filter(k => suffix ? word.endsWith(k) : word.startsWith(k))
        .sort((a, b) => b.length - a.length)[0];
      const label = add(line, "b", "");
      if (key) {
        if (suffix) label.append(word.slice(0, -key.length));
        add(label, "em", key);
        if (!suffix) label.append(word.slice(key.length));
      } else label.textContent = word;
      line.append(sample.slice(split));
    }
    return tr;
  }

  const rows = new Map();
  function render(kind = tabs.querySelector(".active").dataset.kind) {
    for (const button of tabs.children) {
      const selected = button.dataset.kind === kind;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    const {items, fuzzy} = find(query.value, kind);
    byId("affix-count").textContent = (fuzzy ? "相近拼写 · " : "") + items.length + " 条";
    byId("affix-rows").replaceChildren(...items.map(entry => {
      if (!rows.has(entry)) rows.set(entry, makeRow(entry));
      return rows.get(entry);
    }));
    byId("affix-empty").hidden = items.length > 0;
    scroll.scrollTop = 0;
  }

  function search(value) {
    query.value = value;
    render("all");
    query.focus();
    query.select();
  }
  const isToggle = event => event.ctrlKey && !event.shiftKey && !event.altKey &&
    !event.metaKey && event.key.toLowerCase() === "k";
  let restoreEditor;
  function closeTable() {
    dialog.close();
    restoreEditor?.();
    restoreEditor = null;
  }
  function openTable(value = "") {
    dialog.showModal();
    search(value);
  }
  byId("affix-open").onclick = () => openTable();

  for (const button of document.querySelectorAll(".editor-affix")) {
    const editor = button.closest("dialog");
    // Clicking the button moves focus before the click event reaches it.
    let field;
    editor.addEventListener("focusin", event => {
      if (event.target.matches("input, textarea")) field = event.target;
    });
    button.onclick = () => {
      if (!field || field.disabled) return openTable();
      const input = field;
      const {selectionStart, selectionEnd, selectionDirection, scrollTop} = input;
      const selected = input.value.slice(selectionStart, selectionEnd).trim();
      restoreEditor = () => {
        if (!editor.open || input.disabled) return;
        input.focus({preventScroll: true});
        input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
        input.scrollTop = scrollTop;
      };
      openTable(selected.slice(0, query.maxLength));
    };
    editor.addEventListener("keydown", event => {
      if (event.isComposing || event.keyCode === 229 || !isToggle(event)) return;
      event.preventDefault();
      if (!event.repeat) button.click();
    });
  }
  byId("affix-close").onclick = closeTable;
  dialog.oncancel = event => {
    event.preventDefault();
    closeTable();
  };
  byId("affix-empty").querySelector("button").onclick = () => search("");
  for (const button of dialog.querySelectorAll(".affix-examples button")) {
    button.onclick = () => search(button.textContent);
  }
  for (const button of tabs.children) {
    button.onclick = () => {
      render(button.dataset.kind);
      query.focus();
    };
  }
  // Filter the visible text even while an IME is composing. Only key actions
  // need to wait for composition to finish.
  query.addEventListener("input", () => render());
  query.addEventListener("compositionend", () => render());
  dialog.onkeydown = event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      query.focus();
      query.select();
    } else if (event.key === "Escape" || isToggle(event)) {
      event.preventDefault();
      if (!event.repeat) closeTable();
    } else if (event.target === query && !event.shiftKey && !event.ctrlKey && !event.altKey) {
      const page = scroll.clientHeight - 44;
      const distance = {ArrowUp: -64, ArrowDown: 64, PageUp: -page, PageDown: page}[event.key];
      if (distance) {
        event.preventDefault();
        scroll.scrollTop += distance;
      }
    }
  };
})();
