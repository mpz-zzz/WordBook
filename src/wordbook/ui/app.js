const BOOK_LABELS = {
  CET4: "四级",
  CET6: "六级",
  KaoYan: "考研",
  IELTS: "雅思",
  TOEFL: "托福",
  GRE: "GRE",
};

const INITIALS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

function toggleSelection(current, item, choices) {
  if (item === "ALL") return "ALL";
  const selected = new Set(current === "ALL" ? [] : current.split(","));
  if (selected.has(item)) selected.delete(item);
  else selected.add(item);
  return choices.filter(choice => selected.has(choice)).join(",") || "ALL";
}

function bookLabel(book) {
  return book === "ALL" ? "全部词库" : book.split(",").map(code => BOOK_LABELS[code]).join("、");
}

function selectedBooks(word) {
  const selected = state.activeBook === "ALL" || state.activeTab === "notes" ? Object.keys(BOOK_LABELS) : state.activeBook.split(",");
  return selected.filter(code => word.books?.includes(code));
}

// Only fall back to the full membership when no selected book covers this word.
function bookTags(word) {
  const matches = selectedBooks(word);
  const codes = matches.length ? matches : Object.keys(BOOK_LABELS).filter(code => word.books?.includes(code));
  const attrs = matches.length ? 'class="book-tag"' :
    'class="book-tag outside-book" title="拓展词 · 不在当前所选词库内"';
  return codes.map(code => '<span ' + attrs + '>' + BOOK_LABELS[code] + '</span>').join("");
}

const state = {
  activeTab: "study", // study | reader | relations | notes | favorite | mastered | deferred | all
  activeBook: "ALL", // ALL or comma-separated book codes
  activeLetter: "ALL", // ALL or comma-separated initials
  activeRelationFilter: "ALL", // ALL | confusable | syno | root
  orderMode: "seq", // seq | random
  studyMode: "card", // card | list
  showChinese: true,
  autoSpeak: false,
  autoSpokenId: null,
  cardChineseOverride: null,
  studyWords: [],
  studyIndex: 0,
  // A card outside the deck leaves the saved position and the deck itself intact.
  peek: null,
  studyListLimit: 80,
  manageWords: [],
  manageListLimit: 100,
  searchQuery: "",
  relationType: "root", // root | syno | confusable
  relationMinCount: 3,
  relationHideCompleted: false,
  relationHideMasteredWords: false,
  relationSelectedOnly: false,
  relationQuery: "",
  clusters: [],
  clusterListLimit: 100,
  activeClusterId: null,
  activeClusterDetail: null,
  toastTimer: null,
  history: { undo: [], redo: [] },
};

function api() {
  return window.pywebview.api;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text || "";
  return div.innerHTML;
}

function formatTransHtml(trans, {showAll = false} = {}) {
  if (!trans?.length) return '<div class="trans-item">暂无释义</div>';
  const groups = new Map();
  const main = trans.filter(t => !t.more);
  const extra = trans.filter(t => t.more);
  for (const item of [...main, ...extra]) {
    const pos = item.pos || "";
    if (!groups.has(pos)) groups.set(pos, []);
    groups.get(pos).push(item);
  }

  const compact = !showAll && main.length && extra.length;
  let html = '<div class="sense-list">';
  for (const [pos, items] of groups) {
    const onlyExtra = items[0].more ? " extra-only" : "";
    html += '<div class="sense-group' + onlyExtra + '">';
    html += '<span class="pos-tag">' + (pos ? escapeHtml(pos) + "." : "") + '</span>';
    html += '<div class="sense-lines">';
    for (const item of items) {
      html += item.more ? '<div class="trans-item extra-sense" title="补充释义">' : '<div class="trans-item">';
      html += escapeHtml(item.tranCn) + '</div>';
    }
    html += '</div></div>';
  }
  if (compact) {
    html += '<button type="button" class="extra-meanings" aria-expanded="false">更多释义</button>';
  }
  return html + '</div>';
}

document.addEventListener("click", e => {
  const toggle = e.target.closest(".extra-meanings");
  if (!toggle) return;
  const expand = toggle.getAttribute("aria-expanded") === "false";
  toggle.setAttribute("aria-expanded", String(expand));
  toggle.textContent = expand ? "收起补充释义" : "更多释义";
});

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

let quietStart = false;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    window.speechSynthesis?.cancel();
    window.flushStudy?.();
  }
});

function currentCard() {
  return state.peek?.word ?? state.studyWords[state.studyIndex];
}

function syncCardSpeech() {
  // Only changes to the visible word should trigger speech, not a favorite or translation refresh.
  const word = !quietStart && !document.hidden && state.autoSpeak && state.activeTab === "study" && state.studyMode === "card"
    ? currentCard()
    : null;
  const id = word?.id ?? null;
  if (id === state.autoSpokenId) return;
  state.autoSpokenId = id;
  if (word) speakWord(word.head_word);
  else window.speechSynthesis?.cancel();
}

function showToast(message, canUndo = false) {
  const toast = document.getElementById("toast");
  const msgEl = document.getElementById("toast-msg");
  const undoBtn = document.getElementById("toast-undo");

  msgEl.textContent = message;
  undoBtn.classList.toggle("hidden", !canUndo);
  toast.classList.remove("hidden");
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4000);
}

function updateStatsUI(stats) {
  const paused = stats.deferred ? " · 暂不背 " + stats.deferred : "";
  byId("badge-deferred").textContent = stats.deferred;
  byId("btn-go-deferred").classList.toggle("hidden", !stats.deferred);
  document.getElementById("progress-summary").textContent =
    `待背 ${stats.remaining} · 已熟 ${stats.mastered}${paused} / 总计 ${stats.total}`;
  document.getElementById("badge-study").textContent = stats.remaining;
  document.getElementById("badge-favorite").textContent = stats.favorite;
  document.getElementById("badge-mastered").textContent = stats.mastered;
}

async function refreshStats() {
  const bookStats = await api().get_stats(state.activeBook);
  updateStatsUI(bookStats);
}

const main = document.querySelector(".main-content");
const byId = id => document.getElementById(id);
let studyReady = false;
let saveTimer;
let listScroll = 0;
let writeTail = Promise.resolve();
let navigation = Promise.resolve();

