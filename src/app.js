(function(){
const SB_URL="https://dfxnudfolvtlbkoypxav.supabase.co";
// Clave pública (anon): segura en el navegador; las reglas de la base de datos solo dejan ver y cambiar tus propias filas.
const SB_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRmeG51ZGZvbHZ0bGJrb3lweGF2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5NTk0NDAsImV4cCI6MjEwODUzNTQ0MH0.hdorCO3yrXRBRZ-B-P_caZwDVW1gW1-5QJ0a7C_rvig";
const sb=window.supabase.createClient(SB_URL,SB_KEY);

const S={user:null,series:[],settings:null,open:null,confirm:null,removing:false,checking:null,check:null,loaded:false,autoDone:false};
const $=id=>document.getElementById(id);
const DAY=864e5, EVERY=3*DAY, GRID_MAX=60;
// Dominios de Cuevana que funcionan. El primero es el preferido.
const CUEVANA_HOSTS=["cuevana3w.pro","cuevana3.la"];
// Webs que se pueden usar para buscar series, por si alguna no está integrada.
const WEBS=[
  {g:"Anime",items:[
    {n:"AnimeFLV",u:"https://animeflv.ar",d:"Anime subtitulado. Integrado.",ok:1},
    {n:"AnimeAV1",u:"https://animeav1.com",d:"Alternativa de anime. Integrado.",ok:1},
    {n:"JKAnime",u:"https://jkanime.net",d:"Anime subtitulado y en español latino. Integrado (actualización manual).",ok:1},
    {n:"AnimeGratis",u:"https://animegratis.net",d:"Más de 5.000 animes en sub, latino y castellano. Sin registro. Integrado (actualización manual).",ok:1},
  ]},
  {g:"Series y películas",items:[
    {n:"Cuevana",u:"https://cuevana3w.pro",d:"La principal. Integrado.",ok:1},
    {n:"Cuevana (espejo)",u:"https://cuevana3.la",d:"Otro dominio de Cuevana. Integrado.",ok:1},
    {n:"SeriesKao",u:"https://serieskao.top",d:"Series y doramas. Integrado.",ok:1},
    {n:"PoseidonHD2",u:"https://www.poseidonhd2.co",d:"Series y películas en HD. Integrado.",ok:1},
  ]},
  {g:"Gratis y legal (sin alta)",items:[
    {n:"Pluto TV",u:"https://pluto.tv/es/",d:"Canales y series gratis con anuncios. No pide cuenta."},
    {n:"ARTE",u:"https://www.arte.tv/es/",d:"Series y documentales europeos. No pide cuenta."},
    {n:"YouTube",u:"https://www.youtube.com",d:"Canales oficiales con series y películas. No pide cuenta para ver."},
    {n:"Samsung TV Plus",u:"https://www.samsung.com/es/tvs/smart-tv/samsung-tv-plus/",d:"Canales gratis en tu tele Samsung, sin cuenta."},
  ]},
  {g:"Descubrir",items:[
    {n:"JustWatch",u:"https://www.justwatch.com/es",d:"Dónde ver legalmente cada serie o película."},
  ]},
];

const esc=t=>String(t??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const isW=(s,n)=>n<=(s.up_to||0)||(s.extras||[]).includes(n);
function pending(s){let c=0;for(let n=(s.up_to||0)+1;n<=(s.latest||0);n++)if(!isW(s,n))c++;return c}
function nextEp(s){let n=(s.up_to||0)+1;while((s.extras||[]).includes(n))n++;return n}
const lastSeen=s=>Math.max(s.up_to||0,...(s.extras||[]),0);
const fill=(tpl,n)=>(tpl||"").replace("{n}",n);
const host=tpl=>{try{return new URL(fill(tpl,1)).host.replace(/^www\d*\./,"")}catch(_){return "otra web"}};
const finished=s=>s.total&&s.latest>=s.total;
function ago(iso){if(!iso)return null;const m=Math.round((Date.now()-Date.parse(iso))/6e4);if(m<1)return"ahora mismo";if(m<60)return`hace ${m} min`;const h=Math.round(m/60);if(h<48)return`hace ${h} h`;return`hace ${Math.round(h/24)} días`}
function normalize(up_to,extras){const set=new Set(extras.filter(n=>n>up_to));while(set.has(up_to+1)){set.delete(up_to+1);up_to++}return{up_to,extras:[...set].sort((a,b)=>a-b)}}
let toastT;function toast(t,warn){const el=$("toast");el.textContent=t;el.className="toast"+(warn?" warn":"");el.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>el.hidden=true,warn?7000:4200)}

/* ---------- Progreso de búsqueda ---------- */
function fmtElapsed(t){const s=Math.max(0,Math.round((Date.now()-t)/1e3));if(s<60)return s+" s";const m=Math.floor(s/60);return m+" min "+(s%60)+" s"}
function checkItemList(lista){return lista.map(s=>({id:s.id,title:s.title,cover:s.cover,web:host(s.watch_tpl),state:"wait"}))}
function startCheck(mode,items,base){S.check={mode,total:items.length,done:0,start:Date.now(),current:"",items,base:base||new Map(),hidden:false};paintCheck()}
function recalcCheck(){const c=S.check;if(c)c.done=c.items.filter(i=>i.state==="done"||i.state==="new").length}
function paintCheck(){
  const c=S.check,p=$("checkPanel");
  if(!c||c.hidden){p.hidden=true;return}
  p.hidden=false;
  $("checkTitle").textContent=c.mode==="otras"?"Buscando en otras webs":"Buscando capítulos nuevos";
  $("checkNow").textContent=c.current||(c.mode==="otras"?"Probando webs…":"Consultando varias webs a la vez…");
  $("checkCount").textContent=c.mode==="otras"
    ?`Probadas ${c.done} de ${c.total} webs · quedan ${Math.max(0,c.total-c.done)}`
    :`Revisadas ${c.done} de ${c.total} series · quedan ${Math.max(0,c.total-c.done)}`;
  $("checkBar").style.width=(c.total?Math.round(c.done/c.total*100):0)+"%";
  const list=$("checkList"),st=list.scrollTop;
  list.innerHTML=c.items.map(it=>{
    const icon=it.state==="done"?"✓":it.state==="new"?"★":it.state==="fail"?"!":"…";
    const thumb=it.cover?`<img src="${esc(it.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`:"";
    return `<li class="${it.state}"><span class="cp-thumb">${thumb}</span><span class="cp-name">${esc(it.title)}<em>${esc(it.web)}</em></span><span class="cp-state">${icon}</span></li>`;
  }).join("");
  list.scrollTop=st;
}
// Cuando la base de datos avisa de que una serie cambió, la damos por revisada.
function noteUpdate(row){
  const c=S.check;if(!c||c.mode!=="run")return;
  const it=c.items.find(x=>x.id===row.id);if(!it||it.state==="done"||it.state==="new")return;
  const b=c.base.get(row.id),at=row.latest_at||null;
  if(at&&(!b||at!==b.at)){
    it.state=(row.latest||0)>(b?.latest||0)?"new":"done";
    c.current=`${row.title} · ${host(row.watch_tpl)}`;
    recalcCheck();paintCheck();
  }
}

/* ---------- Datos ---------- */
const queues={};
function write(id,patch){
  const s=S.series.find(x=>x.id===id);if(s)Object.assign(s,patch);render();
  return queues[id]=(queues[id]||Promise.resolve()).then(async()=>{
    const {error}=await sb.from("series").update(Object.assign({},patch,{updated_at:new Date().toISOString()})).eq("id",id);
    if(error)toast("No se guardó el cambio: "+error.message,true);
  });
}
async function loadAll(){
  const [a,b,c]=await Promise.all([sb.from("series").select("*"),sb.from("settings").select("*").maybeSingle(),sb.rpc("soy_el_primero")]);
  if(a.error){toast("No se pudieron cargar tus series: "+a.error.message,true);return}
  S.series=a.data||[];S.settings=b.data||null;S.owner=c.data===true;S.loaded=true;render();maybeAuto();
}
let channel;
function subscribe(){
  if(channel)sb.removeChannel(channel);
  channel=sb.channel("cambios")
    .on("postgres_changes",{event:"*",schema:"public",table:"series",filter:`user_id=eq.${S.user.id}`},p=>{
      if(p.eventType==="DELETE"){S.series=S.series.filter(x=>x.id!==p.old.id)}
      else{const i=S.series.findIndex(x=>x.id===p.new.id);if(i<0)S.series.push(p.new);else S.series[i]=p.new;
        if(S.check)noteUpdate(p.new)}
      if(!S.checking)render();else paintCheck();
    })
    .on("postgres_changes",{event:"*",schema:"public",table:"settings",filter:`user_id=eq.${S.user.id}`},p=>{S.settings=p.new;render()})
    .subscribe();
}
function setWatched(s,n,mode){
  let up=s.up_to||0,ex=[...(s.extras||[])];
  if(mode==="unmark"){if(n<=up){for(let k=n+1;k<=up;k++)ex.push(k);up=n-1}ex=ex.filter(k=>k!==n)}
  else if(mode==="range")up=Math.max(up,n);
  else ex.push(n);
  write(s.id,normalize(up,ex));
}

/* ---------- Búsqueda (función en Supabase) ---------- */
// Las webs de series bloquean las peticiones que vienen de servidores
// (Supabase), pero no las de un navegador normal. Si la función no pudo leer
// una serie, la leemos aquí con el lector público de Jina y guardamos el resultado.
const tipoWeb=s=>{
  const t=`${s.site||""} ${s.check_url||""}`.toLowerCase();
  if(s.cuevana||t.includes("cuevana"))return"cuevana";
  if(t.includes("poseidon"))return"poseidon";
  if(t.includes("serieskao"))return"serieskao";
  return"anime";
};
function maxWeb(tipo,se,txt){
  let m,re,x=0;
  if(tipo==="cuevana")re=new RegExp(`episodio-${se}x(\\d+)`,"g");
  else if(tipo==="poseidon")re=new RegExp(`(?:seasons/${se}/episodes|temporada/${se}/episodio)/(\\d+)`,"g");
  else if(tipo==="serieskao")re=new RegExp(`#s${se}-e(\\d+)`,"g");
  else return 0;
  while((m=re.exec(txt)))x=Math.max(x,+m[1]);
  return x;
}
async function webCheck(lista){
  lista=lista.slice(0,20);
  if(!lista.length)return 0;
  const c=S.check;
  let hechas=0,cortado=false;
  for(let i=0;i<lista.length;i++){
    const s=lista[i],tipo=tipoWeb(s),se=s.season||1;
    if(tipo==="jkanime"||tipo==="animegratis")continue;
    if(c){
      const it=c.items.find(x=>x.id===s.id);
      if(it&&it.state==="fail")it.state="retry";
      c.current=`${s.title} · ${tipo}`;
      paintCheck();
    }
    S.checking=`Leyendo ${tipo} (${i+1}/${lista.length})…`;render();
    try{
      let u=s.check_url;
      if(tipo==="cuevana"){try{const h=new URL(u).host;if(!CUEVANA_HOSTS.includes(h))u=u.replace(h,CUEVANA_HOSTS[0])}catch(_){}}
      const headers=tipo==="cuevana"?{}:{"X-Return-Format":"html"};
      const r=await fetch("https://r.jina.ai/"+u,{cache:"no-store",headers});
      if(r.status===429){cortado=true;break}
      if(!r.ok)throw new Error("HTTP "+r.status);
      const txt=await r.text();
      const max=maxWeb(tipo,se,txt);
      if(!max)throw new Error("sin capítulos");
      const patch={latest_at:new Date().toISOString()};
      if(max>(s.latest||0)){patch.latest=max;hechas++}
      if(s.watch_ok===false)patch.watch_ok=true;
      if(!s.cover){const c2=txt.match(/https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[A-Za-z0-9]+\.(?:jpg|jpeg|png|webp)/);if(c2)patch.cover=c2[0]}
      await write(s.id,patch);
      if(c){const it=c.items.find(x=>x.id===s.id);if(it&&it.state!=="done"&&it.state!=="new")it.state=(patch.latest&&patch.latest>(c.base.get(s.id)?.latest||0))?"new":"done";recalcCheck();paintCheck()}
      await new Promise(r=>setTimeout(r,3200));
    }catch(_){}
  }
  if(!cortado)localStorage.setItem("sc_webs",String(Date.now()));
  return hechas;
}
async function buscarOtrasWebs(s){
  if(S.checking)return;
  S.checking="Buscando en otras webs…";
  const fuentes=FUENTES_BUSQUEDA.filter(f=>!((s.watch_tpl||"").includes(f.host)||(s.alts||[]).some(t=>t.includes(f.host))));
  startCheck("otras",fuentes.map((f,i)=>({id:"f"+i,title:f.nombre,web:f.host,cover:s.cover,state:"wait"})));
  render();
  const encontradas=[];
  for(let i=0;i<fuentes.length;i++){
    const f=fuentes[i],c=S.check,it=c.items[i];
    c.current=`${s.title} · ${f.nombre}`;
    it.state="retry";paintCheck();
    try{
      const r=await fetch(f.buscar(s.title),{cache:"no-store"});
      if(!r.ok)throw new Error("HTTP "+r.status);
      let html=await r.text();
      if(f.jina&&/Just a moment|security verification/i.test(html)){try{const r2=await fetch("https://r.jina.ai/"+f.buscar(s.title),{cache:"no-store",headers:{"X-Return-Format":"html"}});if(r2.ok)html=await r2.text()}catch(_){}}
      const m=html.match(f.serieRe);
      if(!m)throw 0;
      const slug=m[1];
      let spHtml=html;
      try{const r2=await fetch(f.checkUrl(slug),{cache:"no-store"});if(r2.ok)spHtml=await r2.text();else if(f.jina){const r3=await fetch("https://r.jina.ai/"+f.checkUrl(slug),{cache:"no-store",headers:{"X-Return-Format":"html"}});if(r3.ok)spHtml=await r3.text()}}catch(_){}
      const max=f.episodioRe(slug,spHtml);
      if(!max)throw 0;
      const tpl=f.template(slug);
      const alts=[...(s.alts||[])];
      if(!alts.includes(tpl))alts.push(tpl);
      for(const a of f.alts(slug))if(!alts.includes(a))alts.push(a);
      await write(s.id,{alts});
      encontradas.push(`${f.nombre} (${max})`);
      it.state="new";
      await new Promise(r=>setTimeout(r,1500));
    }catch(_){it.state="done"}
    recalcCheck();paintCheck();
  }
  S.checking=null;S.check=null;render();
  if(encontradas.length)toast(`Encontrado en: ${encontradas.join(", ")}`);
  else toast("No se encontró en otras webs.",true);
}
async function webFallback(data){
  const fallos=new Set(data?.failed||[]);
  return webCheck(S.series.filter(s=>tipoWeb(s)!=="anime"&&tipoWeb(s)!=="jkanime"&&tipoWeb(s)!=="animegratis"&&fallos.has(s.title)));
}
async function runCheck(ids){
  if(S.checking)return;
  const lista=ids?S.series.filter(s=>ids.includes(s.id)):S.series;
  if(!lista.length)return;
  S.checking=ids?"Buscando…":`Buscando en ${lista.length} series…`;
  const items=checkItemList(lista);
  const base=new Map(items.map(it=>{const s=lista.find(x=>x.id===it.id);return[it.id,{at:s.latest_at||null,latest:s.latest||0}]}));
  startCheck("run",items,base);
  render();
  try{
    const {data,error}=await sb.functions.invoke("buscar",{body:ids?{ids}:{}});
    if(error)throw error;
    const c=S.check;
    if(c){
      const fallos=new Set(data.failed||[]);
      const nuevos=new Set((data.news||[]).map(x=>String(x).replace(/\s*\(\d+\)$/,"")));
      for(const it of c.items){
        if(fallos.has(it.title)){if(it.state==="wait")it.state="fail";continue}
        if(nuevos.has(it.title)){it.state="new";continue}
        if(it.state==="wait"||it.state==="retry"){
          const s=S.series.find(x=>x.id===it.id),b=c.base.get(it.id);
          it.state=(s&&b&&b.latest!=null&&(s.latest||0)>b.latest)?"new":"done";
        }
      }
      recalcCheck();paintCheck();
    }
    const n=await webFallback(data);
    if(!ids)toast(data.summary+(n?` Webs: ${n} ${n===1?"serie actualizada":"series actualizadas"} en el navegador.`:""),!!(data.broken?.length||data.failed?.length)&&!data.news?.length&&!n);
    await loadAll();
  }catch(e){toast("No se pudo completar la búsqueda. Inténtalo de nuevo en un rato.",true)}
  finally{S.checking=null;S.check=null;render()}
}
function maybeAuto(){
  if(S.autoDone||!S.loaded||!S.series.length)return;
  S.autoDone=true;
  const last=S.settings?.last_check?Date.parse(S.settings.last_check):0;
  const otras=S.series.filter(s=>tipoWeb(s)!=="anime"&&tipoWeb(s)!=="jkanime"&&tipoWeb(s)!=="animegratis");
  const visto=+(localStorage.getItem("sc_webs")||0);
  if(Date.now()-last>EVERY)runCheck();
  else if(otras.length&&Date.now()-visto>DAY&&!S.checking){
    (async()=>{try{const n=await webCheck(otras);if(n)toast(`Webs: ${n} ${n===1?"serie actualizada":"series actualizadas"}.`)}finally{S.checking=null;render()}})();
  }
}

/* ---------- Piezas visuales ---------- */
const imgTag=(src,cls="")=>`<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" ${cls} onerror="this.remove()">`;
const coverHtml=s=>`<span class="ph">${esc(s.title)}</span>`+(s.cover?imgTag(s.cover,'style="position:relative"'):"");
const bgStyle=s=>s.cover&&s.cover.startsWith("data:")?` style="background-image:url('${s.cover}')"`:(s.cover?` style="background-image:url('${esc(s.cover)}')"`:"");
function posterHtml(s){
  const p=pending(s),pct=s.latest?Math.min(100,Math.round(lastSeen(s)/s.latest*100)):0;
  const tag=p?`<span class="badge">${p} ${p===1?"nuevo":"nuevos"}</span>`:(finished(s)?`<span class="done">Vista</span>`:"");
  const sub=p?`Sigue con el ${nextEp(s)}`:(finished(s)?"Terminada":`Esperando el ${nextEp(s)}`);
  return `<button type="button" class="poster" data-open="${esc(s.id)}" aria-label="${esc(s.title)}, ${esc(sub)}">
    <span class="pimg">${coverHtml(s)}${tag}<span class="prog"><i style="width:${pct}%"></i></span></span>
    <span class="ptitle">${esc(s.title)}</span><span class="psub">${esc(sub)}</span></button>`;
}
const siteLine=s=>`${host(s.watch_tpl)}${s.season?` · Temporada ${s.season}`:""}`;

// Fuentes que se pueden buscar automáticamente por título.
const FUENTES_BUSQUEDA=[
  {nombre:"AnimeFLV",host:"animeflv.ar",buscar:q=>`https://animeflv.ar/?s=${encodeURIComponent(q)}`,serieRe:/https?:\/\/animeflv\.ar\/anime\/([a-z0-9-]+)\/?/,episodioRe:(slug,txt)=>{const re=new RegExp(`/${slug}-episodio-(\\d+)-sub-espanol`,"g");let x=0,m;while((m=re.exec(txt)))x=Math.max(x,+m[1]);return x},template:slug=>`https://animeflv.ar/${slug}-episodio-{n}-sub-espanol/`,checkUrl:slug=>`https://animeflv.ar/anime/${slug}/`,alts:slug=>[`https://animeav1.com/media/${slug}/{n}`,`https://www4.animeflv.net/ver/${slug}-{n}`],jina:false},
  {nombre:"SeriesKao",host:"serieskao.top",buscar:q=>`https://serieskao.top/?s=${encodeURIComponent(q)}`,serieRe:/https?:\/\/serieskao\.top\/anime\/([a-z0-9-]+)(?:#|$)/,episodioRe:(slug,txt)=>{const re=new RegExp(`#s\\d+-e(\\d+)`,"g");let x=0,m;while((m=re.exec(txt)))x=Math.max(x,+m[1]);return x},template:slug=>`https://serieskao.top/anime/${slug}#s1-e{n}`,checkUrl:slug=>`https://serieskao.top/anime/${slug}`,alts:()=>[],jina:true},
  {nombre:"PoseidonHD",host:"poseidonhd2.co",buscar:q=>`https://www.poseidonhd2.co/search?q=${encodeURIComponent(q)}`,serieRe:/https?:\/\/www\.poseidonhd2\.co\/serie\/(\d+\/[a-z0-9-]+)/,episodioRe:(slug,txt)=>{const se=1;const re=new RegExp(`(?:seasons/${se}/episodes|temporada/${se}/episodio)/(\\d+)`,"g");let x=0,m;while((m=re.exec(txt)))x=Math.max(x,+m[1]);return x},template:slug=>`https://www.poseidonhd2.co/serie/${slug}/temporada/1/episodio/{n}`,checkUrl:slug=>`https://www.poseidonhd2.co/serie/${slug}`,alts:()=>[],jina:true},
];
function watchBtns(s,nx,big){
  const warn=s.watch_ok===false?`<span class="warnline">No se pudo comprobar el enlace principal; prueba otra web.</span>`:"";
  const alts=(s.alts||[]).map(t=>`<a class="btn soft small" href="${esc(fill(t,nx))}" target="_blank" rel="noopener noreferrer">${esc(host(t))} ↗</a>`).join("");
  return `<a class="btn play" href="${esc(fill(s.watch_tpl,nx))}" target="_blank" rel="noopener noreferrer"><span class="tri"></span>Ver capítulo ${nx}</a>
    <button type="button" class="soft" data-seen="${esc(s.id)}" data-n="${nx}">Marcar el ${nx} como visto</button>
    ${big?"":`${alts?`<span class="alts"><span>Otras webs:</span>${alts}</span>`:""}`}${warn}`;
}
function sheetHtml(s){
  const p=pending(s),nx=nextEp(s),out=nx<=(s.latest||0),latest=s.latest||0;
  const end=finished(s)?latest:latest+1;
  let start=1;if(end>GRID_MAX)start=Math.max(1,Math.min(nx-8,end-GRID_MAX+1));
  let chips=start>1?`<span class="more">1–${start-1}${isW(s,start-1)?" vistos":""}</span>`:"";
  for(let n=start;n<=end;n++){
    if(n>latest){chips+=`<button type="button" class="ep future" disabled title="Aún no ha salido">${n}</button>`;continue}
    const w=isW(s,n),nw=!w&&n>lastSeen(s);
    chips+=`<button type="button" class="ep${w?" seen":""}${nw?" new":""}${n===nx?" next":""}" data-ep="${n}" aria-pressed="${w}" title="${w?"Visto. Toca para desmarcar":"Toca para marcar como visto"}">${n}</button>`;
  }
  let conf="";
  if(S.confirm)conf=`<div class="confirm"><span>Te saltas capítulos anteriores al ${S.confirm}. ¿Qué marco como visto?</span>
    <button type="button" class="play small" data-mark="range" data-n="${S.confirm}">Del 1 al ${S.confirm}</button>
    <button type="button" class="soft small" data-mark="single" data-n="${S.confirm}">Solo el ${S.confirm}</button>
    <button type="button" class="link" data-cancel>Cancelar</button></div>`;
  const rm=S.removing?`<div class="confirm"><span>¿Quitar ${esc(s.title)} de tu lista? Se pierde el progreso guardado.</span>
    <button type="button" class="danger small" data-remove-yes>Quitar</button><button type="button" class="link" data-cancel>Cancelar</button></div>`:"";
  const webs=[s.watch_tpl,...(s.alts||[])].map((t,i)=>`<li><span class="wname">${esc(host(t))}${i===0?' <em>principal</em>':""}</span>
      <span class="wact">${i?`<button type="button" class="link" data-primary="${i-1}">Hacer principal</button><button type="button" class="link" data-dropalt="${i-1}">Quitar</button>`:(s.watch_ok===false?'<span class="warnline">sin comprobar</span>':s.watch_ok?'<span class="okline">funciona</span>':"")}</span></li>`).join("");
  return `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(s.title)}">
    <div class="card-top"><div class="hero-bg"${bgStyle(s)}></div>
      ${s.cover?`<div class="hero-cover">${imgTag(s.cover)}</div>`:""}
      <div><h2>${esc(s.title)}</h2><div class="facts">${p?`<span style="color:var(--red);font-weight:800">${p} sin ver</span>`:`<b>Al día</b>`}<span>Vas por el ${lastSeen(s)}</span><span>${s.total?`${latest} de ${s.total}`:`${latest} disponibles`}</span><span>${esc(siteLine(s))}</span></div></div>
      <button type="button" class="close" data-close aria-label="Cerrar">✕</button></div>
    <div class="card-body">
      ${s.summary?`<p>${esc(s.summary)}</p>`:`<p style="color:var(--muted)">El resumen aparecerá tras la próxima búsqueda.</p>`}
      <div class="row-act" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">${out?watchBtns(s,nx,false):`<span style="color:var(--muted)">${finished(s)?"Has visto la serie completa.":"El capítulo "+nx+" aún no ha salido."}</span>`}</div>
      <div class="eps"><h4>Episodios</h4><p class="note">Toca un capítulo para marcarlo o desmarcarlo. En rojo, los que salieron después del último que viste.</p>
        <div class="grid">${chips}</div></div>
      ${conf}${rm}
      <div class="eps"><h4>Dónde verla</h4><p class="note">La búsqueda comprueba que la web principal abre el siguiente capítulo; si falla, pasa sola a la siguiente que funcione.</p>
        <ul class="webs">${webs}</ul>
        <form class="altform" data-altform><input id="altUrl" type="url" placeholder="Pega el enlace del capítulo ${Math.min(nx,latest)||1} en otra web" aria-label="Enlace del capítulo en otra web"><button type="submit" class="soft small">Añadir web</button></form>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px"><button type="button" class="soft small" data-buscar-otras>Buscar en otras webs</button><span style="font-size:12.5px;color:var(--muted);align-self:center">AnimeFLV, SeriesKao y PoseidonHD</span></div>
        <p class="note" id="altMsg"></p></div>
      <div class="foot-act"><span>${s.latest_at?"Comprobada "+ago(s.latest_at):"Sin comprobar todavía"}</span>
        <a class="link" href="https://www.justwatch.com/es/buscar?q=${encodeURIComponent(s.title)}" target="_blank" rel="noopener noreferrer">Dónde verla legalmente ↗</a>
        <button type="button" class="link" data-remove>Quitar de mi lista</button></div>
    </div></div>`;
}
function addHtml(){
  return `<div class="card" role="dialog" aria-modal="true" aria-label="Añadir serie"><form class="add" id="addForm">
    <h2 style="font-family:var(--display);font-weight:400;font-size:40px;margin:0">Añadir serie</h2>
    <label>Enlace a un capítulo de AnimeFLV, Cuevana, SeriesKao o PoseidonHD<input id="addUrl" type="url" placeholder="https://animeflv.ar/nombre-episodio-1-sub-espanol/" required></label>
    <p class="note" style="margin:0">También puedes abrir el menú «Webs» para descubrir series y copiar el enlace de un capítulo.</p>
    <div class="two"><label>Nombre<input id="addTitle" type="text" placeholder="Se rellena con el enlace"></label>
    <label>Último capítulo que viste<input id="addSeen" type="number" min="0" step="1" value="0"></label></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><button class="play" type="submit">Guardar serie</button><button type="button" class="link" data-close>Cancelar</button><span id="addMsg" style="color:var(--muted);font-size:13.5px"></span></div>
  </form></div>`;
}
function emptyHtml(){
  if(S.owner)return `<div class="welcome"><h2>Tu lista está vacía</h2>
    <p>Puedes traer las 17 series que ya seguías, con portadas, resúmenes y los capítulos que has visto.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button type="button" class="play" id="importBtn">Importar mis series</button><button type="button" class="soft" data-add>Añadir una serie</button></div></div>`;
  return `<div class="welcome"><h2>Empieza tu lista</h2>
    <p>Añade las series y animes que sigues pegando el enlace de un capítulo de AnimeFLV, Cuevana, SeriesKao o PoseidonHD. También tienes el menú «Webs» para navegar y buscar nuevas. La web buscará los capítulos nuevos por ti cada 3 días y recordará cuáles has visto.</p>
    <div><button type="button" class="play" data-add>Añadir mi primera serie</button></div></div>`;
}
const sizeRails = () => {
  document.querySelectorAll("#rows .rail").forEach(r => {
    const n = r.children.length;
    if (n === 0) return;
    const w = r.clientWidth;
    const maxFit = Math.max(1, Math.floor(w / 64));
    const onlyAdd = r.children.length === 1 && r.querySelector('.addtile');
    if (onlyAdd) {
      r.style.gridTemplateColumns = '';
      return;
    }
    const cols = Math.min(n, maxFit);
    r.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  });
};

window.addEventListener('resize', () => {
  clearTimeout(window._resizeTimer);
  window._resizeTimer = setTimeout(sizeRails, 150);
});

function render(){
  const app=$("app"),login=$("login");
  if(!S.ready){app.hidden=true;login.hidden=true;return}
  if(!S.user){app.hidden=true;login.hidden=false;renderLogin();return}
  app.hidden=false;login.hidden=true;
  const all=S.series;
  const withNew=all.filter(s=>pending(s)>0).sort((a,b)=>(b.latest_at||"").localeCompare(a.latest_at||"")||pending(a)-pending(b));
  const waiting=all.filter(s=>!pending(s)&&!finished(s)).sort((a,b)=>a.title.localeCompare(b.title,"es"));
  const done=all.filter(s=>!pending(s)&&finished(s));
  if(!S.loaded)$("rows").innerHTML=`<p class="empty">Cargando tus series…</p>`;
  else if(!all.length)$("rows").innerHTML=emptyHtml();
  else{
    const tot=withNew.reduce((a,s)=>a+pending(s),0);
    let h="";
    if(withNew.length)h+=`<section class="row"><h3>Capítulos nuevos · ${tot}</h3><div class="rail">${withNew.map(posterHtml).join("")}</div></section>`;
    h+=`<section class="row"><h3>Al día</h3><div class="rail">${waiting.map(posterHtml).join("")}<button type="button" class="poster addtile" data-add><span class="pimg">+</span><span class="ptitle">Añadir serie</span></button></div></section>`;
    if(done.length)h+=`<section class="row"><h3>Terminadas</h3><div class="rail">${done.map(posterHtml).join("")}</div></section>`;
    $("rows").innerHTML=h;
  }
  $("status").textContent=S.checking?S.checking:(S.settings?.last_check?`Buscado ${ago(S.settings.last_check)}`:"");
  $("checkBtn").disabled=!!S.checking||!all.length;
  paintCheck();
  const sh=$("sheet");
  if(S.open==="__add"){if(sh.hidden||!sh.querySelector("#addForm")){sh.innerHTML=addHtml();sh.hidden=false;wireAdd();setTimeout(()=>$("addUrl")&&$("addUrl").focus(),30)}}
  else if(S.open){const s=all.find(x=>x.id===S.open);if(!s){S.open=null;sh.hidden=true}else{const keep=$("altUrl")?.value||"";sh.innerHTML=sheetHtml(s);sh.hidden=false;if(keep&&$("altUrl"))$("altUrl").value=keep}}
  else sh.hidden=true;
  document.body.style.overflow=sh.hidden?"":"hidden";
  sizeRails();
}

/* ---------- Interacción ---------- */
document.addEventListener("click",async e=>{
  const t=e.target;
  if(t.closest("[data-check-close]")){if(S.check){S.check.hidden=true;paintCheck()}return}
  if(t.id==="importBtn"){importSeed();return}
  if(t.id==="logoutBtn"){await sb.auth.signOut();return}
  const o=t.closest("[data-open]");if(o){S.open=o.dataset.open;S.confirm=null;S.removing=false;return render()}
  if(t.closest("[data-add]")){S.open="__add";return render()}
  if(t.closest("[data-close]")||t===$("sheet")){S.open=null;return render()}
  const sv=t.closest("[data-seen]");if(sv){const s=S.series.find(x=>x.id===sv.dataset.seen);if(s){setWatched(s,+sv.dataset.n,"range");toast(`Capítulo ${sv.dataset.n} marcado como visto`)}return}
  const s=S.series.find(x=>x.id===S.open);if(!s)return;
  if(t.closest("[data-cancel]")){S.confirm=null;S.removing=false;return render()}
  const ep=t.closest("[data-ep]");
  if(ep){const n=+ep.dataset.ep;S.removing=false;
    if(isW(s,n)){S.confirm=null;setWatched(s,n,"unmark")}
    else if(n===nextEp(s)){S.confirm=null;setWatched(s,n,"range")}
    else{S.confirm=n;render()}return}
  const mk=t.closest("[data-mark]");if(mk){const n=+mk.dataset.n;S.confirm=null;setWatched(s,n,mk.dataset.mark);return}
  const pr=t.closest("[data-primary]");if(pr){const i=+pr.dataset.primary,alts=[...(s.alts||[])];const nu=alts.splice(i,1)[0];write(s.id,{watch_tpl:nu,alts:[s.watch_tpl,...alts],watch_ok:null});toast(`${host(nu)} es ahora la web principal`);return}
  const dr=t.closest("[data-dropalt]");if(dr){const alts=[...(s.alts||[])];alts.splice(+dr.dataset.dropalt,1);write(s.id,{alts});return}
  if(t.closest("[data-remove]")){S.removing=true;S.confirm=null;return render()}
  const bo=t.closest("[data-buscar-otras]");if(bo){const s=S.series.find(x=>x.id===S.open);if(s)buscarOtrasWebs(s);return}
  if(t.closest("[data-remove-yes]")){const id=s.id;S.series=S.series.filter(x=>x.id!==id);S.open=null;render();
    const {error}=await sb.from("series").delete().eq("id",id);toast(error?"No se pudo quitar la serie.":"Serie quitada",!!error)}
});
document.addEventListener("submit",e=>{
  if(!e.target.matches("[data-altform]"))return;
  e.preventDefault();
  const s=S.series.find(x=>x.id===S.open);if(!s)return;
  const raw=($("altUrl").value||"").trim(),n=Math.min(nextEp(s),s.latest||1)||1;
  let u;try{u=new URL(raw)}catch(_){$("altMsg").textContent="Ese enlace no es válido.";return}
  // Convierte el enlace en plantilla sustituyendo el número del capítulo.
  const str=u.href,re=new RegExp(`(^|[^0-9])${n}(?=[^0-9]|$)`,"g");let last=-1,m;
  while((m=re.exec(str)))last=m.index+m[1].length;
  if(last<0){$("altMsg").textContent=`El enlace debe ser el del capítulo ${n}.`;return}
  const tpl=str.slice(0,last)+"{n}"+str.slice(last+String(n).length);
  if(tpl===s.watch_tpl||(s.alts||[]).includes(tpl)){$("altMsg").textContent="Esa web ya está en la lista.";return}
  write(s.id,{alts:[...(s.alts||[]),tpl]});toast(`${host(tpl)} añadida como alternativa`);
});
function sitesHtml(){
  return WEBS.map(g=>`<div class="sgroup"><h3>${esc(g.g)}</h3><ul>${g.items.map(i=>`<li><a href="${esc(i.u)}" target="_blank" rel="noopener noreferrer"><span class="sname">${esc(i.n)}${i.ok?'<em>integrada</em>':""}</span><span class="sdesc">${esc(i.d)}</span></a></li>`).join("")}</ul></div>`).join("");
}
function abrirSitios(){if(!$("sitesList").innerHTML)$("sitesList").innerHTML=sitesHtml();$("sitesWrap").hidden=false;$("sitesBtn").setAttribute("aria-expanded","true");document.body.style.overflow="hidden"}
function cerrarSitios(){$("sitesWrap").hidden=true;$("sitesBtn").setAttribute("aria-expanded","false");document.body.style.overflow=""}
document.addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(!$("sitesWrap").hidden)cerrarSitios();else if(S.open){S.open=null;render()}});
$("checkBtn").addEventListener("click",()=>runCheck());
$("sitesBtn").addEventListener("click",abrirSitios);
$("sitesClose").addEventListener("click",cerrarSitios);
$("sitesWrap").addEventListener("click",e=>{if(e.target===$("sitesWrap"))cerrarSitios()});

/* ---------- Añadir serie ---------- */
function parseLink(u){
  let m;try{u=new URL(u.trim())}catch(_){return null}
  let path=u.pathname;
  if(/animeav1/.test(u.hostname)&&(m=path.match(/^\/media\/([a-z0-9-]+)(?:\/(\d+))?\/?$/))){u=new URL(`https://animeflv.ar/${m[2]?`${m[1]}-episodio-${m[2]}-sub-espanol/`:`anime/${m[1]}/`}`);path=u.pathname}
  if(/jkanime\./.test(u.hostname)&&(m=path.match(/^\/([a-z0-9-]+)(?:\/(\d+))?\/?$/))){
    const slug=m[1],n=+(m[2]||0);
    return{site:"JKAnime",slug,n,watch_tpl:`https://${u.hostname}/${slug}/{n}`,alts:[],check_url:`https://${u.hostname}/${slug}/`};
  }
  if(/animegratis\./.test(u.hostname)&&(m=path.match(/^\/anime\/([a-z0-9-]+)(?:\/episodio-(\d+))?\/?$/))){
    const slug=m[1],n=+(m[2]||0);
    return{site:"AnimeGratis",slug,n,watch_tpl:`https://${u.hostname}/anime/${slug}/episodio-{n}`,alts:[],check_url:`https://${u.hostname}/anime/${slug}`};
  }
  if(/animeflv/.test(u.hostname)){
    let slug,n=0;
    if(m=path.match(/^\/([a-z0-9-]+?)-episodio-(\d+)-sub-espanol\/?$/)){slug=m[1];n=+m[2]}
    else if(m=path.match(/^\/ver\/([a-z0-9-]+)-(\d+)\/?$/)){slug=m[1];n=+m[2]}
    else if(m=path.match(/^\/anime\/([a-z0-9-]+)\/?$/))slug=m[1];
    if(slug)return{site:"AnimeFLV",slug,n,watch_tpl:`https://animeflv.ar/${slug}-episodio-{n}-sub-espanol/`,alts:[`https://animeav1.com/media/${slug}/{n}`,`https://www4.animeflv.net/ver/${slug}-{n}`],check_url:`https://animeflv.ar/anime/${slug}/`};
  }
  if(/serieskao\./.test(u.hostname)){
    const slugMatch = path.match(/^\/(?:anime|serie)\/([a-z0-9-]+)\/?$/);
    if (slugMatch) {
      const slug = slugMatch[1];
      const h = u.hash.match(/s(\d+)-e(\d+)/);
      const se = +(h ? h[1] : 1);
      const n = +(h ? h[2] : 0);
      const animePath = `/anime/${slug}`;
      return{site:"SeriesKao",season:se,slug:slug,name:slug,n,
        watch_tpl:`https://${u.hostname}${animePath}#s${se}-e{n}`,
        alts:[],
        check_url:`https://${u.hostname}${animePath}`};
    }
  }
  if(/poseidonhd/.test(u.hostname)&&(m=path.match(/^\/serie\/(\d+)\/([a-z0-9-]+)(?:\/temporada\/(\d+)(?:\/episodio\/(\d+))?)?\/?$/))){
    const se=+(m[3]||1),n=+(m[4]||0);
    return{site:"PoseidonHD",season:se,slug:`${m[1]}-${m[2]}`,name:m[2],n,watch_tpl:`https://${u.hostname}/serie/${m[1]}/${m[2]}/temporada/${se}/episodio/{n}`,alts:[],check_url:`https://${u.hostname}/serie/${m[1]}/${m[2]}`};
  }
  if(/cuevana/.test(u.hostname)&&(m=path.match(/^\/serie\/([a-z0-9-]+)(?:\/(?:episodio-(\d+)x(\d+)|temporada-(\d+)))?\/?$/))){
    const se=+(m[2]||m[4]||1),p=`/serie/${m[1]}/episodio-${se}x{n}`;
    return{site:"Cuevana",cuevana:true,season:se,slug:m[1],n:m[3]?+m[3]:0,watch_tpl:`https://${u.hostname}${p}`,
      alts:[...CUEVANA_HOSTS,u.hostname].filter((h,i,a)=>a.indexOf(h)===i&&h!==u.hostname).map(h=>`https://${h}${p}`),check_url:`https://${u.hostname}/serie/${m[1]}/temporada-${se}`};
  }
  return null;
}
const titleCase=slug=>slug.split("-").map(w=>w?w[0].toUpperCase()+w.slice(1):w).join(" ");
function wireAdd(){
  $("addUrl").addEventListener("input",()=>{const p=parseLink($("addUrl").value);if(p){if(!$("addTitle").value)$("addTitle").value=titleCase(p.slug);$("addSeen").value=p.n;$("addMsg").textContent=p.site+" reconocido"}else $("addMsg").textContent=""});
  $("addForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const p=parseLink($("addUrl").value);
    if(!p){$("addMsg").textContent="No reconozco ese enlace. Pega el de AnimeFLV, Cuevana, SeriesKao o PoseidonHD.";return}
    const conTemporada=p.cuevana||p.site==="SeriesKao"||p.site==="PoseidonHD";
    const id=(p.slug+(conTemporada?"-t"+p.season:"")).slice(0,120);
    if(S.series.some(s=>s.id===id)){$("addMsg").textContent="Esa serie ya está en tu lista.";return}
    const seen=Math.max(0,parseInt($("addSeen").value||"0",10));
    const row={id,title:$("addTitle").value.trim()||titleCase(p.name||p.slug),site:p.site,cuevana:!!p.cuevana,season:p.season||null,watch_tpl:p.watch_tpl,alts:p.alts,check_url:p.check_url,latest:Math.max(seen,p.n),up_to:seen,extras:[]};
    const {error}=await sb.from("series").insert(row);
    if(error){$("addMsg").textContent="No se pudo guardar: "+error.message;return}
    S.series.push(row);S.open=null;render();toast("Serie añadida. Busco sus capítulos y su portada…");runCheck([id]);
  });
}

/* ---------- Importar ---------- */
async function importSeed(){
  const b=$("importBtn");b.disabled=true;b.textContent="Importando…";
  try{
    const rows=await fetch("seed.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw 0;return r.json()});
    const {error}=await sb.from("series").upsert(rows.map(r=>Object.assign({},r,{user_id:S.user.id})));
    if(error)throw error;
    toast(`${rows.length} series importadas`);await loadAll();
  }catch(e){toast("No se pudo importar: "+(e.message||"falta el archivo de series"),true);b.disabled=false;b.textContent="Importar mis series"}
}

/* ---------- Inicio de sesión con Google ---------- */
function renderLogin(){}
// Si Google o Supabase devuelven un error al volver (por ejemplo, cupo lleno), se muestra y se limpia la dirección.
(function(){
  const q=new URLSearchParams(location.search+"&"+location.hash.replace(/^#/,""));
  const err=q.get("error_description")||q.get("error");
  if(!err)return;
  $("authMsg").textContent=/limite de 20|Database error saving new user/i.test(err)?"Ya hay 20 personas usando esta web y no quedan plazas libres.":/access_denied/i.test(err)?"Has cancelado el inicio de sesión con Google.":"No se pudo entrar con Google: "+err;
  history.replaceState(null,"",location.pathname);
})();
$("googleBtn").addEventListener("click",async()=>{
  $("googleBtn").disabled=true;$("authMsg").textContent="";
  const {error}=await sb.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname,queryParams:{prompt:"select_account"}}});
  if(error){$("authMsg").textContent="No se pudo abrir Google: "+error.message;$("googleBtn").disabled=false}
});
sb.auth.onAuthStateChange((_ev,session)=>{
  const u=session?.user||null;
  const first=!S.ready;S.ready=true;
  if(!first&&u?.id===S.user?.id)return;
  S.user=u;S.series=[];S.settings=null;S.loaded=false;S.autoDone=false;S.open=null;
  if(u){render();loadAll();subscribe()}else if(first){render()}else{if(channel)sb.removeChannel(channel);render()}
});
setInterval(()=>{if(!S.open&&S.user)render()},60000);
setInterval(()=>{const c=S.check,el=$("checkTime");if(c&&el&&!c.hidden)el.textContent=fmtElapsed(c.start)},1000);
render();
})();
