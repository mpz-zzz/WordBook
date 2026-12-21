// This panel has its own keyboard handling and never changes the study queue.
function bindDictionary() {
  const host = byId("lookup");
  const input = byId("lookup-input");
  const panel = byId("lookup-panel");
  const body = byId("lookup-body");
  const source = byId("lookup-source");
  const oxford = byId("lookup-oxford");
  const back = byId("lookup-back");
  let returnQuery = "";
  let composing = false;
  let timer;
  let revision = 0;
  let highlighted = -1;

  function close() {
    ++revision;
    clearTimeout(timer);
    panel.classList.add("hidden");
    returnQuery = input.value = "";
    composing = false;
    if (host.contains(document.activeElement)) document.activeElement.blur();
  }

  function add(parent, tag, text, style = "") {
    const element = document.createElement(tag);
    element.className = style;
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }

  function select(term) {
    if (!returnQuery) returnQuery = input.value;
    input.value = term;
    input.focus();
    input.select();
    search(0);
  }

  back.onclick = () => {
    input.value = returnQuery;
    returnQuery = "";
    input.focus();
    input.select();
    search(0);
  };

  function showResult(data) {
    body.replaceChildren();
    body.scrollTop = 0;
    const {entry, matches, reverse} = data;
    const shown = new Set(matches.map(match => match.word));
    const related = data.suggestions.filter(word => !shown.has(word));
    source.textContent = data.source === "WordBook" ? "WordBook · 本地词库"
      : data.available ? "ECDICT · 离线英汉词典" : "查词典";
    if (reverse) source.textContent = "中文反查";
    if (data.indexing) {
      add(body, "p", "正在准备离线索引，请稍后再试。", "lookup-note");
    }
    if (matches.length) {
      add(body, "p", reverse ? "匹配的英文词条" : "你是不是想查", "lookup-label");
      const list = add(body, "div", "", "lookup-matches");
      for (const {word, translation} of matches) {
        const choice = add(list, "button", "", "lookup-suggestion");
        add(choice, "strong", word);
        add(choice, "span", translation);
        choice.onclick = () => select(word);
      }
    }
    if (entry) {
      if (matches.length) add(body, "p", "原拼写的词条", "lookup-label");
      const heading = add(body, "div", "", "lookup-term");
      add(heading, "strong", entry.word);
      const play = add(heading, "button", "🔊 发音", "mini-btn");
      play.onclick = () => speakWord(entry.word);
      if (entry.phonetic) add(body, "p", "/" + entry.phonetic + "/", "lookup-phone");
      body.append(wordNotes.control(entry.word));
      if (entry.translation) add(body, "p", entry.translation, "lookup-gloss");
      if (entry.definition && entry.translation) {
        const details = add(body, "details", "");
        add(details, "summary", "英文释义");
        add(details, "p", entry.definition, "lookup-gloss");
      } else if (!entry.translation) {
        add(body, "p", entry.definition || "未收录释义，可在牛津词典中查询。", "lookup-gloss");
      }
      if (entry.forms.length) {
        const forms = add(body, "div", "", "lookup-links");
        for (const [label, term] of entry.forms) {
          add(forms, "button", label + " " + term).onclick = () => select(term);
        }
      }
    } else if (!matches.length && !related.length && !data.indexing) {
      add(body, "p", reverse ? "没找到相关释义，试试更短的中文关键词。"
        : "未找到这个词。请检查拼写，或点击下方的牛津词典在线查询。");
    }
    if (!data.available) add(body, "p", "离线词典未安装或无法读取，目前只搜索本地学习词库。", "lookup-note");
    if (related.length) {
      add(body, "p", "相关词条", "lookup-label");
      const list = add(body, "div", "", "lookup-links");
      for (const term of related) {
        add(list, "button", term, "lookup-suggestion").onclick = () => select(term);
      }
    }
  }

  function search(delay) {
    clearTimeout(timer);
    const current = ++revision;
    const query = input.value.trim();
    highlighted = -1;
    panel.classList.remove("hidden");
    source.textContent = "查词典";
    back.classList.toggle("hidden", !returnQuery);
    oxford.disabled = !query || /[\u3400-\u9fff]/u.test(query);
    oxford.title = query && oxford.disabled ? "请先选择一个英文词条" : "在牛津学习词典官网查询此词";
    body.textContent = query ? "正在查词…" : "输入中文释义或英文单词。拼写不确定时，可以试着输入大概的拼法。";
    if (!query) return;
    timer = setTimeout(async () => {
      try {
        const data = await api().lookup(query);
        if (current === revision) showResult(data);
      } catch {
        if (current === revision) body.textContent = "查词失败，请重试或使用牛津词典。";
      }
    }, delay);
  }

  oxford.onclick = async () => {
    try {
      if (await api().open_oxford(input.value)) return;
    } catch {}
    showToast("无法打开牛津词典，请检查默认浏览器设置");
  };
  byId("lookup-close").onclick = close;
  input.onfocus = () => {
    closeMenus();
    if (panel.classList.contains("hidden")) search(0);
  };
  function edited() {
    returnQuery = "";
    search(175);
  }
  input.addEventListener("compositionstart", () => {
    composing = true;
    clearTimeout(timer);
    ++revision;
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    edited();
  });
  input.oninput = e => {
    if (!composing && !e.isComposing) edited();
  };
  input.onkeydown = e => {
    if (composing || e.isComposing || e.keyCode === 229) return;
    const choices = body.querySelectorAll(".lookup-suggestion");
    if (e.key === "Enter") {
      e.preventDefault();
      if (choices[highlighted]) choices[highlighted].click();
      else if (choices.length && !body.querySelector(".lookup-term")) choices[0].click();
      else search(0);
    } else if (choices.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      if (highlighted < 0 && delta < 0) highlighted = 0;
      highlighted = (highlighted + delta + choices.length) % choices.length;
      choices.forEach((el, i) => el.classList.toggle("selected", i === highlighted));
      choices[highlighted].scrollIntoView({ block: "nearest" });
    }
  };
  document.addEventListener("keydown", e => {
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (state.activeTab === "study" && e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      input.focus();
      input.select();
    } else if (e.key === "Escape" && !panel.classList.contains("hidden")) {
      e.preventDefault();
      close();
    }
  });
  function closeOutside(e) {
    if (e.target.closest?.("#note-dialog")) return;
    if (!panel.classList.contains("hidden") && !host.contains(e.target)) close();
  }
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
}