function scheduleSave() {
  if (!studyReady || state.activeTab !== "study") return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveStudy, 180);
}

function saveStudy() {
  clearTimeout(saveTimer);
  if (!studyReady || state.activeTab !== "study") return writeTail;
  if (state.studyMode === "list") listScroll = main.scrollTop;
  const args = [
    state.activeBook, state.orderMode, state.activeLetter, state.activeRelationFilter,
    state.peek?.origin.mode ?? state.studyMode, state.studyWords[state.studyIndex]?.head_word ?? null,
    state.studyIndex, Math.round(listScroll), state.studyListLimit,
  ];
  const examView = kyExam.active() ? kyExam.save(args) : null;
  writeTail = writeTail.then(() => examView ? api().update_setting("ky32_study_view",examView) : api().save_study(...args)).catch(() => {
    showToast("学习位置未能保存，请检查数据库写入权限");
  });
  return writeTail;
}

// Store only navigation state. The deck and article keep their own progress.
const lastViewKey = "last_view_v1";
let viewReady = false, lastSavedView = "", viewTail = Promise.resolve();

function rememberView() {
  if (!viewReady) return viewTail;
  const tab = state.activeTab;
  const view = {tab, book:state.activeBook};
  if (tab === "reader") view.reader = reading.position();
  if (tab === "relations") {
    view.links = personalLinks.position();
    view.type = state.relationType;
    view.min = state.relationMinCount;
    view.cluster = state.activeClusterId;
  }
  if (tab !== "reader" && tab !== "study") {
    view.letter = state.activeLetter;
    view.filter = state.activeRelationFilter;
    if (tab !== "relations") {
      view.scroll = main.scrollTop;
      view.limit = state.manageListLimit;
      view.search = state.searchQuery;
    }
  }
  const data = byId("toggle-resume").checked ? JSON.stringify(view) : "";
  viewTail = viewTail.then(async () => {
    if (data === lastSavedView) return;
    await api().update_setting(lastViewKey, data);
    lastSavedView = data;
  }).catch(() => showToast("上次页面未能保存，请检查数据库写入权限"));
  return viewTail;
}

function previousView(settings) {
  lastSavedView = settings[lastViewKey] || "";
  if (byId("toggle-resume").checked && lastSavedView) {
    try {
      const v = JSON.parse(lastSavedView);
      if (Array.from(document.querySelectorAll(".nav-tab[data-tab]")).some(b => b.dataset.tab === v?.tab)) return v;
    } catch { /* Older or invalid settings fall back to the study deck. */ }
  }
  return {tab:"study"};
}

window.flushStudy = async () => {
  await navigation;
  await pendingChange;
  await reading.flush();
  await saveStudy();
  await rememberView();
  return true;
};

// Serialize view changes so slow queries cannot replace a newer selection.
function navigate(action) {
  navigation = navigation.then(async () => {
    await pendingChange;
    await saveStudy();
    await action();
  }).catch(error => {
    console.error(error);
    showToast("加载失败，请重试");
  });
  return navigation;
}

async function loadStudyWords(options = {}) {
  studyReady = false;
  const { order = null, letter = null, relation = null, shuffle = false, resume = true } = options;
  const result = await api().open_study(state.activeBook, order, letter, relation, shuffle, resume);
  state.orderMode = result.order;
  state.activeLetter = result.letter;
  state.activeRelationFilter = result.relation;
  state.studyMode = result.mode;
  kyExam.restore(result);
  state.studyWords = result.words;
  state.studyIndex = result.index;
  state.cardChineseOverride = null;
  state.studyListLimit = result.limit;
  listScroll = result.scroll;
  updateControls();
  renderStudyView();
  main.scrollTop = state.studyMode === "list" ? listScroll : 0;
  studyReady = true;
  await saveStudy();
}

function studyContext() {
  return { order: state.orderMode, letter: state.activeLetter, relation: state.activeRelationFilter };
}

let manageRequest = 0;
async function loadManageWords(resetLimit = true) {
  const request = ++manageRequest;
  if (state.activeTab === "notes") {
    if (resetLimit) state.manageListLimit = 100;
    return renderManageView();
  }
  const words = await api().list_words(
    state.activeTab,
    state.activeBook,
    state.searchQuery,
    state.activeLetter,
    state.activeRelationFilter
  );
  if (request !== manageRequest) return;
  state.manageWords = words;
  if (resetLimit) {
    state.manageListLimit = 100;
  }
  renderManageView();
}

function renderStudyView() {
  const isCard = state.studyMode === "card";
  byId(isCard ? "view-study-card" : "view-study-list").prepend(document.querySelector(".study-overview"));
  document.getElementById("view-study-card").classList.toggle("hidden", !isCard);
  document.getElementById("view-study-list").classList.toggle("hidden", isCard);

  if (isCard) {
    renderStudyCard();
  } else {
    syncCardSpeech();
    renderStudyList();
  }
}

function updateCardMask() {
  const masked = !(state.cardChineseOverride ?? state.showChinese);
  byId("meaning-panel").classList.toggle("is-masked", masked);
  byId("meaning-body").inert = masked;
}

function toggleCardChinese() {
  state.cardChineseOverride = !(state.cardChineseOverride ?? state.showChinese);
  updateCardMask();
}

function toggleCardUsage() {
  const usage = byId("card-usage");
  if (usage.hidden) return showToast("这个单词暂无例句或短语");
  if (byId("meaning-body").inert) {
    state.cardChineseOverride = true;
    updateCardMask();
    usage.open = true;
  } else {
    usage.open = !usage.open;
  }
  if (usage.open) usage.scrollIntoView({block:"nearest"});
}

