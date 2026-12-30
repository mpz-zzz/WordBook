// A favorite belongs to one spelling and its lemma. It never modifies word_progress.
const formStars = (() => {
  const setting="reading_form_favorites_v1";
  const norm=s=>s.trim().toLowerCase().replaceAll("’","'");
  const id=(raw,base)=>JSON.stringify([norm(raw),norm(base)]);
  const key=row=>id(row.raw,row.base);
  const ui=id=>document.getElementById("forms-"+id);
  const node=(tag,cls,text="")=>{
    const n=document.createElement(tag);
    n.className=cls;
    n.textContent=text;
    return n;
  };
  function button(cls,text,click){
    const b=node("button",cls,text);
    b.type="button"; b.onclick=click;
    return b;
  }
  let rows=new Map(), byBase=new Map(), unavailable=false;
  function index(){
    byBase=new Map();
    for(const item of rows.values()){
      const base=norm(item.base);
      if(!byBase.has(base)) byBase.set(base,[]);
      byBase.get(base).push(item);
    }
    ui("count").textContent=rows.size;
    byId("link-forms-count").textContent=rows.size;
  }
  function init(saved){
    try{
      const all=JSON.parse(saved[setting]??"[]");
      if(!Array.isArray(all) || !all.every(r=>r && ["raw","base","title","sentence"].every(k=>typeof r[k]==="string")
          && Number.isInteger(r.article) && Number.isInteger(r.p) && Number.isInteger(r.start))) throw Error();
      rows=new Map(all.map(r=>[key(r),r]));
    }catch{ unavailable=true; }
    index();
    ui("open").onclick=()=>open();
    ui("close").onclick=()=>ui("dialog").close();
    ui("find").oninput=()=>{
      ui("find").dataset.base="";
      ui("list").scrollTop=0;
      render();
    };
    ui("undo").onclick=()=>queueChange("undo");
  }
  function has(raw,base){return !!base && rows.has(id(raw,base));}
  function makeChange(item){
    const previous=rows.get(key(item));
    return {kind:"formStar",word:item,previous};
  }
  async function apply(change,undo){
    if(unavailable) throw Error("Cannot overwrite unreadable word forms");
    const row=change.previous||change.word;
    const keep=undo?!!change.previous:!change.previous;
    const next=new Map(rows);
    if(keep) next.set(key(row),row);
    else next.delete(key(row));
    const json=JSON.stringify([...next.values()].sort((a,b)=>a.time-b.time));
    const saved=await api().update_setting(setting,json);
    if(saved[setting]!==json) throw Error("Word form save failed");
    rows=next; index();
    return (keep?"已收藏变形「":"已取消收藏变形「")+row.raw+"」";
  }
  function sync(row){
    if(state.activeTab==="reader") reading.syncForms();
    if(state.activeTab==="study" && currentCard()) card(currentCard().head_word);
    for(const host of document.querySelectorAll(".row-forms")) links(host,host.dataset.base);
    if(state.activeTab==="favorite") summary();
    if(ui("dialog").open) render();
    if(state.activeTab==="relations") personalLinks.syncForm(row);
  }
  function links(host,spelling){
    host.dataset.base=spelling;
    const base=norm(spelling), items=byBase.get(base)||[];
    host.replaceChildren();
    host.hidden=!items.length;
    if(!items.length) return;
    const text=items.slice(0,3).map(r=>r.raw).join(" · ")+(items.length>3?" 等 "+items.length+" 个":"");
    const b=button("forms-linked","变形记录 · "+text,()=>open(base));
    b.title="查看 "+spelling+" 的变形与原句";
    host.append(b);
  }
  function card(spelling){links(ui("card"),spelling);}
  function summary(){
    const host=byId("manage-summary");
    host.querySelector(".forms-linked")?.remove();
    host.append(button("forms-linked","变形收藏 · "+rows.size,()=>open()));
  }
  function open(base=""){
    closeMenus();
    ui("find").value=base;
    ui("find").dataset.base=base;
    ui("message").textContent="";
    ui("list").scrollTop=0;
    render();
    ui("dialog").showModal();
    ui("find").focus();
    ui("find").select();
  }
  async function toggleMeaning(btn,box,base){
    if(!box.hidden){box.hidden=true;btn.setAttribute("aria-expanded","false");return;}
    box.hidden=false; btn.setAttribute("aria-expanded","true");
    box.textContent="正在查词…";
    try{
      const {card,entry}=await api().lookup(base);
      if(card) box.innerHTML=glossUI.fullMeaningHtml(card);
      else box.textContent=entry?.translation||entry?.definition||"暂无离线释义";
    }catch{box.textContent="查词失败，请重试。";}
  }
  function find(query,baseFilter=""){
    function rank(row){
      const raw=norm(row.raw), base=norm(row.base);
      if(baseFilter) return base===baseFilter?0:4;
      if(!query || raw===query || base===query) return 0;
      if(raw.includes(query) || base.includes(query)) return 1;
      if(norm(row.sentence).includes(query)) return 2;
      return norm(row.title).includes(query)?3:4;
    }
    // Exact word hits come before incidental occurrences in other quotes and titles.
    return [...rows.values()].map(row=>({row,score:rank(row)}))
      .filter(hit=>hit.score<4).sort((a,b)=>a.score-b.score||b.row.time-a.row.time);
  }
  function makeQuote(row){
    const quote=node("p","forms-quote");
    const at=row.offset;
    if(Number.isInteger(at) && at>=0 && row.sentence.slice(at,at+row.raw.length)===row.raw)
      quote.append(row.sentence.slice(0,at),node("mark","",row.raw),row.sentence.slice(at+row.raw.length));
    else quote.textContent=row.sentence;
    quote.lang="en";
    return quote;
  }
  function render(){
    const list=ui("list"), query=norm(ui("find").value);
    const baseFilter=ui("find").dataset.base;
    const groups=new Map();
    let total=0;
    const results=find(query,baseFilter);
    for(const {row} of results){
      const base=norm(row.base);
      if(!groups.has(base)) groups.set(base,[]);
      groups.get(base).push(row);
      total++;
    }
    ui("total").textContent=groups.size+" 个原形 · "+total+" 个变形";
    ui("undo").hidden=state.history.undo.at(-1)?.kind!=="formStar";
    const fragment=document.createDocumentFragment();
    if(!total) fragment.append(node("p","forms-empty",unavailable?"变形收藏读取失败，已保留原数据。":
      rows.size?"没有匹配的变形。":"在阅读时点选变形词，再点「收藏变形」。原词的收藏状态会保留。"));
    for(const [base,items] of groups){
      const group=node("section","forms-group"), heading=node("div","forms-heading");
      const meaning=node("div","forms-meaning");meaning.hidden=true;
      const btn=button("forms-base",base,()=>toggleMeaning(btn,meaning,base));
      btn.setAttribute("aria-expanded","false");
      btn.title="查看原形释义";
      heading.append(node("span","","原形"),btn,button("forms-pronounce","发音",()=>speakWord(base)));
      group.append(heading,meaning);
      for(const row of items){
        const block=node("div","forms-block"), head=node("div","forms-heading");
        const raw=button("forms-raw",row.raw,()=>speakWord(row.raw));
        raw.title="朗读 "+row.raw;
        const remove=button("forms-remove","★ 取消收藏",async()=>{
          remove.disabled=true;
          await queueChange("formStar",row);
          if(remove.isConnected){remove.disabled=false;ui("message").textContent="未能保存，请重试。";}
        });
        head.append(raw,button("forms-graph","查看关联图",()=>{
          ui("dialog").close();
          personalLinks.showForm(row);
        }),remove);
        const quote=makeQuote(row);
        const back=button("forms-source",row.title+" · "+(row.p<0?"标题":"第 "+(row.p+1)+" 段")+" ↗",async()=>{
          ui("dialog").close();
          await reading.locateForm(row);
        });
        back.title="回到原文";
        block.append(head,quote,back);
        group.append(block);
      }
      fragment.append(group);
    }
    const top=list.scrollTop;
    list.replaceChildren(fragment);
    list.scrollTop=top;
  }
  return {init,has,makeChange,apply,sync,links,card,summary,open,find,makeQuote,key,unavailable:()=>unavailable};
})();
