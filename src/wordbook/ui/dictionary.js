// Looking up a word is read-only. Only an explicit jump moves the study position.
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
  let resultCard = null;
  let jumpRequested = false;
  let jumpKey, jumpLabel;

  function setShortcut(combo, label) {
    jumpKey = combo.replace("Ctrl", "Control");
    jumpLabel = label;
    const button = body.querySelector(".lookup-jump");
    if (button) {
      button.querySelector("kbd").textContent = label;
      button.setAttribute("aria-keyshortcuts", jumpKey);
    }
  }

  function close() {
    ++revision;
    resultCard = null;
    jumpRequested = false;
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

  function select(term, jump = false) {
    if (!returnQuery) returnQuery = input.value;
    input.value = term;
    input.focus();
    input.select();
    search(0, jump);
  }

  back.onclick = () => {
    input.value = returnQuery;
    returnQuery = "";
    input.focus();
    input.select();
    search(0);
  };

  function jumpToCard() {
    if (!resultCard || composing) return;
    if (state.activeTab === "reader") {
      const target = resultCard;
      close();
      return reading.openCard(target);
    }
    if (!studyReady || state.activeTab !== "study") return;
    const word = resultCard;
    close();
    queueChange("jump", word);
  }

  function preview(word) {
    const box = add(body, "div", "", "lookup-card");
    const header = add(box, "div", "", "lookup-card-head");
    const tags = add(header, "div", "", "book-tags");
    tags.innerHTML = bookTags(word);
    const index = state.studyWords.findIndex(w => w.id === word.id);
    const here = state.activeTab === "study" && state.studyMode === "card" && currentCard()?.id === word.id;
    const status = state.activeTab === "reader" ? (word.is_deferred || word.is_mastered ? cardStatus(word) : "待背") : index < 0 ? cardStatus(word) + " · 临时查看" : "待背 · 第 " + (index + 1) + " 词";
    add(header, "span", (word.is_favorite ? "★ " : "") + (here ? "当前卡片" : status));
    box.insertAdjacentHTML("beforeend", formatTransHtml(glossUI.rows(word)));
    const example = word.sentences?.[0];
    const phrase = word.phrases?.[0];
    if (example || phrase) {
      const detail = add(box, "div", "", "lookup-example");
      add(detail, "div", example ? example.sContent : phrase.pContent);
      if (!example || state.activeTab !== "reader") add(detail, "div", example ? example.sCn : phrase.pCn);
    }
    const jump = add(box, "button", state.activeTab === "reader" ? "在阅读侧栏查看" : here ? "返回当前卡片" : "跳转到背词卡片", "lookup-jump");
    add(jump, "kbd", jumpLabel);
    jump.setAttribute("aria-keyshortcuts", jumpKey);
    jump.onclick = jumpToCard;
  }

  function showResult(data) {
    body.replaceChildren();
    body.scrollTop = 0;
    const {entry, matches, reverse} = data;
    resultCard = data.card;
    const shown = new Set(matches.map(match => match.word));
    const related = data.suggestions.filter(word => !shown.has(word));
    source.textContent = data.source === "WordBook" ? "WordBook · 本地词库"
      : data.available ? "ECDICT · 离线英汉词典" : "查词典";
    if (reverse) source.textContent = "中文反查";
    if (data.indexing) {
      add(body, "p", "正在准备离线索引，请稍后再试。", "lookup-note");
    }
    if (resultCard) {
      const heading = add(body, "div", "", "lookup-term");
      add(heading, "strong", resultCard.head_word);
      add(heading, "button", "🔊 发音", "mini-btn").onclick = () => speakWord(resultCard.head_word);
      const phone = formatPhone(resultCard);
      if (phone) add(body, "p", phone, "lookup-phone");
      preview(resultCard);
      body.append(wordNotes.control(resultCard.head_word));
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
      if (!resultCard) {
        if (matches.length) add(body, "p", "原拼写的词条", "lookup-label");
        const heading = add(body, "div", "", "lookup-term");
        add(heading, "strong", entry.word);
        add(heading, "button", "🔊 发音", "mini-btn").onclick = () => speakWord(entry.word);
        if (entry.phonetic) add(body, "p", "/" + entry.phonetic + "/", "lookup-phone");
        body.append(wordNotes.control(entry.word));
      }
      if (data.source === "WordBook" && (resultCard || entry.revised)) {
        if (!resultCard) add(body, "p", entry.revised, "lookup-gloss");
      } else {
        if (entry.revised && !resultCard) {
          add(body, "p", "背词释义", "lookup-label");
          add(body, "p", entry.revised, "lookup-gloss");
          add(body, "p", "离线词典", "lookup-label");
        } else if (resultCard) add(body, "p", "离线词典", "lookup-label");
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
      }
    } else if (!resultCard && !matches.length && !related.length && !data.indexing) {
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

  function search(delay, jump = false) {
    clearTimeout(timer);
    const current = ++revision;
    resultCard = null;
    jumpRequested = jump;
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
        if (current !== revision) return;
        showResult(data);
        if (jumpRequested && resultCard) jumpToCard();
        else if (jumpRequested) showToast("六本词书中没有这个词，请先选择收录的词条");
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
    resultCard = null;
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
  function handleKey(e, jump) {
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (e.target !== input) {
      if (jump && resultCard) {
        e.preventDefault();
        if (!e.repeat) jumpToCard();
      }
      return;
    }
    const choices = body.querySelectorAll(".lookup-suggestion");
    if (jump) {
      e.preventDefault();
      if (e.repeat) return;
      const choice = choices[highlighted];
      if (choice) select(choice.querySelector("strong")?.textContent || choice.textContent, true);
      else if (resultCard) jumpToCard();
      else if (input.value.trim()) search(0, true);
      return;
    }
    if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.repeat) return;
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
  }
  document.addEventListener("keydown", e => {
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape" && !panel.classList.contains("hidden")) {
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
  function jumpLinked(term) {
    const target = term.toLowerCase();
    const word = state.studyWords.find(w => w.head_word.toLowerCase() === target);
    if (word) queueChange("jump", word);
    else select(term, true); // Outside the deck, use the lookup preview or dictionary entry.
  }
  return {setShortcut, handleKey, jumpLinked};
}