function renderStudyCard() {
  syncCardSpeech();
  const cardEl = document.getElementById("word-card");
  const emptyEl = document.getElementById("study-empty");

  const word = currentCard();
  if (!word) {
    cardEl.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    const filtered = kyExam.active() || state.activeLetter !== "ALL" || state.activeRelationFilter !== "ALL";
    const paused = !byId("btn-go-deferred").classList.contains("hidden");
    byId("study-empty-title").textContent = filtered ? "当前筛选下暂无待背单词"
      : paused ? "当前词库暂无待背单词" : "当前词库已全部标熟！";
    byId("study-empty-desc").textContent = filtered
      ? "点击顶部筛选标签的 ×，或在「筛选与排序」中重置筛选。"
      : "你可以切换词库，或在「我的词库」中移回暂不背的词、取消标熟。";
    emptyEl.querySelector(".empty-icon").classList.toggle("hidden", filtered || paused);
    return;
  }

  cardEl.classList.remove("hidden");
  emptyEl.classList.add("hidden");

  for (const id of ["btn-master", "btn-defer", "btn-prev"]) {
    byId(id).classList.toggle("hidden", !!state.peek);
  }
  byId("btn-next").textContent = state.peek ? "返回原进度" : "下一个 →";
  syncTemporaryHints();
  byId("card-index").textContent = state.peek ? "临时查看 · " + cardStatus(word) :
    `${state.studyIndex + 1} / ${state.studyWords.length}`;

  document.getElementById("card-books").innerHTML = bookTags(word);kyExam.decorate(byId("card-books"),word);

  document.getElementById("card-headword").textContent = word.head_word;
  document.getElementById("card-phonetics").textContent = formatPhone(word);

  const favBtn = document.getElementById("btn-favorite");
  favBtn.textContent = word.is_favorite ? "★ 已收藏" : "☆ 收藏";
  favBtn.classList.toggle("fav-active", word.is_favorite);

  glossUI.renderCard(word);
  renderCardUsage(word);
  updateCardMask();
  formStars.card(word.head_word);
  wordNotes.card(word.head_word);
  personalLinks.card(word.head_word);
  renderCardRelations(word);
}

function renderCardUsage(word, get = byId, { showSentenceTranslation = true } = {}) {
  // Preserve expansion when refreshing this card (e.g. after a favorite change).
  const usage = get("card-usage");
  usage.querySelector(".ky-examples")?.remove();
  kyExam.render(word,usage);
  const sections = [];
  if(kyExam.available(word)) sections.push("考研真题");
  const sentences = word.sentences || [];
  const phrases = word.phrases || [];
  if (sentences.length) sections.push("例句");
  if (phrases.length) sections.push("短语");
  usage.hidden = !sections.length;
  if (usage.hidden || usage.dataset.wordId !== String(word.id)) usage.open = false;
  usage.dataset.wordId = word.id;
  get("usage-label").textContent = sections.join(" · ");
  get("card-sentences-wrap").hidden = !sentences.length;
  get("card-phrases-wrap").hidden = !phrases.length;
  get("card-sentences").innerHTML = sentences.map(s =>
    `<div class="sentence-item"><div class="sentence-en">${escapeHtml(s.sContent)}</div>${showSentenceTranslation ? `<div class="sentence-cn">${escapeHtml(s.sCn)}</div>` : ""}</div>`
  ).join("");
  get("card-phrases").innerHTML = phrases.map(p =>
    `<span class="phrase-chip"><strong>${escapeHtml(p.pContent)}</strong> ${escapeHtml(p.pCn)}</span>`
  ).join("");
}

// Automatic groups are fixed for the lifetime of a vocabulary database.
// A deferred word only changes the labels and counts of groups it belongs to.
const cardGroups = new Map();
const groupsByWord = new Map();
const groupPriority = {root: 0, confusable: 1, syno: 2};

function indexCardRelations(rows) {
  for (const [id, cluster_type, title, word_count, members] of rows) {
    const known = cardGroups.has(id);
    cardGroups.set(id, {id, cluster_type, title, word_count});
    if (known) continue;
    for (const wordId of members.split(",").map(Number)) {
      if (!groupsByWord.has(wordId)) groupsByWord.set(wordId, []);
      groupsByWord.get(wordId).push(id);
    }
  }
}

function renderCardRelations(word, relEl = byId("card-relations")) {
  const clusters = word.is_deferred ? [] : (groupsByWord.get(word.id) || [])
    .map(id => cardGroups.get(id))
    .filter(c => c.word_count >= 2)
    .sort((a, b) => groupPriority[a.cluster_type] - groupPriority[b.cluster_type]
      || b.word_count - a.word_count || a.id - b.id)
    .slice(0, 6);
  relEl.replaceChildren();
  relEl.classList.toggle("hidden", !clusters.length);
  if (!clusters.length) return;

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
}

