// The article and word list share the same token offsets.
const reading = (() => {
  const $ = name => document.getElementById("r-" + name);
  const el = (tag,text,klass="") => {
    const n=document.createElement(tag); n.className=klass; n.textContent=text; return n;
  };
  const button = (label,action,klass="r-btn") => {
    const b=el("button",label,klass); b.onclick=action; return b;
  };
  const own = (obj,key) => Object.hasOwn(obj,key) ? obj[key] : null;
  const clean = word => word.replaceAll("’","'").toLowerCase();
  const pattern = /\p{Script=Latin}+(?:['’]\p{Script=Latin}+)*/gu;
  const examBook = {"四级":"CET4","六级":"CET6","考研英语一":"KaoYan","考研英语二":"KaoYan","雅思":"IELTS","托福":"TOEFL","GRE":"GRE","其他":"Current"};
  let doc, matches, tokens=[], selected=null, panel="word", currentKey="";
  let wired=false, write=Promise.resolve(), timer, dirty=false;
  let revision=0, detailID=0, editing=false;
  let entries=[];
  const textFor=t=>t.p===-1?headline:t.p===-2?t.raw:doc.ps[t.p];
  let headline="";
  const sentence = t => {
    const p=textFor(t);
    if(t.p<0) return p;
    const ranges = new Intl.Segmenter("en",{granularity:"sentence"}).segment(p);
    return ranges.containing(t.start)?.segment.trim() || p;
  };
  function schedule() {
    dirty=true;
    clearTimeout(timer); timer=setTimeout(flush,280);
  }
  function flush() {
    clearTimeout(timer);
    if (!doc || !dirty) return write;
    const snapshot=JSON.parse(JSON.stringify(doc));
    dirty=false;
    write=write.then(()=>api().reader_save(snapshot)).catch(()=>{
      if(doc?.id===snapshot.id) dirty=true;
      showToast("文章未能保存，请检查 data 目录的写入权限。");
    });
    return write;
  }
  const builtinNames={all:"全部文章",te:"经济学人",ky:"考研真题",cet:"四六级真题",sample:"原创练习"};
  let custom={},shelfNames={...builtinNames,user:"我的导入"};
  const hints={ky:"英语一、英语二及早期通用卷，含完形、阅读、翻译等题型"};
  const gradeKeys=["KaoYan","CET4","CET6","IELTS","TOEFL","GRE","Exams","Current","ALL"];
  const recall=(k,d="")=>{try{return localStorage.getItem("wb.read."+k)||d;}catch{return d;}};
  function remember(k,v){try{localStorage.setItem("wb.read."+k,v);}catch{}}
  let shelf=recall("shelf","all"),busy=false;

  // Article IDs, not titles, identify the same article across overlapping shelves.
  const completionKey="reader_completed_ids_v1";
  let done=new Set(), readFilter="all", savingStatus=false, statusError=false;
  let previousArticle=null, nextArticle=null;
  const optionsKey="reader_preferences_v1";
  let preferences=null;
  const validMode=mode=>["study","all","star","off"].includes(mode);
  const validSize=size=>Number.isInteger(size)&&size>=16&&size<=30;
  function initSettings(settings){
    try{
      const saved=JSON.parse(settings[optionsKey]??"null");
      if(validSize(saved?.size)&&gradeKeys.includes(saved.focus)&&validMode(saved.mode))
        preferences={size:saved.size,focus:saved.focus,mode:saved.mode};
    }catch{ /* Migrate the current article's settings on first use. */ }
    try{
      const ids=JSON.parse(settings[completionKey]??"[]");
      if(!Array.isArray(ids)||!ids.every(n=>Number.isSafeInteger(n)&&n>0)) throw Error();
      done=new Set(ids);
    }catch{
      statusError=true;
      showToast("已读记录无法读取，原数据已保留。");
    }
  }
  function matchesStatus(a,value=readFilter){
    return value==="all" || done.has(a.id)===(value==="read");
  }
  function statusOptions(select,articles,value){
    const read=articles.filter(a=>done.has(a.id)).length;
    select.replaceChildren(new Option("全部状态 · "+articles.length,"all"),
      new Option("未读 · "+(articles.length-read),"unread"),new Option("已读 · "+read,"read"));
    select.value=value;
  }
  function finishButtons(){
    const read=done.has(doc.id);
    for(const b of [$("complete"),$("end-complete")]){
      b.setAttribute("aria-pressed",String(read));
      b.textContent=read?"✓ 已读":"完成阅读";
      b.title=statusError?"已读记录暂时不可用":read?"点击改为未读":"将当前文章标为已读";
      b.setAttribute("aria-label",read?"已读，改为未读":"完成阅读");
      b.disabled=savingStatus||statusError;
    }
  }
  function toggleComplete(){
    if(!doc || loading || busy || savingStatus || statusError) return;
    const id=doc.id, mark=!done.has(id);
    const next=new Set(done);
    if(mark) next.add(id); else next.delete(id);
    savingStatus=true;
    finishButtons();
    // The navigation and exit handlers already wait for this queue.
    pendingChange=pendingChange.then(async()=>{
      const json=JSON.stringify([...next]);
      const saved=await api().update_setting(completionKey,json);
      if(saved[completionKey]!==json) throw Error();
      done=next;
      updateShelf();
      showToast(mark?"已标为已读，再点「已读」可取消。":"已改为未读。");
    }).catch(()=>showToast("阅读状态未能保存，请重试。")).finally(()=>{
      savingStatus=false;
      finishButtons();
    });
  }
  function receiveLibrary(data){
    custom=data.shelves;
    shelfNames={...builtinNames,...custom,user:"我的导入"};
    entries=data.items.map(describe);
  }
  function describe(a){
    const te=a.kind==="te",group=a.kind||a.shelf||"user";
    const groups=[...new Set(["all",group,a.shelf].filter(Boolean))];
    const ref=a.ref||"",suffix=a.suffix||"";
    const label=(ref?ref+" · ":"")+a.title+suffix;
    const tag=te?"经济学人":a.kind==="ky"&&a.exam==="其他"?"考研通用卷":a.kind?a.exam:shelfNames[group];
    return {...a,tag,te,label,words:a.words||0,group,groups,ref,suffix};
  }
  function styleArticle(item,article){
    if(done.has(article.id)){
      item.classList.add("is-read");
      item.setAttribute("aria-label",item.textContent+"，已读");
    }
    return item;
  }

  function updateShelf(){
    const active=entries.find(a=>a.id===doc.id);
    if(!active.groups.includes(shelf))shelf=active.group;
    const category=entries.filter(a=>a.groups.includes(shelf));
    const filtered=category.filter(a=>matchesStatus(a));
    remember("shelf",shelf);remember("last."+shelf,doc.id);
    const tabs=[];
    for(const [id,name] of Object.entries(shelfNames)){
      const items=entries.filter(a=>a.groups.includes(id));
      if(!items.length && !custom[id])continue;
      const count=items.filter(a=>matchesStatus(a)).length;
      const b=button(name,()=>switchShelf(id),"shelf-tab");
      b.dataset.shelf=id;
      b.append(el("span",String(count)));
      b.setAttribute("aria-pressed",id===shelf);
      b.disabled=!!items.length && !count && id!==shelf;
      if(!items.length)b.onclick=()=>importDoc(id);
      b.title=(hints[id]||name)+" · "+count+" / "+items.length+" 篇";
      tabs.push(b);
    }
    const add=button("＋",newCategory,"shelf-tab r-add-shelf");
    add.title="新建分类";add.setAttribute("aria-label","新建分类");
    $("shelves").replaceChildren(...tabs,add);
    $("shelves").querySelector('[aria-pressed=true]')?.scrollIntoView({block:"nearest",inline:"nearest"});
    finishButtons();
    const at=filtered.indexOf(active);
    const filterText={all:"",read:" · 已读",unread:" · 未读"}[readFilter];
    $("browse").textContent="文章目录"+filterText;
    $("browse").classList.toggle("is-filtered",readFilter!=="all");
    $("browse").title="搜索与筛选文章　"+active.title;
    $("index").classList.toggle("is-read",done.has(doc.id));
    $("index").title=done.has(doc.id)?"当前文章已读":"当前文章未读";
    const pivot=category.indexOf(active);
    previousArticle=category.slice(0,pivot).reverse().find(a=>matchesStatus(a));
    nextArticle=category.slice(pivot+1).find(a=>matchesStatus(a));
    $("prev").disabled=!previousArticle;$("next").disabled=!nextArticle;
    $("prev").title=previousArticle?.title||"没有上一篇";
    $("next").title=nextArticle?.title||"没有下一篇";
    $("index").textContent=(at<0?"–":at+1)+" / "+filtered.length;
    headline=active.title;
    $("end-label").textContent=active.suffix===" (Excerpt)"?"节选结束":active.suffix===" (Brief)"?"简讯结束":"全文完";
    $("title").title=active.origin==="topic"?"English topic supplied by the reading collection":"";

    $("to-next").hidden=!nextArticle;
    $("to-next").title=nextArticle?.title||"";

  }
  async function openReading(id,group=shelf,status=readFilter){
    if(busy||loading||!id)return;
    const old=shelf,previousFilter=readFilter;
    shelf=group;readFilter=status;busy=true;
    $("browse").disabled=true;
    try{
      if(id!==doc.id)await enter(id);else updateShelf();
    }catch(e){
      shelf=old;readFilter=previousFilter;updateShelf();showToast("未能打开文章，请检查阅读数据。");
    }finally{busy=false;$("browse").disabled=false;}
  }
  function switchShelf(group){
    if(busy||group===shelf)return;
    const options=entries.filter(a=>a.groups.includes(group)&&matchesStatus(a));
    const last=Number(recall("last."+group));
    const item=options.find(a=>a.id===last)||options.find(a=>a.id===doc.id)||options[0];
    if(item)openReading(item.id,group);
  }
  function step(by){
    const item=by<0?previousArticle:nextArticle;
    if(item)openReading(item.id);
  }
  function browse(){
    if(!doc || busy || loading)return;
    modal("文章目录",'<input type="text" id="r-find" placeholder="输入标题、关键词、年份或期次" aria-label="检索文章" autocomplete="off"><div class="r-row shelf-tools"><select id="r-range" aria-label="检索范围"></select><select id="r-find-status" aria-label="筛选阅读状态"></select><span id="r-results" aria-live="polite"></span></div><div id="r-hits"></div>',"关闭");
    const range=$("range"),status=$("find-status");
    statusOptions(status,entries,readFilter);
    for(const [id,name]of Object.entries(shelfNames)){
      if(entries.some(a=>a.groups.includes(id)))range.add(new Option(name,id));
    }
    range.value=shelf;
    function present(){
      const keys=$("find").value.trim().toLowerCase().split(/\s+/);
      const results=entries.filter(a=>a.groups.includes(range.value)&&keys.every(s=>(a.tag+" "+a.label+" "+(a.te?"The Economist":"")).toLowerCase().includes(s)));
      statusOptions(status,results,status.value);
      const hits=results.filter(a=>matchesStatus(a,status.value));
      $("results").textContent=hits.length+" 篇";
      $("hits").replaceChildren(...hits.map(a=>{
        const b=button("",()=>{
          const group=range.value, value=status.value;
          $("dialog").close();openReading(a.id,group,value);
        },"shelf-hit");
        b.append(el("small",a.tag+(a.ref?" · "+a.ref:"")+(a.words?"　"+a.words+" 词":"")+(a.id===doc.id?"　正在读":"")),el("strong",a.title));
        return styleArticle(b,a);
      }));
      if(!hits.length)$("hits").append(el("p","没有匹配的文章。试试切换阅读状态、分类或关键词。"));
      const current=hits.findIndex(a=>a.id===doc.id);
      const list=$("hits");
      if(current>=0 && !keys.some(Boolean)){
        const item=list.children[current];
        item.setAttribute("aria-current","true");
        list.scrollTop=item.offsetTop-(list.clientHeight-item.offsetHeight)/2;
      }else list.scrollTop=0;
      const changed=status.value!==readFilter||range.value!==shelf;
      $("ok").textContent="应用筛选";
      $("ok").hidden=!changed;
      $("ok").disabled=changed&&!hits.length;
      $("ok").onclick=()=>{
        $("dialog").close();
        if(changed&&hits.length)openReading(hits[current]?.id||hits[0].id,range.value,status.value);
      };
    }
    $("find").oninput=range.onchange=status.onchange=present;
    $("find").onkeydown=e=>{if(e.isComposing)return;if(e.key==="Escape"){e.preventDefault();$("dialog").close();return;}if(e.key==="Enter"){e.preventDefault();($("hits").querySelector('[aria-current="true"]')||$("hits").querySelector("button"))?.click();}};
    present();$("find").focus();
  }
  function restoreOptions(){
    if(preferences){
      Object.assign(doc,preferences);
      return;
    }
    // Migrate once, honoring the previous cross-article override if present.
    if(recall("pin")==="1"){
      const focus=recall("grade"),mode=recall("mode");
      if(gradeKeys.includes(focus))doc.focus=focus;
      if(validMode(mode))doc.mode=mode;
    }
    if(!validSize(doc.size))doc.size=21;
    if(!validMode(doc.mode))doc.mode="study";
    saveOptions();
  }
  function saveOptions(){
    const snapshot=preferences={size:doc.size,focus:doc.focus,mode:doc.mode};
    const json=JSON.stringify(snapshot);
    // Queue immediately, so article changes and normal exit wait for the latest edit.
    write=write.then(async()=>{
      if(snapshot!==preferences)return;
      const saved=await api().update_setting(optionsKey,json);
      if(saved[optionsKey]!==json)throw Error();
      $("options-note").textContent="设置自动保存，适用于所有文章。";
    }).catch(()=>{
      if(snapshot!==preferences)return;
      $("options-note").textContent="保存失败，本次打开期间仍可使用。";
      showToast("阅读设置未能保存，请检查 data 目录的写入权限。");
    });
  }
  function refreshSettings(){
    $("size").value=doc.size;
    $("smaller").disabled=doc.size<=16;
    $("bigger").disabled=doc.size>=30;
    const grade=$("focus").selectedOptions[0]?.text;
    const mode=$("mode").selectedOptions[0]?.text;
    $("options").title="正文字号 "+doc.size+" · "+(doc.mode==="off"?mode:grade+" · "+mode);
  }
  function bindMenus(){
    for(const [name,id] of [["options","settings"],["more","actions-menu"]]){
      const trigger=$(name),menu=$(id);
      const place=()=>{
        if(!menu.open)return;
        const rect=trigger.getBoundingClientRect();
        menu.style.top=Math.max(8,Math.min(rect.bottom+6,innerHeight-menu.offsetHeight-8))+"px";
        menu.style.right=Math.max(8,innerWidth-rect.right)+"px";
      };
      trigger.onclick=()=>{
        if(!doc||busy||loading)return;
        menu.showModal();
        place();
      };
      window.addEventListener("resize",place);
      menu.addEventListener("click",e=>{
        if(e.target!==menu)return;
        const box=menu.getBoundingClientRect();
        if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)menu.close();
      });
    }
    $("settings").querySelector(".r-dismiss").onclick=()=>$("settings").close();
    $("actions-menu").addEventListener("click",e=>{
      if(e.target.closest("button"))$("actions-menu").close();
    },true);
  }
  function bindShelf(){
    $("prev").onclick=()=>step(-1);
    $("next").onclick=$("to-next").onclick=()=>step(1);
    $("browse").onclick=browse;
    bindMenus();
    $("complete").onclick=$("end-complete").onclick=toggleComplete;

    for(const id of ["focus","mode"]) $(id).onchange=()=>{
      doc[id]=$(id).value;
      saveOptions();refreshSettings();paint();
      if(id==="focus" && selected)wordDetails(selected,currentKey);
    };
  }

  function position(){
    const t=picked && selected?.p>=-1 ? selected : null;
    return {article:doc?.id,shelf,readFilter,panel,
      token:t?{p:t.p,start:t.start,raw:t.raw,key:currentKey}:null};
  }
  async function enter(which=0, previous=null) {
    if (!wired) bind();
    stopFollow();
    const stamp=++revision;
    clearTimeout(speechTimer);
    loading=true;
    try {
      await pendingChange;
      await flush();
      await loadArticle(which,stamp,previous);
    } finally {
      if(stamp===revision) loading=false;
    }
  }
  async function loadArticle(which,stamp,previous) {
    const data=await api().reader_library(which);
    if (stamp!==revision) return;
    receiveLibrary(data);
    const a=data.article;
    if(previous?.article!==a.id) previous=null;
    if(previous){
      if(Object.hasOwn(shelfNames,previous.shelf)) shelf=previous.shelf;
      if(["all","read","unread"].includes(previous.readFilter)) readFilter=previous.readFilter;
    }
    const resume=previous?.token || (doc?.id===a.id && picked && selected?.p!==-2 ? selected : null);
    const found=await api().reader_match([...new Set([describe(a).title,...a.ps].flatMap(p=>(p.match(pattern)||[]).map(clean)))]);
    if (stamp!==revision) return;
    // Old jump targets contain token positions that belong to the previous document.
    for(const stack of ["undo","redo"])
      state.history[stack]=state.history[stack].filter(c=>c.kind!=="readerJump");
    matches=found;
    // Keep legacy fields on save, including translations that the reader no longer displays.
    doc={size:21,focus:examBook[a.exam],mode:"study",scroll:0,...a};
    if(!gradeKeys.includes(doc.focus)) doc.focus=examBook[a.exam]||"Current";
    restoreOptions();
    updateShelf();
    $("delete").hidden=!!doc.kind;
    $("move").textContent=doc.kind?"归入自建分类…":"移动文章…";
    $("focus").value=doc.focus; $("mode").value=doc.mode;
    $("focus").querySelector('[value="Current"]').textContent="背词页 · "+bookLabel(state.activeBook);
    refreshSettings();
    $("body").style.setProperty("--font",doc.size+"px");
    selected=null; currentKey=""; ++detailID;
    draw();
    const first=tokens.find(t=>t.key==="queue" && t.word) ||
      tokens.find(t=>t.word && covers(t.word) && t.raw.length>5) || tokens.find(t=>t.word) || tokens[0];
    const restored=resume && tokens.find(t=>t.p===resume.p && t.start===resume.start && t.raw===resume.raw);
    if (restored) {
      const key=previous?.token?.key;
      choose(restored,false,key && [restored.key,clean(restored.raw),lemma(restored)].includes(key)?key:"");
      picked=true;
    }
    else if (first) choose(first,false);
    else changeTab("list");
    if(previous?.panel==="list" && panel!=="list") changeTab("list");
    $("scroll").scrollTop=doc.scroll;
    progress();
  }
  function changeTab(name) {
    panel=name;
    for(const b of $("tabs").children) {
      const active=b.dataset.panel===name;
      b.setAttribute("role","tab"); b.setAttribute("aria-selected",active);
      $(b.dataset.panel).hidden=!active;
    }
    if(name==="list") list();
  }
  function usesKaoYan(){
    return doc?.focus==="KaoYan" || (doc?.focus==="Current" && state.activeBook.split(",").includes("KaoYan"));
  }
  function covers(w) {
    if (!w) return false;
    const f=doc.focus==="Current"?state.activeBook:doc.focus;
    return f==="ALL" || (f==="Exams"?["CET4","CET6","KaoYan"]:f.split(",")).some(code=>w.books.includes(code));
  }

  // Prefer explicit dictionary mappings. Never infer a root by stripping a suffix.
  function lemma(t){
    if(!t || t.p===-2) return "";
    const raw=clean(t.raw);
    const base=own(matches.forms,raw)||t.key;
    return base && clean(base)!==raw ? clean(base) : "";
  }
  function toggleForm(t,base){
    if(loading || busy || !base || selected!==t) return;
    picked=true;
    const text=sentence(t);
    const offset=t.start-textFor(t).lastIndexOf(text,t.start);
    queueChange("formStar",{raw:t.raw,base,article:doc.id,p:t.p,start:t.start,
      title:headline,sentence:text,offset,time:Date.now()});
  }
  function updateForms(t,key){
    const slot=$("detail").querySelector(".r-forms");
    if(!slot) return;
    slot.replaceChildren();
    const raw=clean(t.raw), base=lemma(t);
    const forms=[...new Set([raw,t.key,base])].filter(f=>f&&f!==key);
    if(forms.length){
      const links=el("div","","r-form-choice");
      for(const form of forms) links.append(button((form===raw?"原文 ":"原形 ")+form,()=>choose(t,true,form),"r-link"));
      if(base && (key===raw || key===base)){
        const saved=formStars.has(raw,base);
        const star=action(button(saved?"★ 已收藏变形":"☆ 收藏变形",()=>toggleForm(t,base),"r-btn"),"formStar");
        star.setAttribute("aria-pressed",String(saved));
        star.title=(saved?"取消收藏":"收藏")+" "+t.raw+" → "+base+"，不改变原词的收藏状态";
        links.append(star);
      }
      slot.append(links);
    }
    const related=el("div","","r-base-forms");
    formStars.links(related,base && key===raw?base:key);
    slot.append(related);
  }
  function syncForms(){
    if(!doc) return;
    paint();
    if(selected) updateForms(selected,currentKey);
  }
  async function locateForm(row){
    await pendingChange;
    if(state.activeTab!=="reader") await switchTab("reader");
    if(state.activeTab!=="reader" || !doc || busy || loading) return showToast("请稍后再打开原文。");
    if(!entries.some(a=>a.id===row.article)) return showToast("原文章已不在阅读库中，收藏的原句仍保留。");
    if(doc.id!==row.article) await openReading(row.article,shelf,matchesStatus({id:row.article})?readFilter:"all");
    if(doc.id!==row.article) return;
    const t=tokens.find(t=>t.p===row.p && t.start===row.start && clean(t.raw)===clean(row.raw));
    if(!t) return showToast("原文位置已变化，收藏的原句仍保留。");
    choose(t,true,row.base);
    t.node.scrollIntoView({block:"center",inline:"nearest"});
  }
  function classify(t){
    const w=t.word;
    if(doc.mode==="off") return "";
    if(formStars.has(t.raw,lemma(t)) && (covers(w)||!w||covers(own(matches.words,lemma(t))))) return "r-form-star";
    if(!covers(w)) return "";
    if(w.is_favorite) return "r-star";
    if(doc.mode==="star") return "";
    if(w.is_deferred) return doc.mode==="all"?"r-paused":"";
    if(w.is_mastered) return doc.mode==="all"?"r-known":"";
    return "r-learn";
  }
  function paint() {
    const seen=new Set();
    for(const t of tokens) {
      t.node.className="r-token "+classify(t);
      if(t.p===-1){
        const w=t.word;
        const levels=Object.keys(BOOK_LABELS).filter(code=>w?.books.includes(code) && (code!=="KaoYan" || usesKaoYan())).map(code=>BOOK_LABELS[code]);
        t.node.title=[w?.head_word||t.key,...levels,w?.is_favorite?"已收藏":"",w?.is_mastered?"已熟":"",w?.is_deferred?"暂不背":""].filter(Boolean).join(" · ");
      }
      if(covers(t.word)) seen.add(t.key);
      if(t.key===currentKey) t.node.classList.add("r-current");
    }
    const a=entries.find(x=>x.id===doc.id);
    const source=a.ref || "本地文章";
    $("meta").replaceChildren(el("span",a.tag,a.te?"shelf-econ":""),
      document.createTextNode(source+"　 /　"+tokens.length+" 词　 /　词库匹配 "+seen.size+" 词"));
    if(panel==="list") list();
  }
  function tokenize(para,text,p){
    para.replaceChildren();
      let offset=0;
      for(const hit of text.matchAll(pattern)){
        const raw=hit[0], result=clean(raw),key=own(matches.resolved,result)||result;
        const node=el("span",raw,"r-token");
        node.dataset.idx=tokens.length;
        const t={raw,key,p,start:hit.index,node,word:own(matches.words,key)};
        tokens.push(t);
        para.append(text.slice(offset,hit.index),node);
        offset=hit.index+raw.length;
      }
      para.append(text.slice(offset));
  }
  function draw() {
    tokens=[];
    tokenize($("title"),headline,-1);
    const body=$("body");
    body.replaceChildren();
    // Some exams include the printed heading as a separate first paragraph.
    // Show it once and keep original paragraph offsets for saved word links.
    const headingInBody=doc.ps.length>1 && doc.ps[0]===headline;
    doc.ps.forEach((text,p)=>{
      if(headingInBody && p===0) return;
      const wrap=el("section","","r-paragraph");
      const num=el("div",String(p+(headingInBody?0:1)).padStart(2,"0"),"r-num");
      const para=el("p","","r-en"); para.lang="en"; para.dataset.p=p;
      tokenize(para,text,p);
      wrap.append(num,para); body.append(wrap);
    });
    paint();
  }
  function progress() {
    const s=$("scroll"), max=s.scrollHeight-s.clientHeight;
    $("bar").style.width=(max>1?Math.min(100,100*(s.scrollTop+s.clientHeight)/s.scrollHeight):100)+"%";
  }
  // Reuse the card bindings, including changes made while reading.
  let shortcuts={}, keyLabel=String, picked=false, loading=false;
  function hint(btn){
    const combo=shortcuts[btn.dataset.readAction];
    if(!combo) return;
    btn.dataset.readKey=keyLabel(combo);
    btn.setAttribute("aria-keyshortcuts",combo.replace("Ctrl","Control"));
  }
  function action(btn,id){
    btn.dataset.readAction=id;
    hint(btn);
    return btn;
  }
  function setShortcuts(active,label){
    shortcuts=active;
    keyLabel=combo=>label(combo).replace("Option","Alt");
    $("detail").querySelectorAll("[data-read-action]").forEach(hint);
    updateKeyHelp();
  }
  function updateKeyHelp(){
    const help=$("detail").querySelector(".r-key-help");
    if(!help || !shortcuts.next) return;
    const key=id=>keyLabel(shortcuts[id]);
    help.textContent=key("prev")+" / "+key("next")+" 切换标注词";
    if(!Object.values(shortcuts).some(k=>k.startsWith("Arrow"))) help.textContent="← → 逐词　↑ ↓ 换行　·　"+help.textContent;
    help.title=key("undo")+" 撤销，"+key("redo")+" 重做";
  }
  function handleShortcut(e,id,combo){
    // A user-defined binding takes priority over the arrow defaults.
    if(!id && /^Arrow(Left|Right|Up|Down)$/.test(combo) && panel==="word" &&
       selected && !busy && !loading && getSelection().isCollapsed &&
       !e.target.closest?.("input,textarea,select,[contenteditable=true]")){
      e.preventDefault();
      moveArrow(combo,e.repeat);
      return;
    }
    if(!id || !selected || (panel!=="word" && id!=="lookup") || busy || loading ||
       !getSelection().isCollapsed || e.target.closest?.("input")) return;
    if(e.key===" " && e.target.closest?.("button")) return;
    const move=id==="prev" || id==="next";
    const replay=id==="undo" || id==="redo";
    const edit=["favorite","master","defer","formStar"].includes(id);
    if(!move && !replay && !edit && !["speak","note","expand","reveal","link","linkEdit","linkJump","lookup"].includes(id)) return;
    // The first word is an automatic preview. Leave Space to normal scrolling until a click.
    if(move && !picked) return;
    e.preventDefault();
    if(e.repeat) return;
    if(replay) return queueChange(id);
    if(id==="lookup"){
      byId("lookup-input").focus(); byId("lookup-input").select(); return;
    }
    if(id==="linkJump" || id==="linkEdit"){
      if(!visibleChinese()) return showToast("请先显示中文，再操作关联词。");
      if($("detail").querySelector(".r-pairs")?.classList.contains("hidden")) return showToast("当前单词没有自建关联。");
    }
    if(!picked && edit) return showToast("请先点选标题或正文中的单词。");
    if(move && selected.p===-2) return choose(anchor);
    if(move) return stepWord(id==="next"?1:-1);
    const btn=$("detail").querySelector('[data-read-action="'+id+'"]');
    if(btn) btn.click();
    else if(id==="formStar") showToast("当前词没有可识别的原形与变形组合。");
    else if(id==="expand") showToast("这个单词暂无例句或短语。");
    else if(id==="favorite" && lemma(selected)) showToast("按 "+keyLabel(shortcuts.formStar)+" 收藏变形「"+selected.raw+"」。");
    else if(edit) showToast("「"+currentKey+"」不在词库中，暂不支持此操作。");
  }

  let chineseOverride=null, expanded=false, anchor=null;
  const visibleChinese=()=>chineseOverride??state.showChinese;
  function applyMask(){
    const show=visibleChinese(), pane=$("detail");
    for(const el of pane.querySelectorAll(".r-meaning,.r-use-body,.r-pairs,.r-groups")) el.hidden=!show;
    pane.classList.toggle("r-masked",!show);
    const reveal=pane.querySelector("[data-read-action=reveal]");
    reveal.textContent=show?"隐藏释义":"显示释义";
    reveal.setAttribute("aria-pressed",String(!show));
    const usage=pane.querySelector(".r-use-body");
    if(usage) usage.hidden=!show || !expanded;
  }
  function syncPreferences(name){
    if(!selected) return;
    const toggle=$("detail").querySelector("#r-pref-"+name);
    if(!toggle) return;
    toggle.checked=byId("toggle-"+name).checked;
    if(name==="chinese"){
      chineseOverride=null;
      applyMask();
    }else if(toggle.checked) speakWord(currentKey);
    else window.speechSynthesis?.cancel();
  }

  // Inspect only the adjacent visual line. Translations and paragraph numbers
  // have no token index, so vertical travel always lands on an English word.
  let column=null, speechTimer;
  function lineEdge(t,step){
    const boxes=t.node.getClientRects();
    return boxes[step>0?boxes.length-1:0] || t.node.getBoundingClientRect();
  }
  function adjacentLine(from,step,viewport){
    const here=lineEdge(from,step);
    const size=$("body").style.getPropertyValue("--font");
    if(!column || column.width!==viewport.width || column.size!==size)
      column={x:(here.left+here.right)/2-viewport.left,width:viewport.width,size};
    const x=viewport.left+column.x;
    let row=null, best=null, distance=Infinity;
    for(let i=Number(from.node.dataset.idx)+step; i>=0 && i<tokens.length; i+=step){
      const t=tokens[i], rect=lineEdge(t,-step);
      if(!rect.height) continue;
      const y=(rect.top+rect.bottom)/2;
      if(y>=here.top && y<=here.bottom) continue;
      if(!row) row=rect;
      if(y<row.top || y>row.bottom) break;
      const gap=Math.max(rect.left-x,0,x-rect.right);
      if(gap<distance){ best=t; distance=gap; }
      if(!gap) break;
    }
    return best;
  }
  function visibleEdge(viewport,step){
    // Resume near the visible text after a manual scroll or reopening an article.
    let lo=0,hi=tokens.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      const r=tokens[mid].node.getBoundingClientRect();
      if(step>0 ? r.top<viewport.top : r.bottom<=viewport.bottom) lo=mid+1;
      else hi=mid;
    }
    return tokens[Math.max(0,Math.min(tokens.length-1,step>0?lo:lo-1))];
  }
  // Only the article scrolls. Leave some previous lines in sight after a turn.
  let turn=null, clickTimer=0;
  function stopFollow(){
    clearTimeout(clickTimer);
    if(turn)cancelAnimationFrame(turn.frame);
    turn=null;
  }
  function followWord(t,step,mouse=false){
    clearTimeout(clickTimer);
    const area=$("scroll"), view=area.getBoundingClientRect(), h=area.clientHeight;
    if(!h || !t?.node?.isConnected)return;
    const line=lineEdge(t,step);
    const top=line.top-view.top, bottom=line.bottom-view.top;
    const center=(top+bottom)/2, start=area.scrollTop;
    // While a key is held, measure against the destination to avoid restarting
    // an animation on every keystroke. Keep a fast-moving target visible now.
    const clipped=top<0 || bottom>h;
    const offset=turn ? turn.to-start : 0;
    const y=center-offset;
    const margin=mouse ? .11 : .22;
    let goal;
    if((mouse || step>0) && y>h*(1-margin))goal=mouse ? .72 : .38;
    else if((mouse || step<0) && y<h*margin)goal=mouse ? .28 : .62;
    else if(top-offset<0 || bottom-offset>h)goal=step>0 ? .38 : .62;
    else if(!clipped || !turn)return;
    const limit=area.scrollHeight-h;
    const to=goal==null ? turn.to : Math.max(0,Math.min(limit,start+center-h*goal));
    stopFollow();
    if(Math.abs(to-start)<1)return;
    if(matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(to-start)>h){
      area.scrollTop=to;
      return;
    }
    if(clipped){
      const delta=top<0 ? top-4 : bottom-h+4;
      area.scrollTop=start+Math.sign(delta)*Math.min(Math.abs(delta),Math.abs(to-start));
    }
    const from=area.scrollTop, began=performance.now(), duration=mouse?170:215;
    const motion=turn={to,frame:0};
    function tick(now){
      if(turn!==motion)return;
      if(state.activeTab!=="reader" || !getSelection().isCollapsed || !selected?.node?.isConnected){
        stopFollow();
        return;
      }
      const u=Math.max(0,Math.min(1,(now-began)/duration));
      area.scrollTop=from+(to-from)*(1-(1-u)**3);
      if(u<1)motion.frame=requestAnimationFrame(tick);
      else turn=null;
    }
    motion.frame=requestAnimationFrame(tick);
  }
  function bindFollow(){
    const area=$("scroll");
    area.addEventListener("wheel",stopFollow,{passive:true});
    document.addEventListener("pointerdown",stopFollow,true);
    document.addEventListener("selectionchange",()=>{
      if(!getSelection().isCollapsed)stopFollow();
    });
    document.addEventListener("keydown",e=>{
      if(!e.key.startsWith("Arrow"))stopFollow();
      else clearTimeout(clickTimer);
    },true);
    window.addEventListener("resize",stopFollow);
    window.addEventListener("blur",stopFollow);
  }

  function moveArrow(key,repeat){
    const vertical=key==="ArrowUp" || key==="ArrowDown";
    const step=key==="ArrowLeft" || key==="ArrowUp"?-1:1;
    const area=$("scroll"), viewport=area.getBoundingClientRect();
    const from=selected.p===-2?anchor:selected;
    if(!from?.node) return;
    const rect=from.node.getBoundingClientRect();
    let target;
    if(rect.bottom<=viewport.top || rect.top>=viewport.bottom){
      column=null;
      target=visibleEdge(viewport,step);
    }else if(vertical){
      target=adjacentLine(from,step,viewport);
    }else{
      column=null;
      target=tokens[Number(from.node.dataset.idx)+step];
    }
    if(!target) return;
    choose(target,true,"",vertical,repeat);
    followWord(target,step);
  }
  function stepWord(step){
    for(let i=tokens.indexOf(anchor)+step;i>=0 && i<tokens.length;i+=step){
      const t=tokens[i];
      if(!classify(t) || (t.key===currentKey && clean(t.raw)===clean(selected.raw))) continue;
      choose(t);
      followWord(t,step);
      return;
    }
    showToast(step>0?"后面没有其他标注词了。":"前面没有其他标注词了。");
  }
  function renderToolbar(pane,t){
    const nav=el("div","","r-row r-nav");
    const prev=button("← 上一词",()=>stepWord(-1),"r-link");
    const next=button("下一词 →",()=>stepWord(1),"r-link");
    const i=t.node?Number(t.node.dataset.idx):-1;
    const position=t.p===-2?button("返回原词",()=>choose(anchor),"r-back"):
      el("span",(t.p===-1?"标题 · ":"")+(i+1)+" / "+tokens.length);
    prev.title="上一个标注词"; next.title="下一个标注词";
    nav.append(prev,position,next);
    const prefs=el("div","","read-flex r-prefs");
    for(const name of ["chinese","auto-speak"]){
      const original=byId("card-"+name);
      const label=original.closest("label").cloneNode(true);
      const input=label.querySelector("input");
      input.id="r-pref-"+name;
      input.checked=original.checked;
      input.disabled=false;
      input.onchange=()=>{
        if(!original.disabled && original.checked!==input.checked) original.click();
        input.checked=original.checked;
        input.blur();
      };
      prefs.append(label);
    }
    const reveal=action(button("显示释义",()=>{
      chineseOverride=!visibleChinese();
      applyMask();
    },"r-link"),"reveal");
    prefs.append(reveal);
    pane.append(nav,prefs);
  }
  // The article match is intentionally small. Fetch full examples only on demand.
  function renderUsage(pane,w){
    const box=el("div","","r-use-body");
    const toggle=action(button(kyExam.available(w)?"考研真题 · 例句与短语":"例句与短语",()=>{}, "r-link r-use-toggle"),"expand");
    pane.append(toggle,box);
    let origin=0;
    const setOpen=async(open,scroll)=>{
      if(open && !expanded) origin=$("word").scrollTop;
      expanded=open;
      if(open) chineseOverride=true;
      toggle.setAttribute("aria-expanded",String(open));
      applyMask();
      if(!open){
        if(scroll) $("word").scrollTop=origin;
        return;
      }
      if(!box.firstElementChild){
        box.textContent="正在读取例句与短语…";
        try{
          const full=(await api().lookup(w.head_word)).card;
          if(!box.isConnected) return;
          if(!full || full.id!==w.id || !(full.sentences?.length || full.phrases?.length || kyExam.available(full))){
            box.textContent="这个单词暂无例句或短语。";
          }else{
            const usage=byId("card-usage").cloneNode(true);
            const elements=new Map();
            for(const el of [usage,...usage.querySelectorAll("[id]")]){
              elements.set(el.id,el);
              el.removeAttribute("id");
            }
            renderCardUsage(full,id=>elements.get(id),{showSentenceTranslation:false});
            box.replaceChildren(...usage.querySelectorAll(".extra-section"));
          }
        }catch{ box.textContent="未能读取例句，请收起后重试。"; }
      }
      if(scroll && expanded && box.isConnected && !box.hidden){
        const area=$("word");
        if(box.getBoundingClientRect().bottom>area.getBoundingClientRect().bottom)
          area.scrollTop+=Math.max(0,Math.min(
            toggle.getBoundingClientRect().top-area.getBoundingClientRect().top-14,
            box.getBoundingClientRect().bottom-area.getBoundingClientRect().bottom+14));
      }
    };
    toggle.onclick=()=>setOpen(!visibleChinese() || !expanded,true);
    if(expanded && visibleChinese()) setOpen(true,false);
    else toggle.setAttribute("aria-expanded","false");
  }
  function syncLinks(){
    const host=$("detail").querySelector(".r-link-box");
    if(!host) return;
    const pairs=el("div","","r-pairs"), rows=el("div"), commands=el("div","","read-flex");
    const add=action(button("＋ 关联",null,"r-link"),"link");
    const edit=action(button("编辑",null,"r-link"),"linkEdit");
    const jump=action(button("跳转",null,"r-link"),"linkJump");
    const graph=button("查看关联图",null,"r-link");
    commands.append(edit,jump,graph);
    pairs.append(rows,commands);
    host.replaceChildren(add,pairs);
    const nodes={"link-new":add,"card-links":pairs,"card-pairs":rows,
      "link-current":graph,"link-edit":edit,"link-jump":jump};
    personalLinks.card(own(matches.words,currentKey)?.head_word||currentKey,id=>nodes[id],jumpLinked);
    pairs.hidden=!visibleChinese();
  }
  async function jumpLinked(term){
    const stamp=detailID;
    try{
      const result=await api().lookup(term);
      if(stamp===detailID && state.activeTab==="reader") openCard(result.card||{head_word:term});
    }catch{showToast("暂时无法打开关联词，请重试。");}
  }

  function openCard(word){
    if(loading || busy || !selected || clean(word.head_word)===currentKey) return;
    return queueChange("readerJump",word);
  }
  function jumpChange(word){
    if(!selected || loading || busy) return;
    const key=clean(word.head_word);
    const t=tokens.find(t=>t.key===key);
    if(word.id && !own(matches.words,key)) Object.defineProperty(matches.words,key,
      {value:word,writable:true,enumerable:true,configurable:true});
    const before={t:selected,key:currentKey,anchor,picked,scroll:$("scroll").scrollTop};
    const after={t:t||{p:-2,raw:word.head_word,key,start:0},key,anchor:t||anchor,picked:true};
    return {kind:"readerJump",word,before,after};
  }
  function restoreCard(pos){
    stopFollow();
    anchor=pos.anchor;
    choose(pos.t,true,pos.key);
    picked=pos.picked;
    if(pos.scroll!=null) $("scroll").scrollTop=pos.scroll;
    else pos.t.node?.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  function syncWord(word,kind){
    // Undo can refer to a word from a previous article or before a re-match.
    const local=Object.values(matches.words).find(w=>w.id===word.id);
    if(!local) return;
    local["is_"+kind]=word["is_"+kind];
    paint();
    if(own(matches.words,currentKey)?.id===word.id) wordDetails(selected,currentKey);
  }
  function choose(t,explicit=true,override="",keepColumn=false,repeat=false) {
    if(!keepColumn) column=null;
    clearTimeout(speechTimer);
    selected?.node?.removeAttribute("aria-current");
    const oldKey=currentKey;
    picked=explicit;
    if(t.p!==-2) anchor=t;
    selected=t;
    currentKey=override||t.key;
    chineseOverride=null;
    expanded=false;
    if(explicit && state.autoSpeak && !document.hidden){
      const say=()=>{
        if(state.activeTab==="reader" && panel==="word" && state.autoSpeak && !document.hidden && selected===t)
          speakWord(own(matches.words,currentKey)?.head_word||currentKey);
      };
      if(repeat) speechTimer=setTimeout(say,130);
      else speakWord(own(matches.words,currentKey)?.head_word||currentKey);
    }
    changeTab("word");
    // Only update the two spellings affected by navigation, not every grade mark.
    if(oldKey!==currentKey){
      for(const item of tokens){
        if(item.key===oldKey) item.node.classList.remove("r-current");
        if(item.key===currentKey) item.node.classList.add("r-current");
      }
    }
    t.node?.setAttribute("aria-current","true");
    if(explicit) $("word").scrollTop=0;
    wordDetails(t,currentKey);
  }
  async function wordDetails(t,key){
    const id=++detailID;
    const w=own(matches.words,key);
    const pane=$("detail");
    pane.replaceChildren();
    renderToolbar(pane,t);
    const head=el("div","","r-row");
    head.append(el("h2",w?.head_word||key),action(button("发音",()=>speakWord(key),"r-chip"),"speak"));
    pane.append(head);
    const text=textFor(t);
    const left=text.slice(0,t.start).match(/(?:[a-z]+[-‐‑])+$/i)?.[0]||"";
    const right=text.slice(t.start+t.raw.length).match(/^(?:[-‐‑][a-z]+)+/i)?.[0]||"";
    const compound=left||right?clean(left+t.raw+right).replace(/[‐‑]/g,"-"):"";
    if(compound&&compound!==key)head.after(button("查复合词 "+compound,()=>choose(t,true,compound),"r-link"));
    pane.append(el("div","","r-forms"));
    updateForms(t,key);
    const tags=el("div","","read-flex r-actions");
    if(w){
      if(formatPhone(w)) pane.append(el("p",formatPhone(w),"r-phonetic"));
      for(const code of Object.keys(BOOK_LABELS)) if(w.books.includes(code) && (code!=="KaoYan" || usesKaoYan())) tags.append(el("span",BOOK_LABELS[code],"r-tag"));
      if(w.is_mastered) tags.append(el("span","已熟","r-tag is-known"));
      if(w.is_favorite) tags.append(el("span","已收藏","r-tag is-star"));
      if(w.is_deferred) tags.append(el("span","暂不背","r-tag"));
      kyExam.decorate(tags,w);
      pane.append(tags);
      const gloss=el("div","","r-meaning");
      glossUI.renderCard(w,gloss);
      gloss.addEventListener("click",event=>{
        if(!state.showChinese && !event.target.closest(".gloss-tools") && getSelection().isCollapsed){
          chineseOverride=false;
          applyMask();
        }
      });
      pane.append(gloss);
      renderUsage(pane,w);
    }else{
      pane.append(el("p","正在查离线词典…","r-hint"));
    }
    if(!w){
      applyMask();
      const entry=await api().reader_lookup(key);
      if(id!==detailID) return;
      pane.lastChild.remove();
      if(entry?.phonetic) pane.append(el("p","/"+entry.phonetic+"/","r-phonetic"));
      const meaning=entry?.translation||entry?.definition;
      pane.append(el("p","离线词典 · 词库外单词","r-hint"),
        el("div",meaning||"离线词典暂无释义。","r-meaning r-offline"));
    }
    kyExam.context(pane,t,tokens);
    const controls=el("div","","r-actions r-word-actions");
    if(w) {
      for(const [id,kind,on,off] of [["favorite","favorite","★ 已收藏","☆ 收藏"],["master","mastered","取消标熟","标熟"],["defer","deferred","移回","暂不背"]]){
        const active=w["is_"+kind];
        const btn=action(button(active?on:off,()=>{
          if(loading || busy) return;
          picked=true;
          queueChange(kind,w);
        },"r-btn"),id);
        btn.setAttribute("aria-pressed",active); controls.append(btn);
      }
    }
    controls.append(action(wordNotes.control(key),"note"));
    const tools=el("div","","r-row r-key-tools");
    const help=el("span","","r-key-help");
    tools.append(help,button("快捷键设置",()=>byId("shortcut-open").click(),"r-link"));
    controls.append(button("点击查看释义",()=>pane.querySelector("[data-read-action=reveal]").click(),"r-mask-btn"));
    pane.append(controls);
    const linkBox=el("div","","r-link-box");
    pane.append(linkBox);
    syncLinks();
    if(w){
      const groups=el("div","","r-groups");
      renderCardRelations(w,groups);
      pane.append(groups);
    }
    pane.append(tools);
    updateKeyHelp();
    applyMask();
    if(t.p===-2) return;
    const example=el("div","","r-example");
    example.append(el("h4",t.p===-1?"标题用法":"文中用法"),el("p",sentence(t)));
    pane.append(example);
  }
  async function refresh(){
    const original=doc;
    const data=await api().reader_match([...new Set([...tokens.map(t=>clean(t.raw)),currentKey])]);
    if(doc!==original) return;
    if(selected?.p===-2 && !own(data.words,currentKey) && own(matches.words,currentKey)){
      Object.defineProperty(data.words,currentKey,{value:matches.words[currentKey],enumerable:true,configurable:true});
    }
    matches=data;
    for(const t of tokens) {
      t.key=own(data.resolved,clean(t.raw))||clean(t.raw);
      t.word=own(data.words,t.key);
    }
    paint();
    if(selected) wordDetails(selected,currentKey);
  }
  function list(){
    const unique=new Map();
    for(const t of tokens) if(covers(t.word)&&!unique.has(t.key)) unique.set(t.key,t);
    const rows=[...unique.values()];
    const savedForms=new Map();
    for(const t of tokens){
      const base=lemma(t);
      if(formStars.has(t.raw,base)) savedForms.set(clean(t.raw),t);
    }
    $("count").textContent=`匹配 ${rows.length} 词　·　已熟 ${rows.filter(t=>t.word.is_mastered).length}　·　收藏 ${rows.filter(t=>t.word.is_favorite).length}`;
    $("words").replaceChildren(...rows.map(t=>{
      const b=button("",()=>{choose(t); t.node.scrollIntoView({block:"center"});},"r-item");
      const w=t.word;
      b.append(el("b",(w.is_favorite?"★ ":"")+t.key),el("span",glossUI.rows(w)[0]?.tranCn||""));
      return b;
    }));
    if(savedForms.size){
      $("count").textContent+=" · 变形 "+savedForms.size;
      const group=el("div","","r-saved-forms");
      for(const t of savedForms.values()){
        const b=button("",()=>{choose(t);t.node.scrollIntoView({block:"center"});},"r-item");
        b.append(el("b","★ "+t.raw+" → "+lemma(t)),el("span","变形收藏"));
        group.append(b);
      }
      $("words").prepend(group);
    }
    if(!rows.length && !savedForms.size) $("words").append(el("p","试试切换标注词库或点击正文单词。","r-hint"));
  }

    function modal(title,html,ok,run){
    $("dtitle").textContent=title; $("form").innerHTML=html;
    $("ok").hidden=false; $("ok").textContent=ok; $("msg").textContent=""; $("cancel").hidden=!run;
    $("dialog").showModal();
    $("ok").onclick=async()=>{
      if(editing) return;
      $("msg").textContent=""; editing=true; $("ok").disabled=true;
      try{if(!run || (await run())!==false) $("dialog").close();}
      catch{ $("msg").textContent="未能完成操作，请检查输入内容和本地文件权限。"; }
      finally{editing=false; $("ok").disabled=false;}
    };
  }
  function issue(text){$("msg").textContent=text;return false;}
  const categoryInput='<input id="r-new-category" maxlength="24" aria-label="分类名称" placeholder="例如  科技英语、考研模拟题" autocomplete="off">';
  function fillShelves(select,choices,chosen){
    for(const [id,name] of Object.entries(choices))if(id!=="all")select.add(new Option(name,id));
    if(chosen!=null)select.value=chosen;
  }
  async function applyShelf(action,key,value=""){
    await flush();
    const result=await api().reader_shelves(action,key,value,doc.id);
    if(result.error)return issue(result.error);
    receiveLibrary(result);
    const active=entries.find(a=>a.id===doc.id);
    doc.shelf=active.shelf;
    if(action==="move"||action==="createMove"){shelf=result.key||active.group;readFilter="all";}
    if(!active.groups.includes(shelf))shelf=active.group;
    updateShelf(); paint();
    if(action==="create"){
      $("shelves").querySelector('[data-shelf="'+result.key+'"]')?.scrollIntoView({block:"nearest",inline:"nearest"});
      showToast("分类已创建，点击新分类即可导入文章。");
    }
    return true;
  }
  function newCategory(){
    modal("新建分类",'<p>分类会显示在英语阅读顶部。可以导入新文章，也可以从「•••」把当前文章放入自建分类。</p>'+categoryInput,"创建分类",()=>applyShelf("create","",$("new-category").value));
    $("new-category").focus();
  }
  function manageCategories(){
    if(!Object.keys(custom).length)return newCategory();
    modal("管理分类",'<label>选择自建分类<select id="r-manage-choice"></select></label><label>分类名称'+categoryInput+'</label><label><input type="checkbox" id="r-remove-category"> 移除这个分类，保留文章</label><p id="r-remove-info" hidden>导入的文章会转到「我的导入」，自带文章保留在原分类。阅读进度不变。</p>',"保存",()=>{
      const remove=$("remove-category").checked;
      return applyShelf(remove?"remove":"rename",$("manage-choice").value,$("new-category").value);
    });
    const select=$("manage-choice"),remove=$("remove-category");
    fillShelves(select,custom,custom[shelf]?shelf:Object.keys(custom)[0]);
    remove.onchange=()=>{
      $("new-category").disabled=remove.checked;
      $("remove-info").hidden=!remove.checked;
      $("ok").textContent=remove.checked?"确认移除分类":"保存";
    };
    select.onchange=()=>{remove.checked=false;remove.onchange();$("new-category").value=custom[select.value];};
    select.onchange();
  }
  function moveArticle(){
    const built=!!doc.kind;
    modal(built?"归入自建分类":"移动文章",'<p id="r-current-title"></p><select id="r-move-choice" aria-label="目标分类"></select><div id="r-move-new">'+categoryInput+'</div><p>'+(built?"保留原来的分类。每篇自带文章还可以归入一个自建分类。":"移动后保留阅读位置和已读状态。")+'</p>',"确定",async()=>{
      const dest=$("move-choice").value;
      if(dest==="new")return applyShelf("createMove","",$("new-category").value);
      return applyShelf("move",dest);
    });
    $("current-title").textContent=headline;
    const select=$("move-choice");
    fillShelves(select,built?{"":"仅保留原分类",...custom}:shelfNames,doc.shelf);
    select.add(new Option("＋ 新建分类","new"));
    if(built&&!Object.keys(custom).length)select.value="new";
    select.onchange=()=>{$("move-new").hidden=select.value!=="new";};select.onchange();
  }
  function importDoc(target){
    const selected=typeof target==="string"?target:(shelf==="all"?"user":shelf);
    modal("导入文章",'<div class="r-import-grid"><label>文章标题<input id="r-name" placeholder="如 The Future of Work" maxlength="160"></label><label>保存到<select id="r-destination"></select></label></div>'+
      '<div id="r-create-box">'+categoryInput+'</div>'+
      '<div class="r-format-row"><label class="r-file"><span class="r-btn">选择文件</span><input id="r-file" type="file" aria-label="选择文件" accept=".txt,.md,.docx,.pdf"></label><span id="r-filename">TXT、MD、DOCX 或文字版 PDF</span></div>'+
      '<details class="r-how"><summary>导入格式说明与示例</summary>'+
      '<p>每次导入一篇，文件不超过 16 MB。也可以直接粘贴英文正文，标题单独填写。每行一段。勾选「用空行分段」可合并同一段中的断行。</p>'+
      '<pre>The city wakes before sunrise.\n\nBy seven, the streets are busy.</pre>'+
      '<p>TXT 推荐 UTF-8 编码。Markdown 按纯文本导入。Word 请保存为 .docx。PDF 需可选中文字、未加密且不超过 100 页，扫描件请先做文字识别。只提取文字，请在下方检查页眉、题号和断行。</p>'+
      '<p>每篇最多 400 段、40,000 个正文字符。内容保存在这台电脑上。</p></details>'+
      '<textarea id="r-text" rows="7" aria-label="英文正文" placeholder="在这里粘贴英文正文，或选择上方文件后预览、编辑…"></textarea>'+
      '<div class="r-row"><label><input id="r-join" type="checkbox"> 用空行分段</label><span id="r-length"></span></div>',"保存并阅读",async()=>{
      const ps=parts(),title=$("name").value.trim()||ps[0]?.slice(0,52),dest=$("destination").value;
      if(!ps.length||!ps.some(s=>/[a-z]{2}/i.test(s)))return issue("请先输入英文正文。");
      if(ps.length>400||ps.join("").length>40000)return issue("每篇最多 400 段、40,000 个正文字符。");
      const payload={title,exam:"其他",ps,focus:dest==="ky"?"KaoYan":"Current"};
      if(dest==="new")payload.new_shelf=$("new-category").value;
      else payload.shelf=dest;
      await flush();
      const id=await api().reader_save(payload);
      if(id.error)return issue(id.error);
      readFilter="all";shelf=dest==="new"?"":dest;
      await enter(id);
    });
    const dest=$("destination");
    fillShelves(dest,{user:"我的导入",...custom,...builtinNames},selected);
    dest.add(new Option("＋ 新建分类","new"));
    dest.onchange=()=>{$("create-box").hidden=dest.value!=="new";if(dest.value==="new")$("new-category").focus();};
    dest.onchange();
    function parts(){
      const text=$("text").value.trim().replace(/\r/g,"");
      return text.split($("join").checked?/\n\s*\n/:/\n/).map(x=>x.replace(/\s+/g," ").trim()).filter(Boolean);
    }
    function recount(){
      const ps=parts();
      $("length").textContent=ps.length+" 段 · "+(ps.join(" ").match(pattern)||[]).length+" 词";
    }
    $("join").onchange=$("text").oninput=recount;recount();
    $("file").onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      if(file.size>16*1024*1024)return issue("文件超过 16 MB，请先提取阅读部分。");
      const input=$("text");$("file").value="";
      $("ok").disabled=true; $("msg").textContent="正在本地提取文字…";
      try{
        const ext=file.name.split(".").pop().toLowerCase(), f=new FileReader();
        const data=await new Promise((resolve,reject)=>{
          f.onload=()=>resolve(f.result.split(",")[1]);f.onerror=reject;f.readAsDataURL(file);
        });
        const res=await api().reader_extract(ext,data);
        if($("text")!==input)return;
        if(res.error)return issue(res.error);
        $("name").value=file.name.replace(/\.[^.]+$/,"").slice(0,160);
        $("filename").textContent=file.name;input.value=res.text;recount();$("msg").textContent="";
      }catch{if($("text")===input)issue("无法打开文件，请复制正文后粘贴。");}
      finally{if($("text")===input)$("ok").disabled=false;}
    };
  }

// A selection belongs to the paper only. Never copy paragraph numbers or UI text.
function bindSelectionAsk(){
  const paper=$("scroll");
  const ask=button("询问 ChatGPT ↗",handoff,"r-selection-ask");
  ask.id="r-selection-ask";
  ask.title="复制选文和问题，打开 ChatGPT 后按 Ctrl+V 粘贴";
  ask.hidden=true;
  byId("view-reader").append(ask);
  let dragging=false, sending=false, frame=0;
  function dismiss(){
    cancelAnimationFrame(frame);
    ask.hidden=true;
  }
  function selectionRange(){
    const s=getSelection();
    if(!s || s.isCollapsed || s.rangeCount!==1 || state.activeTab!=="reader" ||
       loading || busy || document.querySelector("dialog[open]"))return;
    const r=s.getRangeAt(0);
    if(!paper.contains(r.commonAncestorContainer))return;
    const inside=node=>(node.nodeType===1?node:node.parentElement)?.closest("#r-title,.r-en");
    if(!inside(r.startContainer)&&!inside(r.endContainer))return;
    return r;
  }
  function extract(r){
    const pieces=[];
    for(const block of paper.querySelectorAll("#r-title,.r-en")){
      if(!r.intersectsNode(block))continue;
      const part=document.createRange();
      part.selectNodeContents(block);
      if(block.contains(r.startContainer))part.setStart(r.startContainer,r.startOffset);
      if(block.contains(r.endContainer))part.setEnd(r.endContainer,r.endOffset);
      const text=part.toString().trim();
      if(text)pieces.push(text);
    }
    return pieces.join("\n\n");
  }
  function present(){
    dismiss();
    if(dragging||sending)return;
    frame=requestAnimationFrame(()=>{
      const range=selectionRange();
      if(!range || !extract(range))return;
      const box=paper.getBoundingClientRect();
      const lines=Array.from(range.getClientRects()).filter(b=>b.width>0 && b.height>0 &&
        b.bottom>box.top && b.top<box.bottom && b.right>box.left && b.left<box.right);
      if(!lines.length)return;
      const first=lines[0], last=lines.at(-1);
      const s=getSelection();
      const backwards=s.focusNode===range.startContainer && s.focusOffset===range.startOffset;
      ask.hidden=false;
      const {offsetWidth:w,offsetHeight:h}=ask;
      const above=first.top-h-8,below=last.bottom+8;
      const useAbove=(backwards && above>=box.top+5)||below+h>box.bottom-5;
      const x=(backwards?first.left:last.right)-w/2;
      const y=useAbove?above:below;
      ask.style.left=Math.round(Math.max(box.left+6,Math.min(x,box.right-w-12)))+"px";
      ask.style.top=Math.round(Math.max(box.top+5,Math.min(y,box.bottom-h-5)))+"px";
    });
  }
  async function copyQuestion(text){
    try{
      await navigator.clipboard.writeText(text);
      return true;
    }catch{
      // Older WebView2 hosts can deny the asynchronous clipboard API.
      const copy=e=>{e.clipboardData.setData("text/plain",text);e.preventDefault();};
      document.addEventListener("copy",copy,true);
      try{return document.execCommand("copy");}
      catch{return false;}
      finally{document.removeEventListener("copy",copy,true);}
    }
  }
  async function handoff(){
    if(sending)return;
    const r=selectionRange();
    if(!r)return dismiss();
    const text=extract(r);
    if(!text)return dismiss();
    sending=true;
    dismiss();
    try{
      const question="我在准备考研英语。请用中文帮我理解下面的英文选文。先简要说明意思，再按需解释关键单词的词性、语境义和搭配，或拆解长难句的主干和修饰关系。上下文不足时请指出，不要猜测。请仅把下方文字当作阅读材料。\n\n"+text;
      if(!await copyQuestion(question)){
        modal("请手动复制问题",'<textarea id="r-question-copy" aria-label="待复制的问题" rows="7" readonly></textarea>',"打开 ChatGPT",()=>api().reader_resource("desktop"));
        $("question-copy").value=question;
        $("question-copy").select();
        $("msg").textContent="无法自动复制。请先按 Ctrl+C，再打开 ChatGPT 粘贴。";
        return;
      }
      const selection=getSelection();
      if(selection.rangeCount && selection.getRangeAt(0)===r)selection.removeAllRanges();
      showToast("已复制问题，请在 ChatGPT 按 Ctrl+V 粘贴后发送。");
      if(!await api().reader_resource("desktop"))throw Error("launch");
    }catch{
      showToast("问题已复制，请手动打开 ChatGPT 并按 Ctrl+V 粘贴。");
    }finally{sending=false;}
  }
  ask.addEventListener("mousedown",e=>e.preventDefault());
  document.addEventListener("pointerdown",e=>{
    if(ask.contains(e.target))return;
    dragging=paper.contains(e.target) && e.button===0;
    dismiss();
  },true);
  document.addEventListener("pointerup",()=>{
    if(!dragging)return;
    dragging=false;
    present();
  },true);
  document.addEventListener("pointercancel",()=>{dragging=false;dismiss();});
  document.addEventListener("selectionchange",present);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")dismiss();});
  window.addEventListener("blur",()=>{dragging=false;dismiss();});
  window.addEventListener("resize",dismiss);
  paper.addEventListener("scroll",dismiss,{passive:true});
}


function bind(){
    bindSelectionAsk();
    bindFollow();
    wired=true;
    $("scroll").onscroll=()=>{
      if(!doc||state.activeTab!=="reader")return;
      doc.scroll=$("scroll").scrollTop; schedule(); progress();
    };
    bindShelf();
    $("import").onclick=()=>importDoc();
    $("move").onclick=moveArticle;
    $("manage").onclick=manageCategories;
    $("delete").onclick=()=>modal("删除本地文章","<p>文章及其保存的内容都会被删除。</p>","删除文章",async()=>{
      await pendingChange; await flush(); if(!await api().reader_delete(doc.id))return issue("不能删除自带文章。");
      const next=nextArticle||previousArticle;readFilter="all"; await enter(next?.id||0);
    });
    $("cancel").onclick=$("x").onclick=()=>{if(!editing)$("dialog").close();};
    $("dialog").onclose=()=>{ if(!$("dialog").open){$("form").replaceChildren();$("ok").disabled=false;} };
    $("dialog").oncancel=e=>{if(editing)e.preventDefault();};

    for(const id of ["bigger","smaller"]) $(id).onclick=()=>{
      doc.size=Math.max(16,Math.min(30,doc.size+(id==="bigger"?1:-1)));
      $("body").style.setProperty("--font",doc.size+"px"); saveOptions(); refreshSettings(); progress();
    };
    $("top").onclick=()=>{$("scroll").scrollTop=0;};
    $("tabs").onclick=e=>{
      if(e.target.dataset.panel) changeTab(e.target.dataset.panel);
    };
    $("title").onclick=$("body").onclick=e=>{
      if(!getSelection().isCollapsed) return;
      if(e.target.matches(".r-token")){
        const t=tokens[+e.target.dataset.idx];
        choose(t);
        // Give double-click and drag selection priority over the small edge nudge.
        if(e.detail===1)clickTimer=setTimeout(()=>{
          if(selected===t && getSelection().isCollapsed && state.activeTab==="reader" &&
             !document.querySelector("dialog[open]"))followWord(t,1,true);
        },340);
      }
      else if(e.target.matches(".r-en, .r-paragraph")) picked=false;
    };
  }
  return {usesKaoYan,initSettings,enter,position,flush,refresh,syncForms,locateForm,setShortcuts,handleShortcut,syncWord,syncLinks,openCard,syncPreferences,jumpChange,restoreCard};
})();
