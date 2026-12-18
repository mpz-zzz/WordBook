const BOOK_LABELS = {
  CET4: "四级",
  CET6: "六级",
  KaoYan: "考研",
};

const state = {
  activeTab: "study", // study | relations | favorite | mastered | all
  activeBook: "ALL", // ALL | CET4 | CET6 | KaoYan
  activeLetter: "ALL", // ALL | A..Z
  activeRelationFilter: "ALL", // ALL | confusable | syno | root
  orderMode: "seq", // seq | random
  studyMode: "card", // card | list
  showChinese: true,
  tempRevealCard: false,
  studyWords: [],
  studyIndex: 0,
  studyListLimit: 80,
  manageWords: [],
  manageListLimit: 100,
  searchQuery: "",
  relationType: "root", // root | syno | confusable
  relationMinCount: 3,
  relationHideCompleted: false,
  relationHideMasteredWords: false,
  relationQuery: "",
  clusters: [],
  clusterListLimit: 100,
  activeClusterId: null,
  activeClusterDetail: null,
  toastTimer: null,
  lastMasteredUndo: null,
};

function api() {
  return window.pywebview.api;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

function formatTransHtml(trans) {
  if (!trans || !trans.length) {
    return '<div class="trans-item">暂无释义</div>';
  }
  return trans
    .map((item) => {
      const pos = item.pos ? `<span class="pos-tag">${escapeHtml(item.pos)}.</span>` : "";
      return `<div class="trans-item">${pos}${escapeHtml(item.tranCn)}</div>`;
    })
    .join("");
}

function formatTransInline(trans) {
  if (!trans || !trans.length) return "暂无释义";
  return trans
    .map((t) => (t.pos ? `${t.pos}. ${t.tranCn}` : t.tranCn))
    .join("；");
}

function formatPhone(word) {
  const parts = [];
  if (word.us_phone) parts.push(`美 /${word.us_phone}/`);
  if (word.uk_phone && word.uk_phone !== word.us_phone) {
    parts.push(`英 /${word.uk_phone}/`);
  }
  return parts.join("  ");
}

function speakWord(headWord) {
  if (!headWord || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(headWord);
  utter.lang = "en-US";
  utter.rate = 0.95;
  window.speechSynthesis.speak(utter);
}

function showToast(message, undoAction = null) {
  const toast = document.getElementById("toast");
  const msgEl = document.getElementById("toast-msg");
  const undoBtn = document.getElementById("toast-undo");

  msgEl.textContent = message;
  state.lastMasteredUndo = undoAction;

  if (undoAction) {
    undoBtn.classList.remove("hidden");
  } else {
    undoBtn.classList.add("hidden");
  }

  toast.classList.remove("hidden");
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
    state.lastMasteredUndo = null;
  }, 4000);
}

function updateStatsUI(stats) {
  document.getElementById("progress-summary").textContent =
    `待背 ${stats.remaining} · 已熟 ${stats.mastered} / 总计 ${stats.total}`;
  document.getElementById("badge-study").textContent = stats.remaining;
  document.getElementById("badge-favorite").textContent = stats.favorite;
  document.getElementById("badge-mastered").textContent = stats.mastered;
}

async function refreshStats() {
  const bookStats = await api().get_stats(state.activeBook);
  updateStatsUI(bookStats);
}

async function loadStudyWords(keepIndex = false) {
  const words = await api().get_study_words(
    state.activeBook,
    state.orderMode,
    state.activeLetter,
    state.activeRelationFilter
  );
  state.studyWords = words;
  if (!keepIndex) {
    state.studyIndex = 0;
  } else if (state.studyIndex >= words.length) {
    state.studyIndex = Math.max(0, words.length - 1);
  }
  state.tempRevealCard = false;
  state.studyListLimit = 80;
  renderStudyView();
}

