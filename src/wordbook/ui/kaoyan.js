// NETEM vocabulary is a view on the existing deck. Leave normal study sessions intact.
const kyExam = (() => {
  const {grades, examples, phrases, prefixes, special} = kyExamData;
  const prefKey = "ky32_study_view";
  const levels = [..."SABCD"];
  const low = w => (w || "").toLowerCase();
  const get = (d,k) => Object.hasOwn(d,k) ? d[k] : null;
  const escape = s => escapeHtml(String(s));
  let prefs={};
  const chosen = () => state.activeBook.split(",").includes("KaoYan");
  function visible(){
    return state.activeTab === "reader" ? reading.usesKaoYan() : chosen();
  }
  function mode(){
    if(!chosen())return "all";
    const id=prefs[state.activeBook]?.filter;
    if(id==="core")return "S,A";
    if(typeof id!=="string")return "all";
    const selected=id.split(",");
    return levels.filter(g=>selected.includes(g)).join(",") || "all";
  }
  const active = () => mode()!=="all";
  let pending=null;
  function init(settings){
    if(settings.resume_study!=="0")try{prefs=JSON.parse(settings[prefKey]||"{}")||{};}catch{}
    const host=byId("ky-filter");
    for(const grade of levels){
      const b=document.createElement("button");
      b.type="button";b.className="alpha-pill";b.textContent=grade;
      b.dataset.grade=grade;b.setAttribute("aria-label",grade+" 级");
      b.onclick=()=>change(grade);
      host.append(b);
    }
    byId("ky-close").onclick=()=>byId("ky-library").close();
    byId("ky-find").oninput=searchLibrary;
  }
  function paint(){
    const value=pending?.book===state.activeBook?pending.value:mode();
    for(const b of byId("ky-filter").children){
      const on=value.split(",").includes(b.dataset.grade);
      b.classList.toggle("active",on);
      b.setAttribute("aria-pressed",String(on));
    }
  }
  function change(grade,reset=false){
    const book=state.activeBook;
    const current=pending?.book===book?pending.value:mode();
    const next=grade==="all"?"ALL":toggleSelection(current==="all"?"ALL":current,grade,levels);
    const request={book,value:next==="ALL"?"all":next};
    pending=request;
    paint();
    return navigate(async()=>{
      if(pending!==request)return;
      try{
        if(state.activeBook!==book || state.activeTab!=="study")return;
        const updated={...prefs,[book]:{filter:request.value}};
        await api().update_setting(prefKey,JSON.stringify(updated));
        prefs=updated;
        resetHistory();
        await loadStudyWords({...studyContext(),...(reset?{letter:"ALL"}:{})});
      }finally{
        if(pending===request)pending=null;
        paint();
      }
    });
  }
  async function clearGrades(){
    if(!Object.keys(prefs).length)return;
    await api().update_setting(prefKey,"{}");
    prefs={};
  }
  function sync(){
    byId("ky-filter-line").hidden=!chosen();
    paint();
  }
  function deck(words){
    if(!active())return words;
    const selected=new Set(mode().split(","));
    return words.filter(w=>w.books.includes("KaoYan") && selected.has(get(grades,low(w.head_word))?.[0]));
  }
  const key=()=>[mode(),state.orderMode,state.activeLetter,"ALL"].join("/");
  function save(args){
    const p=prefs[state.activeBook];
    p.keys={...p.keys,[key()]:args.slice(4)};
    const names=Object.keys(p.keys);
    if(names.length>25)delete p.keys[names[0]];
    return JSON.stringify(prefs);
  }
  function restore(result){
    if(!active())return;
    result.words=deck(result.words);
    const last=prefs[state.activeBook].keys?.[key()];
    if(last)result.mode=last[0];
    result.scroll=last?.[3]||0;result.limit=last?.[4]||80;
    const pos=last?result.words.findIndex(w=>w.head_word===last[1]):-1;
    result.index=pos>=0?pos:Math.max(0,Math.min(result.words.length-1,last?.[2]||0));
  }
  function decorate(host,word){
    if(!visible())return;
    const html=badge(word);if(!html)return;
    const old=Array.from(host.children).find(n=>n.textContent.trim()==="考研");
    if(old)old.outerHTML=html;else host.insertAdjacentHTML("beforeend",html);
  }
  function badge(word){
    const g=get(grades,low(word.head_word));if(!g)return "";
    const text="考研 "+g[0];
    return '<span class="ky-tag" title="1998–2026 真题 · '+g[2]+' 次 / '+g[3]+' 年 · 分级仅供参考">'+text+'</span>';
  }
  const groups=new Map(),byForm=new Map(),formsByFirst=new Map();
  function add(key,idx){
    if(!groups.has(key))groups.set(key,[]);
    if(!groups.get(key).includes(idx))groups.get(key).push(idx);
  }
  const norm=s=>low(s).replace(/[‐‑–—]/g,"-");
  const chunks=s=>norm(s).match(/[a-z]+/g)||[];
  const items=phrases.concat(special.filter(([n])=>!phrases.some(([w])=>low(w)===low(n))).map(([w,d])=>[w,d,[],[]]));
  items.forEach(([term,meaning,ev,forms],i)=>{
    const parts=chunks(term);
    for(const k of parts)if(!["a","an","the","be","sb","sth","to","of","in","on","for","and","with"].includes(k))add(k,i);
    for(const f of [term,...forms]){
      const t=chunks(f); if(t.length<2)continue;
      if(t[0]==="be" && t.length>2)t.shift();
      const id=t.join(" ");
      if(!byForm.has(id))byForm.set(id,i);
      for(let j=0;j<t.length;j++){
        if(!formsByFirst.has(t[j]))formsByFirst.set(t[j],[]);
        formsByFirst.get(t[j]).push([t,j]);
      }
    }
  });
  function context(pane,token,tokens){
    if(!visible())return;
    const annotated=phraseBank.context(pane,token);
    if(annotated===true)return;
    const index=tokens.indexOf(token);
    if(index<0)return;
    const matches=[];
    for(const [seq,off] of formsByFirst.get(norm(token.raw))||[]){
      const part=tokens.slice(index-off,index-off+seq.length);
      if(index<off || part.length!==seq.length || !part.every((tok,i)=>tok.p===token.p &&
        norm(tok.raw)===seq[i] && (!i || /^[\s‐‑–-]+$/.test(part[i-1].node?.nextSibling?.textContent||""))))continue;
      matches.push(seq);
    }
    const seq=matches.sort((a,b)=>b.length-a.length)[0];
    let term,meaning,ev;
    if(seq && annotated!==false)[term,meaning,ev]=items[byForm.get(seq.join(" "))];
    else {
      const next=token.node.nextSibling?.textContent||"";
      if(!/^[-‐‑]$/.test(next))return;
      const prefix=prefixes.find(p=>low(p[0])===norm(token.raw)+"-");
      if(!prefix)return;[term,meaning]=prefix;
    }
    const el=document.createElement("button");el.type="button";el.className="ky-context r-meaning";
    el.innerHTML='<b>'+escape(term)+'</b> '+escape(meaning);
    el.title="查看搭配与真题例句";el.onclick=()=>openLibrary(term);pane.append(el);
  }
  function example([src,en,zh]){
    return '<div class="ky-example"><div class="ky-src">'+escape(src)+(zh?'　'+escape(zh):'')+'</div><div class="ky-en">'+escape(en)+'</div></div>';
  }
  function itemHTML([term,zh,ev]){
    const summary='<b>'+escape(term)+'</b>　'+escape(zh);
    if(!ev.length)return '<div class="ky-static">'+summary+'</div>';
    return '<details class="ky-pair"><summary>'+summary+'</summary>'+ev.map(example).join("")+'</details>';
  }
  function available(word){
    if(!visible())return false;
    const k=low(word?.head_word);
    return !!(get(grades,k)||get(examples,k)||groups.has(k)||phraseBank.has(k));
  }
  function render(word,host){
    const k=low(word.head_word),g=get(grades,k),ev=get(examples,k)||[],pairs=groups.get(k)||[];
    if(!available(word))return;
    const panel=document.createElement("div");panel.className="extra-section ky-examples";
    panel.innerHTML='<div class="ky-src">考研真题'+(g?' · '+g[0]+' 级 · '+g[2]+' 次 / '+g[3]+' 年':'')+'</div>'+
      (get(kyExamData.notes,k)?'<div class="ky-static">真题释义　'+escape(kyExamData.notes[k])+'</div>':'')+
      ev.map(example).join("")+pairs.filter(i=>!phraseBank.covers(items[i][0])).map(i=>itemHTML(items[i])).join("");
    phraseBank.links(panel,k);
    host.querySelector("summary").after(panel);
  }
  function openLibrary(query){
    closeMenus();const dialog=byId("ky-library"),field=byId("ky-find");
    field.value=query;searchLibrary();
    if(!dialog.open)dialog.showModal();field.focus();field.select();
    if(query && byId("ky-results").firstElementChild?.matches("details"))byId("ky-results").firstElementChild.open=true;
  }
  function searchLibrary(){
    const q=norm(byId("ky-find").value.trim());
    const list=items.filter(([n,m,,forms])=>[n,m,...forms].some(x=>norm(x).includes(q)));
    if(q)list.sort((a,b)=>Number(norm(b[0])===q)-Number(norm(a[0])===q));
    const pref=prefixes.filter(([n,m])=>norm(n+" "+m).includes(q));
    const el=byId("ky-results");
    el.innerHTML=list.map(itemHTML).join("")+pref.map(([p,m,x])=>'<div class="ky-static"><b>'+escape(p)+'</b>　'+escape(m)+'<div class="ky-src">'+escape(x.join(" · "))+'</div></div>').join("");
    if(!el.children.length)el.textContent="没有匹配的搭配或前缀";
    el.scrollTop=0;
  }
  return {init,sync,visible,mode,active,change,clearGrades,save,restore,deck,decorate,context,available,render};
})();
