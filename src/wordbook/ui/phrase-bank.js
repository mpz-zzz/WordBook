const phraseBank = (() => {
  const $=id=>document.getElementById('pb-'+id);
  const dialog=$('dialog'), q=$('q'), list=$('list'), detail=$('detail'), sort=$('sort');
  const esc=v=>escapeHtml(String(v??''));
  const norm=v=>v.toLowerCase().trim().replace(/\s+/g,' ');
  const names=new Map(), heads=new Map(), levels=new Set();
  const book=$('book'), ky='kaoyan_preserved', dict='dictionary';
  let keys={};
  function annotate(){
    $('levels').querySelectorAll('button').forEach((b,i)=>b.title=b.textContent+' ('+keys['grade'+i]+')');
    const star=$('dialog').querySelector('#ps-save-phrase');
    if(star)star.title='在背短语的收藏中复习 ('+keys.pbFavorite+')';
    detail.querySelectorAll('summary').forEach(s=>s.title='展开或收起全部解析 ('+keys.pbExpand+')');
    const back=detail.querySelector('[data-step=back]');
    if(back)back.title='返回 ('+keys.pbBack+')';
  }
  function shortcuts(active,label){
    keys=Object.fromEntries(Object.entries(active).map(([id,k])=>[id,label(k)]));
    $('open').querySelector('kbd').textContent=keys.phraseBank;
    $('open').title='打开短语库，阅读时可选中英文直接查询 ('+keys.phraseBank+')';
    $('open').setAttribute('aria-keyshortcuts',active.phraseBank.replace('Ctrl','Control'));
    q.title='搜索短语 (Ctrl+F)';
    book.title='选择短语库 ('+keys.phraseBooks+')';
    sort.title='切换排序 ('+keys.phraseOrder+')';
    annotate();
  }
  const isExam=()=>book.value===ky;
  const levelOf=p=>isExam()?p.grade:p.priority;
  const inScope=p=>{
    if(book.value===dict)return !!p.lookup;
    if(book.value && !p.books?.includes(book.value))return false;
    return !levels.size||levels.has(levelOf(p));
  };
  book.add(new Option('全部短语',''));
  for(const [id,title] of Object.entries(phraseBooks))book.add(new Option(title,id));
  book.add(new Option('仅查词典',dict));
  function setScope(id='',values=[],order='all'){
    book.value=id;
    book.classList.toggle('filtered',!!id);
    const dictionary=id===dict;
    const choices=isExam()?[...'SABCD']:dictionary?[]:['核心','常用','拓展'];
    const label=isExam()?'考研等级':'学习优先级';
    levels.clear();
    for(const value of values)if(choices.includes(value))levels.add(value);
    $('levels').hidden=dictionary;
    $('levels').setAttribute('aria-label',label+'，可多选');
    $('levels').innerHTML='<span>'+label+'</span>'+['',...choices].map(g=>
      '<button type="button" data-pblevel="'+g+'">'+(g||'全部')+'</button>').join('');
    for(const opt of sort.options){
      opt.hidden=opt.disabled=!isExam()&&!['all','alpha'].includes(opt.value);
    }
    sort.value=Array.from(sort.options).some(o=>!o.disabled&&o.value===order)?order:'all';
    sort.hidden=dictionary;
    $('source').textContent=isExam()?'频次仅统计考研真题正文，完形频次含非设空处':
      dictionary?'词典条目仅供查询，不计入背诵进度':'通用例句含 AI 原创及 EnglishCue（CC BY 4.0）';
  }
  let rows=[], selected=null, history=[], fields, highlighted=[];
  for(const [id,p] of phraseCatalog.entries()){
    if(!p.grade)continue;
    names.set(norm(p.name),id);
    for(const h of new Set(p.head.map(norm))){
      if(!heads.has(h))heads.set(h,[]);
      heads.get(h).push(id);
    }
  }
  const tier=g=>'<span class="pb-grade">'+esc(g)+' 级</span>';
  const catalog=phraseCatalog.concat(phraseLookup.map(([name,zh])=>({name,zh,lookup:true,related:[],aliases:[],senses:[],head:[],n:0,years:[],counts:[0,0,0,0]})));
  const high=i=>catalog[i];
  function links(panel,key){
    const ids=heads.get(key);
    if(!ids?.length)return;
    const box=document.createElement('div');
    box.className='pb-card-links';
    box.innerHTML='<div class="ky-src">考研短语 · '+ids.length+' 条</div>'+
      ids.slice().sort((a,b)=>high(b).n-high(a).n).map(id=>{
        const p=high(id);
        return '<button type="button" data-id="'+id+'"><strong>'+esc(p.name)+'</strong>'+tier(p.grade)+'<span>'+esc(p.examZh)+'</span></button>';
      }).join('');
    box.onclick=e=>{const b=e.target.closest('button');if(b)open(+b.dataset.id,0,ky)};
    panel.append(box);
  }
  // Only use the audited sense when the paragraph and the original offsets agree.
  function context(pane,t){
    highlighted.forEach(n=>n.classList.remove('pb-reading'));
    highlighted=[];
    const para=t.node?.parentElement;
    const matches=phraseContexts.get(para?.textContent);
    if(!matches)return;
    const contains=(spans,start)=>spans.some(([a,b])=>a<=start && start<b);
    const found=matches.filter(([,s,spans])=>contains(spans,t.start));
    if(!found.length)return false;
    found.sort((a,b)=>high(b[0]).name.length-high(a[0]).name.length);
    for(const [id,sid,spans] of found){
      const p=high(id),sense=p.senses[sid],btn=document.createElement('button');
      btn.type='button';btn.className='ky-context r-meaning';
      btn.innerHTML='<b>'+esc(p.name)+'</b>　'+esc(sense.meaning)+' ›';
      btn.title='查看考研短语解析与真题例句';
      btn.onclick=()=>open(id,sid,ky);
      pane.append(btn);
      for(const node of para.querySelectorAll('.r-token')){
        if(contains(spans,node.__pbStart ??= nodeStart(node))){
          node.classList.add('pb-reading');highlighted.push(node);
        }
      }
    }
    return true;
  }
  function nodeStart(node){
    let off=0;
    for(let n=node.previousSibling;n;n=n.previousSibling)off+=n.textContent.length;
    return off;
  }
  function sample(x){
    return '<section class="pb-ex"><small title="'+(x.label.startsWith('EnglishCue')?'English teaching datasets by EnglishCue · https://englishcue.app/datasets · CC BY 4.0 · 已添加中文解析及高亮':'')+'">'+esc(x.label)+'</small><p lang="en">'+
      x.parts.map((part,j)=>j%2?'<mark>'+esc(part)+'</mark>':esc(part)).join('')+'</p><p>'+esc(x.zh)+'</p>'+
      '<details><summary>句中义　'+esc(x.sense)+'</summary><div>'+esc(x.why)+'</div><div lang="en">'+esc(x.syntax)+'</div></details></section>';
  }
  function meaning(s,index,active){
    const line=(label,v)=>v?'<p><b>'+label+'</b>'+esc(v)+'</p>':'';
    return '<details class="pb-meaning" '+(index===active?'open':'')+'><summary>'+
      esc(s.meaning)+(s.exam?'':' <small>一般用法</small>')+'</summary><div class="pb-use">'+
      '<div lang="en">'+esc(s.pattern)+'</div>'+line('用法',s.usage)+line('判断',s.clue)+line('提示',s.tip)+'</div>'+
      s.examples.map(sample).join('')+'</details>';
  }
  function show(id,active=0){
    if(detail.contains(document.activeElement))q.focus({preventScroll:true});
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    selected=id;
    const p=high(id);
    if(!p){
      detail.textContent='当前范围没有匹配的短语。';
      if(book.value||levels.size)detail.insertAdjacentHTML('beforeend','<button class="pb-reset" data-reset>在全部短语中查找</button>');
      return;
    }
    const pos=rows.indexOf(id);
    if(pos>=loaded)append(pos+1);
    const cur=list.querySelector('[data-id="'+id+'"]');
    if(cur){cur.setAttribute('aria-current','true');cur.scrollIntoView({block:'nearest'})}
    const meta=p.lookup?'词典参考 · 仅供查询':isExam()?tier(p.grade)+'　考研正文 '+p.n+' 次 · 覆盖 '+p.years.length+' 年':
      '<span class="pb-grade">'+esc(p.priority)+'</span>　'+p.books.filter(k=>!book.value||k!==ky).map(k=>phraseBooks[k]).join(' · ');
    const cross=p.related.map(([name,note,target])=>'<p>'+(Number.isInteger(target)?
      '<button type="button" data-link="'+target+'">'+esc(name)+' ↗</button>':'<b>'+esc(name)+'</b>')+'　'+esc(note)+'</p>').join('');
    detail.innerHTML='<div class="pb-line"><div>'+meta+'</div><div>'+
      (history.length?'<button data-step="back">返回</button>':'')+
      '<button aria-label="上一条" data-step="-1" '+(pos<=0?'disabled':'')+'>←</button>'+
      '<button aria-label="下一条" data-step="1" '+(pos<0||pos===rows.length-1?'disabled':'')+'>→</button></div></div>'+
      '<h2 lang="en">'+esc(p.name)+'</h2><p class="pb-zh">'+esc(p.zh)+'</p>'+
      (isExam()?'<div class="pb-stats" title="'+esc(p.years.join('、'))+'">'+p.counts.map((n,i)=>'<span>'+['阅读 A','完形','新题型','翻译'][i]+' '+n+'</span>').join('')+'</div>':'')+
      p.senses.map((s,i)=>meaning(s,i,active)).join('')+
      (cross?'<div class="pb-cross"><h3>相关表达与辨析</h3>'+cross+'</div>':'');
    if(!p.lookup)detail.querySelector('.pb-line > div:last-child').prepend(phraseStudy.favoriteButton(p.name));
    annotate();
    detail.scrollTop=0;
  }
  let loaded=0;
  function append(end=loaded+80){
    if(loaded>=rows.length)return;
    const part=rows.slice(loaded,end);
    loaded+=part.length;
    list.insertAdjacentHTML('beforeend',part.map(i=>{
      const p=high(i), label=p.lookup?'词典':isExam()?'考研 '+p.grade+' · '+p.n+' 次':p.priority;
      return '<button type="button" data-id="'+i+'"><span>'+esc(label)+'</span><strong>'+esc(p.name)+'</strong><small>'+esc(p.zh)+'</small></button>';
    }).join(''));
  }
  list.onscroll=()=>{if(list.scrollTop+list.clientHeight>=list.scrollHeight-240)append()};
  function search(preferred,sense){
    const query=norm(q.value);
    if(query&&!fields)fields=catalog.map(p=>norm([p.name,...p.head,...p.aliases,p.zh,
      ...p.senses.flatMap(s=>[s.meaning,...s.examples.flatMap(x=>[x.parts.join(''),x.zh,x.sense])])].join('\n')));
    const rank=p=>!query?0:norm(p.name)===query||p.aliases.some(s=>norm(s)===query)?4:norm(p.name).startsWith(query)?3:
      norm(p.name).includes(query)?2:p.zh.includes(query)?1:0;
    const weight=p=>sort.value==='freq'?p.n:sort.value==='years'?p.years.length:sort.value==='cloze'?p.counts[1]:0;
    rows=[];
    const ranks=new Uint8Array(catalog.length);
    const pool=book.value===dict||(!book.value&&!levels.size&&query)?catalog:phraseCatalog;
    pool.forEach((p,i)=>{
      if(inScope(p)&&(!query||fields[i].includes(query))){
        rows.push(i);ranks[i]=rank(p)*2+(p.lookup?0:1);
      }
    });
    const priority={核心:3,常用:2,拓展:1};
    rows.sort((a,b)=>ranks[b]-ranks[a]||(high(a).lookup?a-b:
      (sort.value==='all'?priority[high(b).priority]-priority[high(a).priority]:weight(high(b))-weight(high(a)))||high(a).name.localeCompare(high(b).name)));
    $('count').textContent=query||levels.size||book.value?rows.length+' 条':'可背 '+phraseCatalog.length+' 条 · 可搜索词典 '+phraseLookup.length+' 条';
    loaded=0;list.replaceChildren();append();
    for(const b of $('levels').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.pblevel?levels.has(b.dataset.pblevel):!levels.size));
    if(!rows.length)annotate();
    list.scrollTop=0;
    show(rows.includes(preferred)?preferred:rows[0],sense);
  }
  function open(id,sense,scope=''){
    closeMenus();setScope(scope);history=[];q.value='';
    const selection=getSelection();
    if(id==null && state.activeTab==='reader' && selection?.rangeCount && !selection.isCollapsed){
      const range=selection.getRangeAt(0);
      const node=range.startContainer;
      const block=(node.nodeType===1?node:node.parentElement)?.closest('#r-title,.r-en');
      if(block?.contains(range.endContainer)){
        const phrase=range.toString().trim().replace(/\s+/g,' ').replace(/[.,;:!?]+$/,'');
        if(phrase.length<=120 && /[a-z]/i.test(phrase))q.value=phrase;
      }
    }
    if(!dialog.open)dialog.showModal();
    search(id,sense);q.focus();q.select();
  }
  function move(step){
    const i=rows.indexOf(selected);
    if(i>=0&&rows[i+step]!=null)show(rows[i+step]);
  }
  book.onchange=()=>{history=[];setScope(book.value);search()};
  $('levels').onclick=e=>{
    const g=e.target.dataset.pblevel;
    if(g===undefined)return;
    if(!g)levels.clear();else if(levels.has(g))levels.delete(g);else levels.add(g);
    history=[];search();
  };
  $('open').onclick=()=>open();
  $('close').onclick=()=>dialog.close();
  q.oninput=sort.onchange=()=>{history=[];search()};
  list.onclick=e=>{const b=e.target.closest('button');if(b){history=[];show(+b.dataset.id)}};
  detail.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-reset')){
      setScope();history=[];search();q.focus();
    }else if(b.dataset.link){
      history.push([selected,q.value,book.value,[...levels],sort.value]);
      const target=+b.dataset.link;
      q.value='';
      if(!inScope(high(target)))setScope(high(target).books.includes(book.value)?book.value:'');
      search(target);
    }else if(b.dataset.step==='back'){
      const [id,query,scope,grades,order]=history.pop();q.value=query;setScope(scope,grades,order);search(id);
    }else move(Number(b.dataset.step));
  };
  function handle(id){
    if(id==='phraseBank')return dialog.close();
    if(id==='phraseBooks'){
      if(document.activeElement===book)q.focus();
      else book.focus();
    }else if(id==='phraseOrder'&&!sort.hidden){
      const options=Array.from(sort.options).filter(o=>!o.disabled);
      sort.value=options[(options.indexOf(sort.selectedOptions[0])+1)%options.length].value;
      sort.dispatchEvent(new Event('change'));
    }else if(id.startsWith('grade')&&!$('levels').hidden){
      $('levels').querySelectorAll('button')[Number(id.slice(-1))]?.click();
    }else if(id==='pbFavorite')detail.querySelector('#ps-save-phrase')?.click();
    else if(id==='pbExpand'){
      const sections=Array.from(detail.querySelectorAll('details'));
      const expand=sections.some(s=>!s.open);
      for(const s of sections)s.open=expand;
      detail.scrollTop=0;
    }else if(id==='pbRelated'){
      const links=Array.from(detail.querySelectorAll('[data-link]'));
      if(links.length)links[(links.indexOf(document.activeElement)+1)%links.length].focus();
    }else if(id==='pbBack')detail.querySelector('[data-step=back]')?.click();
    else if(id==='pbReset'){
      history=[];setScope();search();q.focus();
    }
  }
  dialog.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229||e.altKey||e.metaKey||e.defaultPrevented)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dialog.close();return}
    if(e.shiftKey)return;
    if(e.ctrlKey){
      if(e.key.toLowerCase()==='f'){e.preventDefault();q.focus();q.select()}
      return;
    }
    if(e.target===sort||e.target===book){
      if(e.key==='Enter'){e.preventDefault();q.focus()}
      return;
    }
    if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();move(e.key==='ArrowUp'?-1:1)}
    if(['PageUp','PageDown'].includes(e.key)){
      e.preventDefault();detail.scrollTop+=(detail.clientHeight-36)*(e.key==='PageUp'?-1:1);
    }
  });
  return {open,links,context,shortcuts,handle,has:k=>heads.has(k),covers:k=>names.has(norm(k))||k==='short of'};
})();