async function loadManageWords(resetLimit = true) {
  const words = await api().list_words(
    state.activeTab,
    state.activeBook,
    state.searchQuery,
    state.activeLetter,
    state.activeRelationFilter
  );
  state.manageWords = words;
  if (resetLimit) {
    state.manageListLimit = 100;
  }
  renderManageView();
}

function renderStudyView() {
  const isCard = state.studyMode === "card";
  document.getElementById("view-study-card").classList.toggle("hidden", !isCard);
  document.getElementById("view-study-list").classList.toggle("hidden", isCard);

  if (isCard) {
    renderStudyCard();
  } else {
    renderStudyList();
  }
}

function renderStudyCard() {
  const cardEl = document.getElementById("word-card");
  const emptyEl = document.getElementById("study-empty");

  if (!state.studyWords.length) {
    cardEl.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    document.getElementById("study-empty-title").textContent =
      state.activeLetter === "ALL"
        ? "当前词库已全部标熟！"
        : `首字母「${state.activeLetter}」下暂无待背单词！`;
    return;
  }

  cardEl.classList.remove("hidden");
  emptyEl.classList.add("hidden");

  const word = state.studyWords[state.studyIndex];
  document.getElementById("card-index").textContent =
    `${state.studyIndex + 1} / ${state.studyWords.length}`;

  document.getElementById("card-books").innerHTML = (word.books || [])
    .map((b) => `<span class="book-tag">${BOOK_LABELS[b] || b}</span>`)
    .join("");

  document.getElementById("card-headword").textContent = word.head_word;
  document.getElementById("card-phonetics").textContent = formatPhone(word);

  const favBtn = document.getElementById("btn-favorite");
  favBtn.textContent = word.is_favorite ? "★ 已收藏" : "☆ 收藏";
  favBtn.classList.toggle("fav-active", word.is_favorite);

  document.getElementById("card-trans").innerHTML = formatTransHtml(word.trans);

  const sentencesWrap = document.getElementById("card-sentences-wrap");
  const sentencesEl = document.getElementById("card-sentences");
  if (word.sentences && word.sentences.length) {
    sentencesWrap.classList.remove("hidden");
    sentencesEl.innerHTML = word.sentences
      .map(
        (s) =>
          `<div class="sentence-item"><div class="sentence-en">${escapeHtml(s.sContent)}</div><div class="sentence-cn">${escapeHtml(s.sCn)}</div></div>`
      )
      .join("");
  } else {
    sentencesWrap.classList.add("hidden");
  }

  const phrasesWrap = document.getElementById("card-phrases-wrap");
  const phrasesEl = document.getElementById("card-phrases");
  if (word.phrases && word.phrases.length) {
    phrasesWrap.classList.remove("hidden");
    phrasesEl.innerHTML = word.phrases
      .map(
        (p) =>
          `<span class="phrase-chip"><strong>${escapeHtml(p.pContent)}</strong> ${escapeHtml(p.pCn)}</span>`
      )
      .join("");
  } else {
    phrasesWrap.classList.add("hidden");
  }

  const shouldMask = !state.showChinese && !state.tempRevealCard;
  document.getElementById("meaning-panel").classList.toggle("is-masked", shouldMask);
  renderCardRelations(word.id);
}

async function renderCardRelations(wordId) {
  const relEl = document.getElementById("card-relations");
  relEl.classList.add("hidden");
  relEl.innerHTML = "";

  const clusters = await api().get_word_clusters(wordId);
  const current = state.studyWords[state.studyIndex];
  if (!current || current.id !== wordId || !clusters.length) return;

  const label = document.createElement("span");
  label.className = "card-rel-label";
  label.textContent = "关联学习：";
  relEl.appendChild(label);

  clusters.forEach((c) => {
    const btn = document.createElement("button");
    btn.className = "rel-chip";
    const typeLabels = {
      root: "同根词族",
      syno: "同近义词",
      confusable: "形近易混",
    };
    const typeName = typeLabels[c.cluster_type] || c.cluster_type;
    btn.textContent = `${typeName} · ${c.title} (${c.word_count}词)`;
    btn.addEventListener("click", () => openRelationCluster(c.id, c.cluster_type));
    relEl.appendChild(btn);
  });
  relEl.classList.remove("hidden");
}

