const phraseStudy = (() => {
  const key = 'phrase_study_v1';
  const el = id => document.getElementById('ps-' + id);
  const esc = s => escapeHtml(String(s ?? ''));
  const tabs = {pending:'待背', starred:'收藏', mastered:'已熟', deferred:'暂不背'};
  const catalog = new Map(phraseCatalog.map(p => [p.name,p]));
  const levels = [...'SABCD'];
  const cursors = new Map();
  const undo = [], redo = [];
  const mastered = new Set(), deferred = new Set(), starred = new Set();
  let tab = 'pending', grades = [], order = 'freq', shuffled = [], rows = [], index = 0;
  let always = false, auto = false, revealed = false, exampleIndex = 0;
  let tail = Promise.resolve(), lastSaved = '', lastSpoken;
  const ky = 'kaoyan_preserved', bookIds = Object.keys(phraseBooks);
  let books = [];
  const kyOnly = () => books.length===1 && books[0]===ky;
  const scope = () => [tab, grades.join(''), order].join('/') + (kyOnly()?'':'/'+(books.join('+')||'all'));
  const included = p => (!books.length || books.some(id=>p.books.includes(id))) && (!grades.length || grades.includes(p.grade));
  const priority = {核心:0,常用:1,拓展:2};
  const tabKeys={psPending:'pending',psStarred:'starred',psMastered:'mastered',psDeferred:'deferred'};
  let keyHints={};
  function annotate(){
    el('book').title=(books.map(id=>phraseBooks[id]).join('、')||'全部短语')+' ('+keyHints.phraseBooks+')';
    el('sort').title='切换排序 ('+keyHints.phraseOrder+')';
    el('shuffle').title='重新洗牌 ('+keyHints.psShuffle+')';
    el('zh').parentElement.title='始终显示中文 ('+keyHints.psChinese+')';
    el('auto').parentElement.title='自动发音 ('+keyHints.psAuto+')';
    for(const [id,tab] of Object.entries(tabKeys)){
      const b=el('tabs').querySelector('[data-tab-ps="'+tab+'"]');
      if(b)b.title=tabs[tab]+' ('+keyHints[id]+')';
    }
    el('grades').querySelectorAll('button').forEach((b,i)=>b.title=b.textContent+' ('+keyHints['grade'+i]+')');
  }
  function bookControls(){
    const label=books.map(id=>phraseBooks[id]).join('、')||'全部短语';
    el('book').textContent=books.length>2?'已选 '+books.length+' 个库':label;
    el('grades').hidden=!books.includes(ky);
    el('sort').options[0].text=kyOnly()?'高频优先':'重点优先';
    for(const b of el('books').querySelectorAll('button')){
      const id=b.dataset.deck, on=id?books.includes(id):!books.length;
      b.setAttribute('aria-pressed',String(on));
    }
  }
  function initBooks(){
    el('books').innerHTML='<div class="book-hint">↑ ↓ 选库 · 空格多选 · Esc 完成</div>'+
      ['',...bookIds].map(id=>{
        const count=id?phraseCatalog.filter(p=>p.books.includes(id)).length:catalog.size;
        const section=id==='cet4_wordlist_linked_learn'?'考试词表关联':id==='daily_spoken_learn'?'按主题与用法':'';
        return (section?'<div class="ps-section">'+section+'</div>':'')+
          '<button type="button" data-deck="'+id+'">'+(phraseBooks[id]||'全部短语')+'<span>'+count+'</span></button>';
      }).join('');
    el('books').onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const id=b.dataset.deck;
      books=id?bookIds.filter(k=>k===id?!books.includes(k):books.includes(k)):[];
      if(!books.includes(ky))grades=[];
      bookControls();rebuild();save();
    };
    bookControls();
  }
  const pick = values => Array.isArray(values) ? values.filter(k => catalog.has(k)) : [];
  function shuffle() {
    shuffled = [...catalog.keys()];
    for (let i=shuffled.length-1; i>0; i--) {
      const j = Math.floor(Math.random() * (i+1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
  }
  function init(settings) {
    let saved = {};
    try { saved = JSON.parse(settings[key] || '{}') || {} } catch {}
    for (const k of pick(saved.mastered)) mastered.add(k);
    for (const k of pick(saved.deferred)) if (!mastered.has(k)) deferred.add(k);
    for (const k of pick(saved.starred)) starred.add(k);
    always = saved.always === true;
    auto = saved.auto === true;
    if (settings.resume_study !== '0') {
      if (Object.hasOwn(tabs,saved.tab)) tab = saved.tab;
      if (['freq','alpha','shuffle'].includes(saved.order)) order = saved.order;
      books = Array.isArray(saved.books)?bookIds.filter(id=>saved.books.includes(id)):saved.tab?[ky]:[];
      grades = levels.filter(g => books.includes(ky) && Array.isArray(saved.grades) && saved.grades.includes(g));
      shuffled = [...new Set(pick(saved.shuffled))];
      if (shuffled.length && shuffled.length !== catalog.size) {
        const kept = new Set(shuffled);
        shuffle();
        shuffled = [...kept,...shuffled.filter(name=>!kept.has(name))];
      }
      for (const [id,name] of Object.entries(saved.cursors || {})) if (catalog.has(name)) cursors.set(id,name);
    }
    el('zh').checked = always;
    el('auto').checked = auto;
    el('sort').value = order;
    initBooks();
    badge();
  }
  function save() {
    const data = JSON.stringify({mastered:[...mastered],deferred:[...deferred],starred:[...starred],
      tab,books,grades,order,shuffled:order==='shuffle'?shuffled:[],cursors:Object.fromEntries(cursors),always,auto});
    tail = tail.then(async () => {
      if (data === lastSaved) return;
      await api().update_setting(key,data);
      lastSaved = data;
    }).catch(() => showToast('短语进度未能保存，请检查数据库写入权限'));
  }
  function badge() {
    document.getElementById('badge-phrases').textContent = phraseCatalog.filter(p=>included(p)&&status(p.name)==='pending').length;
  }
  function status(name) {
    return mastered.has(name) ? 'mastered' : deferred.has(name) ? 'deferred' : 'pending';
  }
  function rebuild(prefer = cursors.get(scope()), fallback = 0, preserve = false) {
    const previous = rows[index];
    const pool = phraseCatalog.filter(included);
    const counts = {pending:0,starred:0,mastered:0,deferred:0};
    for (const p of pool) {
      counts[status(p.name)]++;
      if (starred.has(p.name)) counts.starred++;
    }
    rows = pool.filter(p => tab==='starred' ? starred.has(p.name) : status(p.name)===tab);
    if (order==='shuffle') {
      if (!shuffled.length) shuffle();
      const rank = new Map(shuffled.map((k,i) => [k,i]));
      rows.sort((a,b) => rank.get(a.name)-rank.get(b.name));
    } else rows.sort((a,b) => (order==='freq' && (kyOnly()?b.n-a.n:priority[a.priority]-priority[b.priority])) || a.name.localeCompare(b.name));
    el('shuffle').hidden = order!=='shuffle';
    el('tabs').innerHTML = Object.entries(tabs).map(([id,title]) =>
      '<button data-tab-ps="'+id+'" aria-pressed="'+(tab===id)+'">'+title+' <span>'+counts[id]+'</span></button>').join('');
    el('grades').innerHTML = '<span>考研等级</span>'+['',...levels].map(g =>
      '<button data-grade-ps="'+g+'" aria-pressed="'+(g?grades.includes(g):!grades.length)+'">'+(g||'全部')+'</button>').join('');
    const found = rows.findIndex(p => p.name===prefer);
    index = found>=0 ? found : Math.min(fallback,Math.max(0,rows.length-1));
    badge();annotate();
    if (preserve && previous && previous===rows[index]) render();
    else resetCard();
  }
  function resetCard() {
    revealed = always;
    exampleIndex = 0;
    if (rows[index]) cursors.set(scope(),rows[index].name);
    main.scrollTop = 0;
    render();
    const name = rows[index]?.name;
    if (lastSpoken !== name && name && auto && !quietStart && !document.hidden) speakWord(name);
    lastSpoken = name;
  }
  const button = (id,text,style='btn btn-secondary',disabled=false) =>
    '<button data-ps="'+id+'" class="'+style+'"'+(disabled?' disabled':'')+'>'+text+'</button>';
  function render() {
    const host = el('current'), p = rows[index];
    const history = '<div class="ps-history">'+button('undo','↶ 撤销','ps-link',!undo.length)+
      button('redo','↷ 重做','ps-link',!redo.length)+'</div>';
    if (!p) {
      const msg = tab==='pending'?'当前范围没有待背短语':tab==='starred'?'当前范围还没有收藏的短语':'当前范围没有「'+tabs[tab]+'」的短语';
      host.innerHTML = '<div class="ps-empty"><h2>'+msg+'</h2>'+
        (grades.length?button('all','查看全部等级'):'')+
        (tab!=='pending'?button('pending','返回待背'):button('mastered','查看已熟短语'))+'</div>'+history;
      return;
    }
    const name=p.name, fav=starred.has(name), st=status(name);
    const exam=books.includes(ky)&&p.grade;
    const examples=p.senses.flatMap(s=>s.examples);
    if(!exam)examples.sort((a,b)=>Number(/^(AI |EnglishCue)/.test(b.label))-Number(/^(AI |EnglishCue)/.test(a.label)));
    const labels=p.books.filter(id=>!books.length||books.includes(id)).map(id=>phraseBooks[id]);
    const meta=exam?'<span class="pb-grade">考研 '+p.grade+'</span>　真题正文 '+p.n+' 次 · 覆盖 '+p.years.length+' 年':
      '<span class="pb-grade">'+esc(p.priority)+'</span>　'+esc(labels.slice(0,3).join(' · '));
    const x=examples[exampleIndex];
    const ex=x?'<div class="ps-example"><div class="ps-row"><span>'+esc(x.label)+'</span>'+
      (examples.length>1?button('expand','换一句　'+(exampleIndex+1)+' / '+examples.length,'ps-link'):'')+'</div>'+
      '<p lang="en">'+x.parts.map((v,i)=>i%2?'<mark>'+esc(v)+'</mark>':esc(v)).join('')+'</p>'+
      (revealed?'<p class="ps-translation">'+esc(x.zh)+'</p>':'')+'</div>':'';
    host.innerHTML = '<div class="ps-row ps-meta"><div>'+(index+1)+' / '+rows.length+
      '　'+meta+
      (tab==='starred'?' · '+tabs[st]:'')+'</div><div>'+
      button('speak','🔊 发音','icon-btn')+button('favorite',fav?'★ 已收藏':'☆ 收藏',fav?'icon-btn fav-active':'icon-btn')+'</div></div>'+
      '<h1 lang="en" aria-live="polite">'+esc(name)+'</h1>'+
      '<div class="ps-sense">'+(revealed?'<div class="ps-row"><span>释义</span>'+button('reveal','隐藏中文','ps-link')+
      '</div><p>'+esc(kyOnly()?p.examZh:p.zh)+'</p>':button('reveal','显示释义与译文','ps-reveal'))+ex+'</div>'+
      '<div class="ps-row">'+button('detail','查看完整解析与辨析 ↗ <kbd>'+esc(keyHints.psDetail)+'</kbd>','ps-link')+history+'</div>'+
      '<div class="card-actions">'+button('prev','← 上一个','btn btn-secondary',rows.length<2)+
      button('defer',st==='deferred'?'恢复待背':'暂不背')+
      button('master',st==='mastered'?'取消标熟':tab==='starred'?'✓ 标熟':'✓ 标熟并移出','btn btn-master')+
      button('next','下一个 →','btn btn-primary',rows.length<2)+'</div>';
  }
  function apply(change, forward) {
    const {name}=change;
    const value = forward ? change.after : change.before;
    if (change.id==='favorite') {
      if (value) starred.add(name); else starred.delete(name);
    } else {
      mastered.delete(name); deferred.delete(name);
      if (value==='mastered') mastered.add(name);
      if (value==='deferred') deferred.add(name);
    }
    if (state.activeTab==='phrases') {
      const current=rows[index]?.name;
      rebuild(change.dialog && current!==name ? current : name,index,true);
    }
    save();
  }
  function toggleFavorite(name, dialog=false) {
    const before=starred.has(name);
    const change={id:'favorite',name,before,after:!before,dialog};
    undo.push(change); redo.length=0; apply(change,true);
  }
  function favoriteButton(name) {
    const b=document.createElement('button');
    b.type='button';
    b.id='ps-save-phrase';
    b.title='在「背短语 → 收藏」中复习';
    function sync() {
      b.textContent=starred.has(name)?'★ 已收藏':'☆ 收藏';
      b.setAttribute('aria-pressed',String(starred.has(name)));
    }
    b.onclick=e=>{e.stopPropagation();toggleFavorite(name,true);sync()};
    sync();
    return b;
  }
  function action(id) {
    if (id==='undo'||id==='redo') {
      const forward=id==='redo', change=(forward?redo:undo).pop();
      if(!change)return;
      (forward?undo:redo).push(change);
      apply(change,forward);
      showToast((forward?'已重做':'已撤销')+'「'+change.name+'」的操作');
      return;
    }
    if (id==='shuffle') { shuffle(); rebuild(null); save(); return }
    if (id==='all') { grades=[]; rebuild(); save(); return }
    if (id==='pending'||id==='mastered') { tab=id; rebuild(); save(); return }
    const p=rows[index];
    if (!p) return;
    const name=p.name;
    if (id==='prev'||id==='next') {
      index=(index+rows.length+(id==='next'?1:-1))%rows.length;
      resetCard(); save();
    } else if (id==='favorite') toggleFavorite(name);
    else if (id==='master'||id==='defer') {
      const before=status(name);
      const to=id==='master'?'mastered':'deferred';
      const after=before===to?'pending':to;
      const change={id,name,before,after};
      undo.push(change); redo.length=0; apply(change,true);
    } else if (id==='reveal') { revealed=!revealed; render() }
    else if (id==='speak') speakWord(name);
    else if (id==='detail') phraseBank.open(phraseCatalog.indexOf(p),0,books.includes(ky)&&p.grade?ky:'');
    else if (id==='expand') {
      const count=p.senses.reduce((n,s)=>n+s.examples.length,0);
      if(count>1){ exampleIndex=(exampleIndex+1)%count; render() }
      else action('detail');
    }
  }
  document.getElementById('view-phrases').addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.dataset.ps) return action(b.dataset.ps);
    if (b.dataset.tabPs) tab=b.dataset.tabPs;
    else if ('gradePs' in b.dataset) {
      const g=b.dataset.gradePs;
      grades=g?levels.filter(v=>v===g?!grades.includes(v):grades.includes(v)):[];
    } else return;
    rebuild(); save();
  });
  el('sort').onchange=e=>{ order=e.target.value; e.target.blur(); rebuild(); save() };
  el('zh').onchange=e=>{ always=revealed=e.target.checked; e.target.blur(); render(); save() };
  el('auto').onchange=e=>{ auto=e.target.checked; e.target.blur(); if(auto)action('speak');else window.speechSynthesis?.cancel();save() };
  const hints = {prev:'上一个',next:'下一个',reveal:'显隐中文',expand:'例句',speak:'发音',favorite:'收藏',defer:'暂不背',master:'标熟',undo:'撤销',redo:'重做',lookup:'查短语'};
  function shortcuts(keys,label,openHelp) {
    keyHints=Object.fromEntries(Object.entries(keys).map(([id,key])=>[id,label(key).replace('Option','Alt')]));
    annotate();
    const detailKey=el('current').querySelector('[data-ps="detail"] kbd');
    if(detailKey)detailKey.textContent=keyHints.psDetail;
    el('hints').innerHTML=Object.entries(hints).map(([id,title])=>'<span><kbd>'+esc(label(keys[id]).replace('Option','Alt'))+'</kbd> '+title+'</span>').join('');
    el('hints').insertAdjacentHTML('beforeend','<button class="phrase-key-help">全部快捷键 <kbd>F1</kbd></button>');
    el('hints').lastChild.onclick=openHelp;
  }
  function menuKey(e,shortcut){
    if(el('book').getAttribute('aria-expanded')!=='true')return false;
    const keys=[...el('books').querySelectorAll('button')];
    const index=keys.indexOf(e.target);
    const combo=(e.ctrlKey?'Ctrl+':'')+(e.shiftKey?'Shift+':'')+(e.key.length===1?e.key.toUpperCase():e.key);
    if(e.altKey||e.metaKey)return false;
    if(e.key==='Escape'||combo===shortcut){
      closeMenus();el('book').focus();
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      const step=e.key==='ArrowDown'?1:-1;
      keys[index<0?(step>0?0:keys.length-1):(index+step+keys.length)%keys.length].focus();
    }else if(e.key==='Home'||e.key==='End')keys[e.key==='Home'?0:keys.length-1].focus();
    else if(index>=0&&(e.key===' '||e.key==='Enter')){
      if(!e.repeat)keys[index].click();
    }else return false;
    e.preventDefault();return true;
  }
  function handle(e,id) {
    if(!Object.hasOwn(hints,id)&&!Object.hasOwn(tabKeys,id)&&
       !['psDetail','psShuffle','psChinese','psAuto','phraseBooks','phraseOrder'].includes(id)&&!/^grade[0-5]$/.test(id))return;
    e.preventDefault();
    if(e.repeat)return;
    if(id==='lookup')return phraseBank.open();
    if(id==='psDetail')return action('detail');
    if(id==='psChinese'||id==='psAuto')return el(id==='psChinese'?'zh':'auto').click();
    if(id==='phraseBooks'){
      el('book').click();
      return el('books').querySelector('[aria-pressed=true]').focus();
    }
    if(id==='phraseOrder'){
      const s=el('sort');
      s.selectedIndex=(s.selectedIndex+1)%s.options.length;
      return s.onchange({target:s});
    }
    if(id==='psShuffle'){
      order=el('sort').value='shuffle';
      return action('shuffle');
    }
    if(Object.hasOwn(tabKeys,id))return el('tabs').querySelector('[data-tab-ps="'+tabKeys[id]+'"]').click();
    if(id.startsWith('grade')){
      if(el('grades').hidden)return showToast('请先选择考研短语库');
      return el('grades').querySelectorAll('button')[Number(id.slice(-1))].click();
    }
    action(id);
  }
  return {init,shortcuts,handle,menuKey,hints,favoriteButton,enter:()=>{lastSpoken=null;rebuild()},flush:()=>tail};
})();