async function openRelationCluster(clusterId, clusterType) {
  personalLinks.setMode(false);
  state.relationType = clusterType;
  state.relationMinCount = 2;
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
  const emptyTitle = byId("cluster-empty-title");
  const emptyHint = emptyEl.querySelector("p");
  if (!state.activeClusterDetail) {
    emptyTitle.textContent = "暂无匹配的关联词组";
    emptyHint.textContent = "可以尝试切换筛选条件（如首字母、词库或最少词数）。";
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
  const scoped = state.relationSelectedOnly && state.activeBook !== "ALL";
  const members = scoped ? words.filter(w => selectedBooks(w).length) : words;
  const mastered = members.filter(w => w.is_mastered).length;
  const count = scoped ? "所选 " + members.length + " / 全组 " + words.length : "共 " + members.length;
  byId("cluster-detail-stats").textContent = count + " 词 · 待背 " + (members.length - mastered) + " · 已熟 " + mastered;
  const preview = members.slice(0, 5).map(w => w.head_word).join(" · ");
  byId("cluster-detail-subtitle").textContent = scoped
    ? preview + (members.length > 5 ? " 等 " + members.length + " 词" : "")
    : cluster.subtitle;

  const visibleWords = state.relationHideMasteredWords ? members.filter(w => !w.is_mastered) : members;
  if (!visibleWords.length) {
    emptyEl.classList.remove("hidden");
    if (!members.length) {
      emptyTitle.textContent = "该组没有所选词库内的单词";
      emptyHint.textContent = "取消「仅显示所选词库内的单词」可查看组内拓展词。";
    } else {
      emptyTitle.textContent = scoped ? "组内所选词库的单词已全部标熟" : "该组单词已全部标熟";
      emptyHint.textContent = "取消「隐藏组内已熟词」可查看这些单词。";
    }
    return;
  }

  const frag = document.createDocumentFragment();
  visibleWords.forEach((word) => {
    const card = document.createElement("div");
    card.className = `cluster-word-card ${word.is_mastered ? "is-mastered" : ""}`;
    const phone = formatPhone(word);
    const booksHtml = bookTags(word);
    const hideMeaning = !state.showChinese;
    const firstSentence = word.sentences && word.sentences[0] ? word.sentences[0] : null;
    const meaningHtml = `
      <div class="trans-list">${glossUI.fullMeaningHtml(word)}</div>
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

    meaningEl.after(wordNotes.control(word.head_word));
    addWordActions(card.querySelector(".cluster-card-foot"), word);
    frag.appendChild(card);
  });
  gridEl.appendChild(frag);
}

function buildWordRowElement(word) {
  const row = document.createElement("div");
  row.className = "list-row";

  const phone = formatPhone(word);
  const tagsHtml = bookTags(word);

  const meaningHtml = formatTransHtml(glossUI.rows(word));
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
        ${hideMeaning ? "点击查看中文释义" : meaningHtml}
      </div>
    </div>
    <div class="row-actions"></div>
  `;

  const meaningEl = row.querySelector('[data-act="peek"]');
  meaningEl.addEventListener("click", e => {
    if (e.target.closest(".extra-meanings")) return;
    if (meaningEl.classList.contains("is-hidden")) {
      meaningEl.classList.remove("is-hidden");
      meaningEl.innerHTML = meaningHtml;
    } else if (!state.showChinese) {
      meaningEl.classList.add("is-hidden");
      meaningEl.textContent = "点击查看中文释义";
    }
  });

  row.querySelector('[data-act="speak"]').addEventListener("click", () => {
    speakWord(word.head_word);
  });

  const forms = document.createElement("div");
  forms.className = "row-forms";
  formStars.links(forms, word.head_word);
  meaningEl.after(forms, wordNotes.control(word.head_word));
  if (word.id) addWordActions(row.querySelector(".row-actions"), word);
  else row.querySelector(".row-actions").textContent = "词库外";
  return row;
}

function addWordActions(container, word) {
  function add(kind, label, style, title = "") {
    const button = document.createElement("button");
    button.className = "mini-btn " + style;
    button.dataset.act = kind;
    button.textContent = label;
    button.title = title;
    button.onclick = () => queueChange(kind, word);
    container.appendChild(button);
  }
  add("favorite", word.is_favorite ? "★ 已收藏" : "☆ 收藏", word.is_favorite ? "active-fav" : "");
  add("deferred", word.is_deferred ? "移回" : "暂不背", word.is_deferred ? "restore-deferred" : "",
      word.is_deferred ? "从「暂不背」移回，保留标熟状态" : "在所有词库暂停学习，可从「我的词库 → 暂不背」移回");
  add("mastered", word.is_mastered ? "取消标熟" : "✓ 标熟", word.is_mastered ? "active-master" : "");
}

function renderStudyList() {
  byId("list-empty").classList.toggle("hidden", !!state.studyWords.length);
  const container = document.getElementById("study-list-container");
  const loadMoreBtn = document.getElementById("btn-load-more-study");
  container.innerHTML = "";

  const visible = state.studyWords.slice(0, state.studyListLimit);
  visible.forEach((word) => {
    container.appendChild(buildWordRowElement(word));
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
  const notes = state.activeTab === "notes" ? wordNotes.list() : null;
  if (notes) state.manageWords = notes.words;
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

  if (state.activeTab === "favorite") formStars.summary();
  if (notes) {
    summaryEl.textContent = "全部词书 · " + notes.total + " 条笔记" +
      (state.searchQuery.trim() ? " · 匹配 " + total + " 条" : "");
  }
  if (state.activeTab === "deferred" && total) {
    summaryEl.textContent += " · 移回后未标熟的单词会按原顺序恢复学习";
  }
  if (!total) {
    loadMoreBtn.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    const titles = {
      deferred: "当前范围没有暂不背的单词",
      favorite: "还没有收藏的单词",
      mastered: "还没有已标熟的单词",
      all: "没有找到匹配的单词",
    };
    byId("manage-empty-desc").textContent = state.activeTab === "deferred"
      ? "在单词卡片上点「暂不背」或按 P。查找其他词库的单词时，请切换到「全部词库」。"
      : "可以试试切换词库、清空搜索或取消筛选。";
    document.getElementById("manage-empty-title").textContent =
      titles[state.activeTab] || "暂无单词";
    if (notes) {
      byId("manage-empty-title").textContent = notes.total ? "没有匹配的笔记" : "还没有单词笔记";
      byId("manage-empty-desc").textContent = !notes.total ? "背词时按 N 写下第一条笔记。" :
        "试试搜索单词、释义或笔记内容。";
    }
    return;
  }

  emptyEl.classList.add("hidden");
  const fragment = document.createDocumentFragment();
  state.manageWords.slice(0, state.manageListLimit).forEach((word) => {
    fragment.appendChild(buildWordRowElement(word));
  });
  container.appendChild(fragment);

  const hasMore = total > state.manageListLimit;
  loadMoreBtn.classList.toggle("hidden", !hasMore);
  if (hasMore) {
    loadMoreBtn.textContent = `加载更多（剩余 ${total - state.manageListLimit} 词）`;
  }
}

function cardStatus(word) {
  return word.is_deferred ? "暂不背" : word.is_mastered ? "已标熟" : "范围外";
}

function studyPosition() {
  return {
    mode: state.studyMode, id: state.studyWords[state.studyIndex]?.id,
    peek: state.peek, chinese: state.cardChineseOverride, scroll: main.scrollTop,
    usageOpen: state.studyMode === "card" && byId("card-usage").open,
  };
}

function restorePosition(pos) {
  const index = state.studyWords.findIndex(item => item.id === pos.id);
  if (index >= 0) state.studyIndex = index;
  state.studyMode = pos.mode;
  state.peek = pos.peek;
  state.cardChineseOverride = pos.chinese;
  updateControls();
  renderStudyView();
  const usage = byId("card-usage");
  usage.open = !usage.hidden && !!pos.usageOpen;
  main.scrollTop = pos.scroll;
  scheduleSave();
}

function stepCard(delta) {
  if (studyReady && state.peek) return restorePosition(state.peek.origin);
  if (!studyReady || !state.studyWords.length) return;
  const len = state.studyWords.length;
  state.studyIndex = (state.studyIndex + delta + len) % len;
  state.cardChineseOverride = null;
  renderStudyCard();
  main.scrollTop = 0;
  scheduleSave();
}

// Serialize writes so a quick Ctrl+Z or Ctrl+Y waits for the preceding change to finish.
let pendingChange = Promise.resolve();
let searchDebounce = null;

function resetHistory() {
  state.peek = null;
  state.history = { undo: [], redo: [] };
  document.getElementById("toast").classList.add("hidden");
}

function queueChange(kind, word) {
  if (state.activeTab === "study" && !studyReady) return;
  const history = state.history;
  pendingChange = pendingChange.then(async () => {
    if (history !== state.history) return;
    if (kind === "formStar") return applyChange(formStars.makeChange(word), kind, history);
    if (kind === "readerJump") {
      if (state.activeTab !== "reader") return;
      const change = reading.jumpChange(word);
      if (change) return applyChange(change, kind, history);
      return;
    }
    if (kind === "jump") {
      if (!studyReady || state.activeTab !== "study") return;
      if (state.studyMode === "card" && currentCard()?.id === word.id) return;
      const before = studyPosition();
      if (before.mode === "list") listScroll = before.scroll;
      const inDeck = state.studyWords.some(item => item.id === word.id);
      const after = {
        mode: "card", id: inDeck ? word.id : before.id, chinese: null, scroll: 0,
        peek: inDeck ? null : {word, origin: before.peek?.origin ?? before},
      };
      return applyChange({kind, word, before, after}, kind, history);
    }
    const replay = kind === "undo" || kind === "redo";
    const change = replay ? history[kind].at(-1) : {
      word, kind,
      previous: word[`is_${kind}`],
      preview: state.peek?.word === word ? studyPosition() : null,
      index: state.activeTab === "study" ? state.studyWords.indexOf(word) : -1,
    };
    if (!change) {
      showToast(kind === "undo" ? "当前没有可撤销的操作" : "当前没有可重做的操作");
      return;
    }
    await applyChange(change, kind, history);
  }).catch((error) => {
    console.error(error);
    showToast("操作失败，请重试");
  });
  return pendingChange;
}

function recordChange(change, operation, history) {
  if (operation === "undo") {
    history.undo.pop();
    history.redo.push(change);
  } else {
    if (operation === "redo") history.redo.pop();
    else history.redo.length = 0;
    history.undo.push(change);
    if (history.undo.length > 50) history.undo.shift();
  }
}

async function applyChange(change, operation, history) {
  const undo = operation === "undo";
  const redo = operation === "redo";
  const { word, kind, previous, index } = change;
  if (kind === "formStar") {
    const message = await formStars.apply(change, undo);
    if (history === state.history) recordChange(change, operation, history);
    formStars.sync(change.previous || word);
    showToast(message, !undo);
    return;
  }
  if (kind === "readerJump") {
    if (state.activeTab !== "reader") return;
    reading.restoreCard(undo ? change.before : change.after);
    recordChange(change, operation, history);
    showToast(undo ? "已撤销跳转" : "已跳转到「" + word.head_word + "」", !undo);
    return;
  }
  if (kind === "jump") {
    restorePosition(undo ? change.before : change.after);
    recordChange(change, operation, history);
    showToast(undo ? "已撤销跳转" : "已跳转到「" + word.head_word + "」", !undo);
    return;
  }
  if (!undo && state.activeTab === "study" && index < 0 && !change.preview) return;
  const value = undo ? previous : !previous;
  const res = await api()[`set_${kind}`](word.id, value, state.activeBook);
  if (history !== state.history) return;
  if (kind === "deferred") indexCardRelations(res.card_relations);
  word[`is_${kind}`] = value;
  wordNotes.sync(word);
  recordChange(change, operation, history);
  updateStatsUI(res.stats);
  const changesDeck = kind === "mastered" || kind === "deferred";

  if (change.preview) {
    // Only favorites are editable on a temporary card. Never splice it into the deck.
    restorePosition(change.preview);
  } else if (state.activeTab === "study") {
    if (kind === "deferred" && state.activeRelationFilter !== "ALL") {
      // Hiding one member can also leave its partner without a group.
      const { order, letter, relation } = studyContext();
      const { words } = await api().open_study(state.activeBook, order, letter, relation);
      const previousWord = state.studyWords[state.studyIndex];
      state.studyWords = kyExam.deck(words);
      const position = state.studyWords.findIndex(item => item.id === (undo ? word.id : previousWord?.id));
      if (position >= 0) state.studyIndex = position;
    } else if (changesDeck) {
      if (undo) state.studyWords.splice(index, 0, word);
      else state.studyWords.splice(index, 1);
    }
    if (undo || redo) state.studyIndex = index;
    if (kind === "favorite" && state.studyWords[index]) state.studyWords[index].is_favorite = value;
    state.studyIndex = Math.max(0, Math.min(state.studyIndex, state.studyWords.length - 1));
    if (undo || redo || changesDeck) state.cardChineseOverride = null;
    renderStudyView();
    await saveStudy();
  } else if (state.activeTab === "reader") {
    reading.syncWord(word, kind);
  } else if (state.activeTab === "relations") {
    if (personalLinks.active()) personalLinks.render();
    else if (changesDeck) await loadClusters(false);
    else await loadClusterDetail(state.activeClusterId);
  } else {
    await loadManageWords(false);
  }

  if (history !== state.history) return;
  if (kind === "deferred") {
    const text = value ? "已将「" + word.head_word + "」移入「暂不背」"
      : "已移回「" + word.head_word + "」" + (word.is_mastered ? "，仍为已标熟" : "");
    showToast(text, !undo);
    return;
  }
  const label = kind === "mastered" ? "标熟" : "收藏";
  const action = previous ? "取消" + label : label;
  if (undo) showToast(`已撤销${action}「${word.head_word}」`);
  else if (redo) showToast(`已重做${action}「${word.head_word}」`, true);
  else if (kind === "mastered" || state.activeTab === "reader") showToast(`已${action}「${word.head_word}」`, true);
  else document.getElementById("toast").classList.add("hidden");
}

function deferCurrent() {
  if (state.peek) return;
  const word = state.studyWords[state.studyIndex];
  if (word) return queueChange("deferred", word);
}

function markCurrentMastered() {
  if (state.peek) return;
  const word = state.studyWords[state.studyIndex];
  if (word) return queueChange("mastered", word);
}

function toggleCurrentFavorite() {
  const word = currentCard();
  if (word) return queueChange("favorite", word);
}

function closeMenus() {
  document.querySelectorAll(".menu-host > button").forEach(button => {
    button.setAttribute("aria-expanded", "false");
    byId(button.getAttribute("aria-controls")).classList.add("hidden");
  });
}

function updateControls() {
  const study = state.activeTab === "study";
  const relations = state.activeTab === "relations";
  const reader = state.activeTab === "reader";
  document.body.classList.toggle("reading-mode",reader);
  byId("view-reader").classList.toggle("hidden",!reader);
  const manage = !study && !relations && !reader;
  const labels = { favorite: "已收藏", mastered: "已标熟", deferred: "暂不背", all: "词库检索" };
  byId("library-button").textContent = labels[state.activeTab] || "我的词库";
  const notes = state.activeTab === "notes";
  byId("library-button").classList.toggle("active", manage && !notes);
  byId("view-manage").classList.toggle("notebook", notes);
  byId("search-input").placeholder = notes ? "搜索单词、释义或笔记" : "搜索单词或中文释义";
  renderRange();
  byId("filter-title").textContent = study ? "学习方式" : relations ? "关联学习" : "筛选词条";
  byId("filter-button").querySelector("span").textContent = study ? "筛选与排序" : "筛选";
  byId("study-controls").classList.toggle("hidden", !study);
  byId("relation-controls").classList.toggle("hidden", !relations);
  byId("relation-options").classList.toggle("hidden", !relations);
  byId("lookup").classList.toggle("hidden", !study && !reader);
  byId("lookup-panel").querySelector(".lookup-footer span").textContent = reader ? "Esc 返回阅读" : "Esc 返回背词";
  byId("manage-controls").classList.toggle("hidden", !manage);
  byId("relation-filter-group").classList.toggle("hidden", relations);
  byId("reshuffle").disabled = state.orderMode !== "random";
  byId("study-summary").textContent = [
    bookLabel(state.activeBook),
    state.orderMode === "random" ? "乱序" : "顺序",
    state.studyMode === "card" ? "卡片" : "速览",
  ].join("  ·  ");
  for (const [attr, value] of Object.entries({
    tab: state.activeTab, order: state.orderMode,
    mode: state.studyMode, "rel-filter": state.activeRelationFilter,
    "rel-type": state.relationType, "min-count": String(state.relationMinCount),
  })) {
    document.querySelectorAll("[data-" + attr + "]").forEach(button => {
      const active = button.getAttribute("data-" + attr) === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }
  const chips = byId("filter-chips");
  chips.replaceChildren();
  function chip(text, action) {
    const button = document.createElement("button");
    button.textContent = text + "  ×";
    button.title = "取消" + text;
    button.onclick = action;
    chips.appendChild(button);
  }
  if (state.activeLetter !== "ALL") {
    const letters = state.activeLetter.split(",");
    if (letters.length <= 6) {
      for (const letter of letters) chip("首字母 " + letter, () => switchLetter(letter));
    } else {
      chip("首字母 " + letters.join(" · "), () => switchLetter("ALL"));
    }
  }
  if (!relations && state.activeRelationFilter !== "ALL") {
    const label = { root: "同根词", syno: "近义词", confusable: "形近词" };
    chip(label[state.activeRelationFilter], () => switchRelationFilter("ALL"));
  }
  kyExam.sync(chip);
  chips.classList.toggle("hidden", !chips.childElementCount);
  byId("filter-button").classList.toggle("filtered", !!chips.childElementCount);
  personalLinks.controls();
}

function switchTab(tab) {
  closeMenus();
  return navigate(async () => {
    if (state.activeTab === tab && (tab !== "study" || studyReady)) return;
    if (state.activeTab === "reader") await reading.flush();
    clearTimeout(searchDebounce);
    resetHistory();
    studyReady = false;
    if (["notes","deferred"].includes(tab) || ["notes","deferred"].includes(state.activeTab)) {
      clearTimeout(searchDebounce);
      state.searchQuery = byId("search-input").value = "";
    }
    await showView({tab});
    await rememberView();
  });
}

async function showView(view, startup = false) {
  const {tab} = view, relations = tab === "relations";
  state.activeTab = tab;
  state.activeLetter = typeof view.letter === "string" && /^[A-Z](,[A-Z]){0,25}$/.test(view.letter) ? view.letter : "ALL";
  state.activeRelationFilter = ["root","syno","confusable"].includes(view.filter) ? view.filter : "ALL";
  main.scrollTop = 0;
  if (startup && relations) {
    if (view.links) personalLinks.restore(view.links);
    if (["root","syno","confusable"].includes(view.type)) state.relationType = view.type;
    if ([2,3].includes(view.min)) state.relationMinCount = view.min;
    if (Number.isSafeInteger(view.cluster)) state.activeClusterId = view.cluster;
  }
  updateControls();
  byId("view-relations").classList.toggle("hidden", !relations);
  byId("view-manage").classList.toggle("hidden", tab === "study" || tab === "reader" || relations);
  if (tab === "study") return loadStudyWords({resume: !startup || byId("toggle-resume").checked});
  syncCardSpeech();
  byId("view-study-card").classList.add("hidden");
  byId("view-study-list").classList.add("hidden");
  if (tab === "reader") return reading.enter(0, view.reader);
  if (relations) {
    if (personalLinks.active()) personalLinks.render();
    else {
      await loadClusters();
      if (startup) byId("cluster-list").querySelector(".active")?.scrollIntoView({block:"nearest"});
    }
    return;
  }
  if (startup && typeof view.search === "string") state.searchQuery = byId("search-input").value = view.search;
  state.manageListLimit = Number.isSafeInteger(view.limit) ? Math.max(100, view.limit) : 100;
  await loadManageWords(false);
  if (Number.isFinite(view.scroll)) main.scrollTop = view.scroll;
}

// Reflect rapid clicks immediately while the previous database query finishes.
let requestedRange = null;

function renderRange() {
  const { book, letter } = requestedRange || { book: state.activeBook, letter: state.activeLetter };
  const count = book.split(",").length;
  byId("book-button").textContent = count > 2 ? "已选 " + count + " 本" : bookLabel(book);
  byId("book-button").title = bookLabel(book);
  for (const [attr, selection] of Object.entries({ book, letter })) {
    const selected = selection.split(",");
    document.querySelectorAll("[data-" + attr + "]").forEach(button => {
      const active = selected.includes(button.dataset[attr]);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }
}

function toggleRange(attr, item) {
  const next = { ...(requestedRange || { book: state.activeBook, letter: state.activeLetter }) };
  next[attr] = toggleSelection(next[attr], item, attr === "book" ? Object.keys(BOOK_LABELS) : INITIALS);
  requestedRange = next;
  renderRange();
  return navigate(async () => {
    if (requestedRange !== next) return;
    try {
      const bookChanged = state.activeBook !== next.book;
      if (!bookChanged && state.activeLetter === next.letter) return;
      resetHistory();
      studyReady = false;
      state.activeBook = next.book;
      state.activeLetter = next.letter;
      if (bookChanged) await refreshStats();
      if (state.activeTab === "study") {
        const options = bookChanged ? { letter: next.letter, relation: state.activeRelationFilter } : studyContext();
        await loadStudyWords(options);
      } else {
        updateControls();
        if (state.activeTab === "relations") await loadClusters();
        else await loadManageWords();
      }
    } finally {
      if (requestedRange === next) requestedRange = null;
      renderRange();
    }
  });
}

function filterWords(changes) {
  return navigate(async () => {
    const next = { ...studyContext(), ...changes };
    if (state.activeTab === "study") {
      if (!next.shuffle && next.order === state.orderMode && next.letter === state.activeLetter &&
          next.relation === state.activeRelationFilter) return;
      resetHistory();
      await loadStudyWords(next);
      if (next.shuffle) showToast("当前词库已重新洗牌");
    } else {
      resetHistory();
      state.activeLetter = next.letter;
      state.activeRelationFilter = next.relation;
      updateControls();
      if (state.activeTab === "relations") await loadClusters();
      else await loadManageWords();
    }
  });
}

const switchLetter = letter => toggleRange("letter", letter);
const switchRelationFilter = relation => filterWords({ relation });

function bindMenus() {
  document.querySelectorAll(".menu-host > button").forEach(button => {
    button.onclick = () => {
      const open = button.getAttribute("aria-expanded") === "true";
      closeMenus();
      if (!open) {
        button.setAttribute("aria-expanded", "true");
        byId(button.getAttribute("aria-controls")).classList.remove("hidden");
      }
    };
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".menu-host")) closeMenus();
    if (e.target.type === "checkbox" && !e.target.matches(":focus-visible")) e.target.blur();
  });
  byId("done-filter").onclick = closeMenus;
  byId("reset-filter").onclick = () => {
    if(state.activeTab==="study" && kyExam.active())return kyExam.change("all",true);
    if (state.activeTab === "relations") {
      state.relationType = "root";
      state.relationMinCount = 3;
      state.relationHideCompleted = false;
      byId("toggle-hide-completed").checked = false;
    }
    filterWords({ letter: "ALL", relation: "ALL" });
  };
  byId("reshuffle").onclick = () => filterWords({ order: "random", shuffle: true });
  document.querySelectorAll("[data-order]").forEach(button => {
    button.onclick = () => kyExam.mode()==="priority" ? kyExam.change("all",false,button.dataset.order) : filterWords({ order: button.dataset.order });
  });
  document.querySelectorAll("[data-mode]").forEach(button => {
    button.onclick = () => navigate(async () => {
      if (state.studyMode === button.dataset.mode) return;
      state.peek = null;
      state.studyMode = button.dataset.mode;
      state.cardChineseOverride = null;
      renderStudyView();
      main.scrollTop = state.studyMode === "list" ? listScroll : 0;
      await saveStudy();
    });
  });
  main.addEventListener("scroll", () => {
    if (state.studyMode === "list") scheduleSave();
  }, { passive: true });
  for (const [id, setting] of [["toggle-resume", "resume_study"], ["toggle-hints", "show_hints"]]) {
    byId(id).onchange = async e => {
      if (id === "toggle-hints") document.querySelector(".shortcut-bar").classList.toggle("hidden", !e.target.checked);
      try {
        await api().update_setting(setting, e.target.checked ? "1" : "0");
        if (id === "toggle-resume") await rememberView();
      } catch {
        showToast("设置未能保存，请检查数据库写入权限");
      }
    };
  }
  for (const id of ["chinese", "auto-speak"]) {
    const control = byId("toggle-" + id);
    const card = byId("card-" + id);
    card.onchange = () => {
      control.checked = card.checked;
      control.dispatchEvent(new Event("change"));
    };
    control.addEventListener("change", () => { card.checked = control.checked; });
  }
}

function renderAlphaPills() {
  const container = document.getElementById("alpha-pills");
  const letters = ["ALL", ...INITIALS];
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
  document.querySelectorAll(".nav-tab[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll(".book-pill").forEach((btn) => {
    btn.addEventListener("click", () => toggleRange("book", btn.dataset.book));
  });

  bindMenus();

  document.getElementById("toggle-auto-speak").addEventListener("change", async (e) => {
    const toggle = e.target;
    state.autoSpeak = toggle.checked;
    if (state.activeTab === "reader") reading.syncPreferences("auto-speak");
    else syncCardSpeech();
    toggle.disabled = byId("card-auto-speak").disabled = true;
    try {
      await api().update_setting("auto_speak", state.autoSpeak ? "1" : "0");
    } catch {
      showToast("自动发音设置未能保存，本次使用仍然有效");
    } finally {
      toggle.disabled = byId("card-auto-speak").disabled = false;
    }
  });

  document.getElementById("toggle-chinese").addEventListener("change", async (e) => {
    state.showChinese = e.target.checked;
    state.cardChineseOverride = null;
    if (state.activeTab === "reader") reading.syncPreferences("chinese");
    await api().update_setting("show_chinese", state.showChinese ? "1" : "0");
    if (state.activeTab === "reader") return;
    if (state.activeTab === "study") {
      renderStudyView();
    } else if (state.activeTab === "relations") {
      if (personalLinks.active()) personalLinks.render();
      else renderClusterDetail();
    } else {
      renderManageView();
    }
  });

  document.querySelectorAll("[data-rel-type]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.relationType = btn.dataset.relType;
      updateControls();
      state.activeClusterId = null;
      await loadClusters();
    });
  });

  document.querySelectorAll("[data-min-count]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.relationMinCount = Number(btn.dataset.minCount);
      updateControls();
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

  byId("toggle-cluster-books").addEventListener("change", e => {
    state.relationSelectedOnly = e.target.checked;
    renderClusterDetail();
  });

  let relSearchDebounce = null;
  document.getElementById("relation-search-input").addEventListener("input", (e) => {
    state.relationQuery = e.target.value;
    clearTimeout(relSearchDebounce);
    relSearchDebounce = setTimeout(loadClusters, 180);
  });

  byId("toggle-floating").addEventListener("change", async (e) => {
    const toggle = e.target;
    const desired = toggle.checked;
    toggle.disabled = true;
    try {
      const res = await api().set_floating(desired);
      toggle.checked = res.enabled;
      showToast(res.error || (!res.ok ? "悬浮窗设置失败" :
        res.enabled ? "已开启悬浮窗，右键单击悬浮窗可退出软件" : "已关闭悬浮窗"));
    } catch {
      toggle.checked = !desired;
      showToast("悬浮窗设置失败");
    } finally {
      byId("floating-help").hidden = !toggle.checked;
      toggle.disabled = false;
    }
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

  document.getElementById("meaning-panel").addEventListener("click", e => {
    if (e.target.closest("#card-usage, .gloss-tools")) return;
    if (!state.showChinese || e.target.closest("#meaning-mask")) toggleCardChinese();
  });

  document.getElementById("btn-prev").addEventListener("click", () => stepCard(-1));
  document.getElementById("btn-next").addEventListener("click", () => stepCard(1));
  byId("btn-defer").onclick = deferCurrent;
  byId("btn-go-deferred").onclick = () => switchTab("deferred");
  document.getElementById("btn-master").addEventListener("click", markCurrentMastered);
  document.getElementById("btn-favorite").addEventListener("click", toggleCurrentFavorite);
  document.getElementById("btn-speak").addEventListener("click", () => {
    const w = currentCard();
    if (w) speakWord(w.head_word);
  });

  document.getElementById("btn-go-mastered").addEventListener("click", () => {
    switchTab("mastered");
  });

  document.getElementById("btn-load-more-study").addEventListener("click", () => {
    state.studyListLimit += 80;
    renderStudyList();
    scheduleSave();
  });

  document.getElementById("btn-load-more-manage").addEventListener("click", () => {
    state.manageListLimit += 100;
    renderManageView();
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(loadManageWords, 180);
  });

  document.getElementById("toast-undo").addEventListener("click", () => queueChange("undo"));
}

async function initApp() {
  if (window.__wordbookInited) return;
  window.__wordbookInited = true;

  bindEvents();

  const boot = await api().get_bootstrap_state();
  kyExam.init(boot.settings);
  quietStart = Boolean(boot.quiet_start);
  byId("toggle-floating").checked = Boolean(boot.floating_enabled);
  byId("floating-help").hidden = !boot.floating_enabled;
  const dictionary = bindDictionary();
  bindShortcuts(boot.settings.shortcuts, dictionary);
  reading.initCompletion(boot.settings);
  formStars.init(boot.settings);
  await wordNotes.init(boot.word_notes);
  indexCardRelations(boot.card_relations);
  for (const button of document.querySelectorAll("#book-pills [data-book]")) {
    const code = button.dataset.book;
    const total = boot.book_stats[code]?.total || 0;
    button.classList.toggle("hidden", !total && code !== "ALL");
    const count = document.createElement("span");
    count.className = "book-count";
    count.textContent = total.toLocaleString("zh-CN");
    button.append(count);
  }
  await glossUI.init();
  await personalLinks.init(dictionary.jumpLinked);
  state.showChinese = boot.settings.show_chinese !== "0";
  state.autoSpeak = boot.settings.auto_speak === "1";
  // Keep supported books from older multi-book preferences.
  byId("toggle-resume").checked = boot.settings.resume_study !== "0";
  const view = previousView(boot.settings);
  const lastBook = boot.settings.last_book || "ALL";
  const range = typeof view.book === "string" ? view.book : lastBook;
  state.activeBook = range.split(",").filter(code => Object.hasOwn(BOOK_LABELS, code)).join(",") || "ALL";

  document.getElementById("toggle-chinese").checked = state.showChinese;
  document.getElementById("toggle-auto-speak").checked = state.autoSpeak;
  document.getElementById("toggle-autostart").checked = Boolean(boot.autostart_enabled);

  byId("card-chinese").checked = state.showChinese;
  byId("card-auto-speak").checked = state.autoSpeak;
  byId("toggle-hints").checked = boot.settings.show_hints !== "0";
  document.querySelector(".shortcut-bar").classList.toggle("hidden", !byId("toggle-hints").checked);
  if (state.activeBook === lastBook) updateStatsUI(boot.stats);
  else await refreshStats();
  navigation = showView(view, true).catch(async error => {
    if (view.tab === "study") throw error;
    console.warn("Could not restore the last page", error);
    await showView({tab:"study"}, true);
    showToast("上次页面无法打开，已回到背单词");
  });
  await navigation;
  viewReady = true;
  quietStart = false;
}

window.addEventListener("pywebviewready", initApp);
if (window.pywebview && window.pywebview.api) {
  initApp();
}