async function openRelationCluster(clusterId, clusterType) {
  state.relationType = clusterType;
  state.relationMinCount = 2;
  document.querySelectorAll("[data-rel-type]").forEach((b) =>
    b.classList.toggle("active", b.dataset.relType === clusterType)
  );
  document.querySelectorAll("[data-min-count]").forEach((b) =>
    b.classList.toggle("active", Number(b.dataset.minCount) === 2)
  );
  state.activeClusterId = clusterId;
  await switchTab("relations");
}

async function loadClusters(resetLimit = true) {
  const clusters = await api().get_clusters(
    state.relationType,
    state.activeBook,
    state.activeLetter,
    state.relationQuery,
    state.relationMinCount,
    state.relationHideCompleted
  );
  state.clusters = clusters;
  if (resetLimit) {
    state.clusterListLimit = 100;
  }

  if (!clusters.length) {
    state.activeClusterId = null;
    state.activeClusterDetail = null;
  } else if (!clusters.some((c) => c.id === state.activeClusterId)) {
    state.activeClusterId = clusters[0].id;
    const idx = clusters.findIndex((c) => c.id === state.activeClusterId);
    if (idx >= state.clusterListLimit) {
      state.clusterListLimit = idx + 50;
    }
  } else {
    const idx = clusters.findIndex((c) => c.id === state.activeClusterId);
    if (idx >= state.clusterListLimit) {
      state.clusterListLimit = idx + 50;
    }
  }

  renderClusterList();
  if (state.activeClusterId !== null) {
    await loadClusterDetail(state.activeClusterId);
  } else {
    renderClusterDetail();
  }
}

async function loadClusterDetail(clusterId) {
  state.activeClusterId = clusterId;
  state.activeClusterDetail = await api().get_cluster_detail(clusterId);
  renderClusterList();
  renderClusterDetail();
}

function renderClusterList() {
  const listEl = document.getElementById("cluster-list");
  const footEl = document.getElementById("cluster-pane-foot");
  const moreBtn = document.getElementById("btn-load-more-clusters");
  const total = state.clusters.length;

  document.getElementById("cluster-summary").textContent = `共 ${total} 组关联词`;

  listEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  state.clusters.slice(0, state.clusterListLimit).forEach((c) => {
    const btn = document.createElement("button");
    btn.className = `cluster-item ${c.id === state.activeClusterId ? "active" : ""}`;
    const countText =
      c.remaining_count === 0 ? `${c.word_count}词 · 已学完` : `${c.word_count}词 · 剩${c.remaining_count}`;
    btn.innerHTML = `
      <div class="cluster-item-top">
        <span class="cluster-item-title">${escapeHtml(c.title)}</span>
        <span class="cluster-item-count">${countText}</span>
      </div>
      <div class="cluster-item-sub">${escapeHtml(c.subtitle)}</div>
    `;
    btn.addEventListener("click", () => loadClusterDetail(c.id));
    frag.appendChild(btn);
  });
  listEl.appendChild(frag);

  const hasMore = total > state.clusterListLimit;
  footEl.classList.toggle("hidden", !hasMore);
  if (hasMore) {
    moreBtn.textContent = `加载更多（剩余 ${total - state.clusterListLimit} 组）`;
  }
}

