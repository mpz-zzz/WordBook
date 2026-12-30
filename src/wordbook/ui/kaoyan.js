// NETEM vocabulary is a view on the existing deck. Leave normal study sessions intact.
const kyExam = (() => {
  const {grades, examples, phrases, prefixes, special} = kyExamData;
  const prefKey = "ky32_study_view";
  const modes = {all:"不限",priority:"按真题重要性",new:"真题补充词",cetAdded:"四六级补入词",core:"核心词 · S / A",
    focus:"先背重点",later:"低优先级",S:"S 级",A:"A 级",B:"B 级",C:"C 级",D:"D 级"};
  const low = w => (w || "").toLowerCase();
  const get = (d,k) => Object.hasOwn(d,k) ? d[k] : null;
  const escape = s => escapeHtml(String(s));
  let prefs={};
  const chosen = () => state.activeBook==="ALL" || state.activeBook.split(",").includes("KaoYan");
  function mode(){
    const id=prefs[state.activeBook]?.filter;
    return chosen() && Object.hasOwn(modes,id) ? id : "all";
  }
  const active = () => mode()!=="all";
  function init(settings){
    if(settings.resume_study!=="0")try{prefs=JSON.parse(settings[prefKey]||"{}")||{};}catch{}
    const select=byId("ky-filter");
    for (const [key,label] of Object.entries(modes)) select.add(new Option(label,key));
    select.onchange=()=>change(select.value);
    byId("ky-open").onclick=()=>openLibrary("");
    byId("ky-close").onclick=()=>byId("ky-library").close();
    byId("ky-find").oninput=searchLibrary;
  }
  function change(id,reset=false,order=state.orderMode){
    closeMenus();
    return navigate(async()=>{
      resetHistory(); studyReady=false;state.peek=null;
      prefs[state.activeBook]={...prefs[state.activeBook],filter:id};
      await api().update_setting(prefKey,JSON.stringify(prefs));
      await loadStudyWords({...studyContext(),order,...(reset?{letter:"ALL",relation:"ALL"}:{})});
    });
  }
  function sync(chip){
    byId("ky-filter-line").hidden=!chosen();
    byId("ky-filter").value=mode();
    const studying=state.activeTab==="study" && active();
    if(studying) chip(modes[mode()],()=>change("all"));
    if(studying && mode()==="priority"){
      byId("reshuffle").disabled=true;
      byId("study-summary").textContent=bookLabel(state.activeBook)+" · 真题重要性 · "+(state.studyMode==="card"?"卡片":"速览");
      document.querySelectorAll("[data-order]").forEach(b=>{b.classList.remove("active");b.setAttribute("aria-pressed","false");});
    }
  }
  function deck(words){
    const id=mode();
    if(id==="all")return words;
    const grade=w=>get(grades,low(w.head_word));
    const result=words.filter(w=>{
      const g=grade(w);
      if(id==="focus")return !g?.[4];
      if(id==="priority")return true;
      if(!g)return false;
      if(id==="new")return g[5];
      if(id==="cetAdded")return g[6]===1;
      if(id==="core")return g[0]==="S" || g[0]==="A";
      if(id==="later")return g[4];
      return g[0]===id;
    });
    if(id==="priority")result.sort((a,b)=>(grade(b)?.[1]??-1)-(grade(a)?.[1]??-1));
    return result;
  }
  const key=()=>[mode(),state.orderMode,state.activeLetter,state.activeRelationFilter].join("/");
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
    const html=badge(word);if(!html)return;
    const old=Array.from(host.children).find(n=>n.textContent.trim()==="考研");
    if(old)old.outerHTML=html;else host.insertAdjacentHTML("beforeend",html);
  }
  function badge(word){
    const g=get(grades,low(word.head_word));if(!g)return "";
    const text="考研 "+g[0]+(g[5]?" · 补充":"");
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
    if(seq)[term,meaning,ev]=items[byForm.get(seq.join(" "))];
    else {
      const next=token.node.nextSibling?.textContent||"";
      if(!/^[-‐‑]$/.test(next))return;
      const prefix=prefixes.find(p=>low(p[0])===norm(token.raw)+"-");
      if(!prefix)return;[term,meaning]=prefix;
    }
    const el=document.createElement("button");el.type="button";el.className="ky-context r-meaning";
    el.innerHTML='<b>'+escape(term)+'</b> '+escape(meaning);
    el.title="查看搭配与释义";el.onclick=()=>openLibrary(term);pane.append(el);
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
    const k=low(word?.head_word);
    return !!(get(grades,k)||get(examples,k)||groups.has(k));
  }
  function render(word,host){
    const k=low(word.head_word),g=get(grades,k),ev=get(examples,k)||[],pairs=groups.get(k)||[];
    if(!available(word))return;
    const panel=document.createElement("div");panel.className="extra-section ky-examples";
    panel.innerHTML='<div class="ky-src">考研真题'+(g?' · '+g[0]+' 级 · '+g[2]+' 次 / '+g[3]+' 年':'')+'</div>'+
      (get(kyExamData.notes,k)?'<div class="ky-static">补充义　'+escape(kyExamData.notes[k])+'</div>':'')+
      ev.map(example).join("")+pairs.map(i=>itemHTML(items[i])).join("");
    const btn=document.createElement("button");btn.type="button";btn.className="text-btn";btn.textContent="查真题搭配与前缀 →";
    btn.onclick=()=>openLibrary("");panel.append(btn);host.querySelector("summary").after(panel);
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
  return {init,sync,mode,active,change,save,restore,deck,decorate,context,available,render};
})();