function renderClusterDetail() {
  const headerEl = document.getElementById("cluster-detail-header");
  const gridEl = document.getElementById("cluster-words-container");
  const emptyEl = document.getElementById("cluster-empty");

  gridEl.innerHTML = "";
  if (!state.activeClusterDetail) {
    headerEl.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  headerEl.classList.remove("hidden");

  const { cluster, words } = state.activeClusterDetail;
  document.getElementById("cluster-detail-title").textContent = cluster.title;
  const typeNames = {
    root: "同根词族",
    syno: "同近义词群",
    confusable: "形近易混词",
  };
  document.getElementById("cluster-detail-type").textContent =
    typeNames[cluster.cluster_type] || cluster.cluster_type;
  document.getElementById("cluster-detail-stats").textContent =
    `共 ${cluster.word_count} 词 · 待背 ${cluster.remaining_count} · 已熟 ${cluster.mastered_count}`;
  document.getElementById("cluster-detail-subtitle").textContent = cluster.subtitle;

  const visibleWords = state.relationHideMasteredWords
    ? words.filter((w) => !w.is_mastered)
    : words;

  if (!visibleWords.length) {
    emptyEl.classList.remove("hidden");
    document.getElementById("cluster-empty-title").textContent =
      "该组单词已全部标熟！";
    return;
  }

  const frag = document.createDocumentFragment();
  visibleWords.forEach((word) => {
    const card = document.createElement("div");
    card.className = `cluster-word-card ${word.is_mastered ? "is-mastered" : ""}`;
    const phone = formatPhone(word);
    const booksHtml = (word.books || [])
      .map((b) => `<span class="book-tag">${BOOK_LABELS[b] || b}</span>`)
      .join("");
    const hideMeaning = !state.showChinese;
    const firstSentence = word.sentences && word.sentences[0] ? word.sentences[0] : null;
    const meaningHtml = `
      <div>${formatTransHtml(word.trans)}</div>
      ${
        firstSentence
          ? `<div class="cluster-card-sentence">${escapeHtml(firstSentence.sContent)}<br>${escapeHtml(firstSentence.sCn)}</div>`
          : ""
      }
    `;

    card.innerHTML = `
      <div class="cluster-card-head">
        <div>
          <div class="cluster-card-word">${escapeHtml(word.head_word)}</div>
          ${phone ? `<div class="row-phone">${escapeHtml(phone)}</div>` : ""}
        </div>
        <button class="mini-btn" data-act="speak" title="发音">🔊</button>
      </div>
      <div class="row-books">${booksHtml}</div>
      <div class="cluster-card-meaning ${hideMeaning ? "is-hidden" : ""}" data-act="peek">
        ${hideMeaning ? "点击查看中文释义" : meaningHtml}
      </div>
      <div class="cluster-card-foot"></div>
    `;

    card.querySelector('[data-act="speak"]').addEventListener("click", () => {
      speakWord(word.head_word);
    });

    const meaningEl = card.querySelector('[data-act="peek"]');
    meaningEl.addEventListener("click", () => {
      if (meaningEl.classList.contains("is-hidden")) {
        meaningEl.classList.remove("is-hidden");
        meaningEl.innerHTML = meaningHtml;
      } else if (!state.showChinese) {
        meaningEl.classList.add("is-hidden");
        meaningEl.textContent = "点击查看中文释义";
      }
    });

    const footEl = card.querySelector(".cluster-card-foot");
    const favBtn = document.createElement("button");
    favBtn.className = `mini-btn ${word.is_favorite ? "active-fav" : ""}`;
    favBtn.textContent = word.is_favorite ? "★ 已收藏" : "☆ 收藏";
    favBtn.addEventListener("click", () => toggleWordFavorite(word, "relations"));
    footEl.appendChild(favBtn);

    const masterBtn = document.createElement("button");
    masterBtn.className = `mini-btn ${word.is_mastered ? "active-master" : ""}`;
    masterBtn.textContent = word.is_mastered ? "取消标熟" : "✓ 标熟";
    masterBtn.addEventListener("click", () => toggleWordMastered(word, "relations"));
    footEl.appendChild(masterBtn);

    frag.appendChild(card);
  });
  gridEl.appendChild(frag);
}

function buildWordRowElement(word, context) {
  const row = document.createElement("div");
  row.className = "list-row";

  const phone = formatPhone(word);
  const tagsHtml = (word.books || [])
    .map((b) => `<span class="book-tag">${BOOK_LABELS[b] || b}</span>`)
    .join("");

  const inlineMeaning = escapeHtml(formatTransInline(word.trans));
  const hideMeaning = !state.showChinese;

  row.innerHTML = `
    <div class="row-word">
      <div class="row-head">
        <span>${escapeHtml(word.head_word)}</span>
        <button class="mini-btn" data-act="speak" title="发音">🔊</button>
      </div>
      ${phone ? `<div class="row-phone">${escapeHtml(phone)}</div>` : ""}
      <div class="row-books">${tagsHtml}</div>
    </div>
    <div>
      <div class="row-meaning ${hideMeaning ? "is-hidden" : ""}" data-act="peek">
        ${hideMeaning ? "点击查看中文释义" : inlineMeaning}
      </div>
    </div>
    <div class="row-actions"></div>
  `;

  const meaningEl = row.querySelector('[data-act="peek"]');
  meaningEl.addEventListener("click", () => {
    if (meaningEl.classList.contains("is-hidden")) {
      meaningEl.classList.remove("is-hidden");
      meaningEl.textContent = formatTransInline(word.trans);
    } else if (!state.showChinese) {
      meaningEl.classList.add("is-hidden");
      meaningEl.textContent = "点击查看中文释义";
    }
  });

  row.querySelector('[data-act="speak"]').addEventListener("click", () => {
    speakWord(word.head_word);
  });

  const actionsEl = row.querySelector(".row-actions");

  const favBtn = document.createElement("button");
  favBtn.className = `mini-btn ${word.is_favorite ? "active-fav" : ""}`;
  favBtn.textContent = word.is_favorite ? "★ 已收藏" : "☆ 收藏";
  favBtn.addEventListener("click", () => toggleWordFavorite(word, context));
  actionsEl.appendChild(favBtn);

  const masterBtn = document.createElement("button");
  masterBtn.className = `mini-btn ${word.is_mastered ? "active-master" : ""}`;
  if (context === "mastered" || word.is_mastered) {
    masterBtn.textContent = "取消标熟";
  } else {
    masterBtn.textContent = "✓ 标熟";
  }
  masterBtn.addEventListener("click", () => toggleWordMastered(word, context));
  actionsEl.appendChild(masterBtn);

  return row;
}

function renderStudyList() {
  const container = document.getElementById("study-list-container");
  const loadMoreBtn = document.getElementById("btn-load-more-study");
  container.innerHTML = "";

  const visible = state.studyWords.slice(0, state.studyListLimit);
  visible.forEach((word) => {
    container.appendChild(buildWordRowElement(word, "study"));
  });

  const hasMore = state.studyWords.length > state.studyListLimit;
  loadMoreBtn.classList.toggle("hidden", !hasMore);
  if (hasMore) {
    loadMoreBtn.textContent = `加载更多（剩余 ${state.studyWords.length - state.studyListLimit} 词）`;
  }
}

function renderManageView() {
  const container = document.getElementById("manage-list-container");
  const emptyEl = document.getElementById("manage-empty");
  const summaryEl = document.getElementById("manage-summary");
  const loadMoreBtn = document.getElementById("btn-load-more-manage");

  container.innerHTML = "";
  const total = state.manageWords.length;
  const isUnfilteredAll =
    state.activeTab === "all" &&
    !state.searchQuery.trim() &&
    state.activeLetter === "ALL" &&
    state.activeRelationFilter === "ALL";
  summaryEl.textContent =
    isUnfilteredAll && total >= 300
      ? `显示前 ${total} 个单词（可按首字母筛选或输入关键词搜索）`
      : `共 ${total} 个单词`;

  if (!total) {
    loadMoreBtn.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    const titles = {
      favorite: "还没有收藏的单词",
      mastered: "还没有已标熟的单词",
      all: "没有找到匹配的单词",
    };
    document.getElementById("manage-empty-title").textContent =
      titles[state.activeTab] || "暂无单词";
    return;
  }

  emptyEl.classList.add("hidden");
  const fragment = document.createDocumentFragment();
  state.manageWords.slice(0, state.manageListLimit).forEach((word) => {
    fragment.appendChild(buildWordRowElement(word, state.activeTab));
  });
  container.appendChild(fragment);

  const hasMore = total > state.manageListLimit;
  loadMoreBtn.classList.toggle("hidden", !hasMore);
  if (hasMore) {
    loadMoreBtn.textContent = `加载更多（剩余 ${total - state.manageListLimit} 词）`;
  }
}

function stepCard(delta) {
  if (!state.studyWords.length) return;
  const len = state.studyWords.length;
  state.studyIndex = (state.studyIndex + delta + len) % len;
  state.tempRevealCard = false;
  renderStudyCard();
}

async function markCurrentMastered() {
  if (!state.studyWords.length) return;
  const word = state.studyWords[state.studyIndex];
  const prevIndex = state.studyIndex;
  const res = await api().set_mastered(word.id, true, state.activeBook);
  updateStatsUI(res.stats);

  state.studyWords.splice(prevIndex, 1);
  if (state.studyIndex >= state.studyWords.length) {
    state.studyIndex = Math.max(0, state.studyWords.length - 1);
  }
  state.tempRevealCard = false;
  renderStudyView();

  showToast(`已将「${word.head_word}」标熟并移出背词列表`, async () => {
    const undoRes = await api().set_mastered(word.id, false, state.activeBook);
    updateStatsUI(undoRes.stats);
    await loadStudyWords(true);
  });
}

async function toggleCurrentFavorite() {
  if (!state.studyWords.length) return;
  const word = state.studyWords[state.studyIndex];
  const nextVal = !word.is_favorite;
  const res = await api().set_favorite(word.id, nextVal, state.activeBook);
  word.is_favorite = nextVal;
  updateStatsUI(res.stats);
  renderStudyCard();
}

async function toggleWordFavorite(word, context) {
  const nextVal = !word.is_favorite;
  const res = await api().set_favorite(word.id, nextVal, state.activeBook);
  word.is_favorite = nextVal;
  updateStatsUI(res.stats);
  if (context === "study") {
    renderStudyList();
  } else if (context === "relations") {
    renderClusterDetail();
  } else {
    await loadManageWords();
  }
}

async function toggleWordMastered(word, context) {
  const nextVal = !word.is_mastered;
  const res = await api().set_mastered(word.id, nextVal, state.activeBook);
  word.is_mastered = nextVal;
  updateStatsUI(res.stats);

  if (context === "study" && nextVal) {
    state.studyWords = state.studyWords.filter((w) => w.id !== word.id);
    renderStudyList();
    showToast(`已标熟「${word.head_word}」`);
  } else if (context === "relations") {
    await loadClusters();
    showToast(nextVal ? `已标熟「${word.head_word}」` : `已取消「${word.head_word}」的标熟状态`);
  } else {
    await loadManageWords();
    if (!nextVal) {
      showToast(`已取消「${word.head_word}」的标熟状态，已恢复到背单词列表`);
    }
  }
}

async function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".nav-tab").forEach((el) => {
    el.classList.toggle("active", el.dataset.tab === tab);
  });

  const isStudy = tab === "study";
  const isRelations = tab === "relations";
  const isManage = !isStudy && !isRelations;

  document.getElementById("study-controls").classList.toggle("hidden", !isStudy);
  document.getElementById("relation-controls").classList.toggle("hidden", !isRelations);
  document.getElementById("manage-controls").classList.toggle("hidden", !isManage);
  document.getElementById("relation-filter-group").classList.toggle("hidden", isRelations);

  document.getElementById("view-relations").classList.toggle("hidden", !isRelations);
  document.getElementById("view-manage").classList.toggle("hidden", !isManage);

  if (isStudy) {
    await loadStudyWords(true);
  } else if (isRelations) {
    document.getElementById("view-study-card").classList.add("hidden");
    document.getElementById("view-study-list").classList.add("hidden");
    await loadClusters();
  } else {
    document.getElementById("view-study-card").classList.add("hidden");
    document.getElementById("view-study-list").classList.add("hidden");
    await loadManageWords();
  }
}

async function switchBook(bookCode) {
  state.activeBook = bookCode;
  document.querySelectorAll(".book-pill").forEach((el) => {
    el.classList.toggle("active", el.dataset.book === bookCode);
  });
  await api().update_setting("last_book", bookCode);
  await refreshStats();

  if (state.activeTab === "study") {
    await loadStudyWords(false);
  } else if (state.activeTab === "relations") {
    await loadClusters();
  } else {
    await loadManageWords();
  }
}

async function switchLetter(letter) {
  state.activeLetter = letter;
  document.querySelectorAll(".alpha-pill").forEach((el) => {
    el.classList.toggle("active", el.dataset.letter === letter);
  });
  if (state.activeTab === "study") {
    await loadStudyWords(false);
  } else if (state.activeTab === "relations") {
    await loadClusters();
  } else {
    await loadManageWords(true);
  }
}

async function switchRelationFilter(relFilter) {
  state.activeRelationFilter = relFilter;
  document.querySelectorAll("[data-rel-filter]").forEach((el) => {
    el.classList.toggle("active", el.dataset.relFilter === relFilter);
  });
  if (state.activeTab === "study") {
    await loadStudyWords(false);
  } else if (state.activeTab !== "relations") {
    await loadManageWords(true);
  }
}

function renderAlphaPills() {
  const container = document.getElementById("alpha-pills");
  const letters = ["ALL", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  container.innerHTML = letters
    .map((ch) => {
      const label = ch === "ALL" ? "全部" : ch;
      const active = ch === state.activeLetter ? "active" : "";
      return `<button class="alpha-pill ${active}" data-letter="${ch}">${label}</button>`;
    })
    .join("");
  container.querySelectorAll(".alpha-pill").forEach((btn) => {
    btn.addEventListener("click", () => switchLetter(btn.dataset.letter));
  });
}

function bindEvents() {
  renderAlphaPills();
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll(".book-pill").forEach((btn) => {
    btn.addEventListener("click", () => switchBook(btn.dataset.book));
  });

  document.querySelectorAll("[data-order]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.orderMode = btn.dataset.order;
      document.querySelectorAll("[data-order]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      await api().update_setting("order_mode", state.orderMode);
      await loadStudyWords(false);
    });
  });

  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.studyMode = btn.dataset.mode;
      document.querySelectorAll("[data-mode]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      renderStudyView();
    });
  });

  document.getElementById("toggle-chinese").addEventListener("change", async (e) => {
    state.showChinese = e.target.checked;
    state.tempRevealCard = false;
    await api().update_setting("show_chinese", state.showChinese ? "1" : "0");
    if (state.activeTab === "study") {
      renderStudyView();
    } else if (state.activeTab === "relations") {
      renderClusterDetail();
    } else {
      renderManageView();
    }
  });

  document.querySelectorAll("[data-rel-type]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.relationType = btn.dataset.relType;
      document.querySelectorAll("[data-rel-type]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      state.activeClusterId = null;
      await loadClusters();
    });
  });

  document.querySelectorAll("[data-min-count]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.relationMinCount = Number(btn.dataset.minCount);
      document.querySelectorAll("[data-min-count]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      state.activeClusterId = null;
      await loadClusters();
    });
  });

  document.querySelectorAll("[data-rel-filter]").forEach((btn) => {
    btn.addEventListener("click", () => switchRelationFilter(btn.dataset.relFilter));
  });

  document.getElementById("btn-load-more-clusters").addEventListener("click", () => {
    state.clusterListLimit += 100;
    renderClusterList();
  });

  document.getElementById("toggle-hide-completed").addEventListener("change", async (e) => {
    state.relationHideCompleted = e.target.checked;
    await loadClusters();
  });

  document
    .getElementById("toggle-hide-mastered-in-cluster")
    .addEventListener("change", (e) => {
      state.relationHideMasteredWords = e.target.checked;
      renderClusterDetail();
    });

  let relSearchDebounce = null;
  document.getElementById("relation-search-input").addEventListener("input", (e) => {
    state.relationQuery = e.target.value;
    clearTimeout(relSearchDebounce);
    relSearchDebounce = setTimeout(loadClusters, 180);
  });

  document.getElementById("toggle-autostart").addEventListener("change", async (e) => {
    const targetState = e.target.checked;
    const res = await api().set_autostart(targetState);
    e.target.checked = res.enabled;
    if (!res.ok) {
      showToast(res.error || "开机自启动设置失败");
    } else {
      showToast(res.enabled ? "已开启 Windows 开机自启动" : "已关闭 Windows 开机自启动");
    }
  });

  document.getElementById("meaning-panel").addEventListener("click", () => {
    if (!state.showChinese) {
      state.tempRevealCard = !state.tempRevealCard;
      renderStudyCard();
    }
  });

  document.getElementById("btn-prev").addEventListener("click", () => stepCard(-1));
  document.getElementById("btn-next").addEventListener("click", () => stepCard(1));
  document.getElementById("btn-master").addEventListener("click", markCurrentMastered);
  document.getElementById("btn-favorite").addEventListener("click", toggleCurrentFavorite);
  document.getElementById("btn-speak").addEventListener("click", () => {
    const w = state.studyWords[state.studyIndex];
    if (w) speakWord(w.head_word);
  });

  document.getElementById("btn-go-mastered").addEventListener("click", () => {
    switchTab("mastered");
  });

  document.getElementById("btn-load-more-study").addEventListener("click", () => {
    state.studyListLimit += 80;
    renderStudyList();
  });

  document.getElementById("btn-load-more-manage").addEventListener("click", () => {
    state.manageListLimit += 100;
    renderManageView();
  });

  let searchDebounce = null;
  document.getElementById("search-input").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(loadManageWords, 180);
  });

  document.getElementById("toast-undo").addEventListener("click", async () => {
    if (state.lastMasteredUndo) {
      const fn = state.lastMasteredUndo;
      state.lastMasteredUndo = null;
      document.getElementById("toast").classList.add("hidden");
      await fn();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (state.activeTab !== "study" || state.studyMode !== "card") return;

    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
      e.preventDefault();
      stepCard(-1);
    } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
      e.preventDefault();
      stepCard(1);
    } else if (e.key === " ") {
      e.preventDefault();
      if (!state.showChinese) {
        state.tempRevealCard = !state.tempRevealCard;
        renderStudyCard();
      }
    } else if (e.key === "m" || e.key === "M") {
      e.preventDefault();
      markCurrentMastered();
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleCurrentFavorite();
    } else if (e.key === "v" || e.key === "V") {
      e.preventDefault();
      const w = state.studyWords[state.studyIndex];
      if (w) speakWord(w.head_word);
    }
  });
}

async function initApp() {
  if (window.__wordbookInited) return;
  window.__wordbookInited = true;

  bindEvents();

  const boot = await api().get_bootstrap_state();
  state.showChinese = boot.settings.show_chinese !== "0";
  state.activeBook = boot.settings.last_book || "ALL";
  state.orderMode = boot.settings.order_mode || "seq";

  document.getElementById("toggle-chinese").checked = state.showChinese;
  document.getElementById("toggle-autostart").checked = Boolean(boot.autostart_enabled);

  document.querySelectorAll(".book-pill").forEach((el) => {
    el.classList.toggle("active", el.dataset.book === state.activeBook);
  });
  document.querySelectorAll("[data-order]").forEach((el) => {
    el.classList.toggle("active", el.dataset.order === state.orderMode);
  });

  updateStatsUI(boot.stats);
  await loadStudyWords(false);
}

window.addEventListener("pywebviewready", initApp);
if (window.pywebview && window.pywebview.api) {
  initApp();
}
