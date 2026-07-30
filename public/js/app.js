// ── Tooltip system ────────────────────────────────────────────
let _tt = null;
function showTooltip(e, html) {
  if(!_tt){ _tt=document.createElement('div'); _tt.id='chart-tt'; document.body.appendChild(_tt); }
  _tt.innerHTML = html;
  _tt.style.cssText = 'position:fixed;z-index:9999;background:#0f1629;color:#e8eaf6;border:1px solid #252b42;border-radius:8px;padding:8px 12px;font-size:12px;line-height:1.6;pointer-events:none;box-shadow:0 4px 20px rgba(0,0,0,.4);max-width:220px';
  const vw=window.innerWidth, vh=window.innerHeight;
  let x=e.clientX+14, y=e.clientY-10;
  if(x+230>vw) x=e.clientX-230;
  if(y+80>vh)  y=e.clientY-80;
  _tt.style.left=x+'px'; _tt.style.top=y+'px'; _tt.style.display='block';
}
function hideTooltip(){ if(_tt) _tt.style.display='none'; }

function colorBright(hex) {
  // Make color slightly brighter/lighter for hover
  const r=parseInt(hex.slice(1,3),16), g=parseInt(hex.slice(3,5),16), b=parseInt(hex.slice(5,7),16);
  const br=v=>Math.min(255,Math.round(v*1.25)).toString(16).padStart(2,'0');
  return '#'+br(r)+br(g)+br(b);
}

'use strict';

// ── Utilities ────────────────────────────────────────────────
const fmt = n => { if(n==null)return'—'; n=+n; if(n>=1e6)return(n/1e6).toFixed(1)+'M'; if(n>=10000)return(n/1000).toFixed(0)+'k'; if(n>=1000)return n.toLocaleString(); return String(n); };
const cap = s => s?s[0].toUpperCase()+s.slice(1):'';
const mnName = a => { const o=cap(a.ovog||''),n=cap(a.ner||''); return o?o[0]+'. '+n:n; };
const debounce = (fn,ms) => { let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a),ms); }; };
const api = async (p, opts={}) => {
  const headers = {'Content-Type':'application/json',...opts.headers};
  const tok = localStorage.getItem('token');
  if(tok) headers['Authorization']='Bearer '+tok;
  const r = await fetch(p,{...opts,headers});
  if(!r.ok){ const e=await r.json().catch(()=>({})); throw Object.assign(new Error(e.error||r.status),{status:r.status}); }
  return r.json();
};
const typePill = t => {
  if(!t)return'<span class="tbadge tb-o">Other</span>';
  if(t==='Journal')return'<span class="tbadge tb-j">Journal</span>';
  if(t.includes('Conference')||t.includes('Proceeding'))return'<span class="tbadge tb-c">Conf.</span>';
  if(t.includes('Book'))return'<span class="tbadge tb-b">Book</span>';
  return`<span class="tbadge tb-o">${t}</span>`;
};
const rnkEl = i => { const c=i===0?'r1':i===1?'r2':i===2?'r3':'rn'; return`<span class="rnk ${c}">${i+1}</span>`; };
const COLORS = ['#2563eb','#059669','#7c3aed','#d97706','#0891b2','#dc2626','#db2777','#65a30d'];

// ── Canvas charts ─────────────────────────────────────────────
function drawBars(id, arr, opts={}) {
  const c=document.getElementById(id); if(!c||!arr.length)return;
  const dpr=window.devicePixelRatio||1;
  const H=opts.height||130;
  const pw=c.parentElement?.clientWidth||500;
  const barW=Math.max(14,Math.floor(pw/arr.length));
  const W=barW*arr.length;
  c.style.width=W+'px'; c.style.minWidth='100%';
  c.width=W*dpr; c.height=H*dpr;
  const ctx=c.getContext('2d'); ctx.scale(dpr,dpr);
  const maxV=Math.max(...arr.map(d=>d.v),1);
  const pad={top:6,bot:20};
  const cH=H-pad.top-pad.bot;
  ctx.clearRect(0,0,W,H);
  const color=opts.color||'#2563eb';

  function redraw(hi=-1) {
    ctx.clearRect(0,0,W,H);
    arr.forEach((d,i)=>{
      const bH=Math.max(2,d.v/maxV*cH);
      const x=i*barW+2, y=pad.top+cH-bH;
      const isHi=i===hi;
      const g=ctx.createLinearGradient(0,y,0,pad.top+cH);
      g.addColorStop(0, isHi ? colorBright(color) : color);
      g.addColorStop(1, (isHi ? colorBright(color) : color)+'28');
      ctx.fillStyle=g; ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(x,y,barW-4,bH,3); else ctx.rect(x,y,barW-4,bH);
      ctx.fill();
      // Value label on hover
      if(isHi){
        ctx.fillStyle=color; ctx.font="bold 10px 'JetBrains Mono',monospace"; ctx.textAlign='center';
        ctx.fillText(fmt(d.v), x+(barW-4)/2, Math.max(y-4, 10));
      }
      const step=Math.max(1,Math.floor(arr.length/18));
      if(i%step===0){ ctx.fillStyle='#8b96b8'; ctx.font="9px 'JetBrains Mono',monospace"; ctx.textAlign='center'; ctx.fillText(d.k,x+(barW-4)/2,H-4); }
    });
  }
  redraw();

  // Mouse events
  c.onmousemove = e => {
    const rect=c.getBoundingClientRect();
    const mx=(e.clientX-rect.left)*(W/rect.width);
    const idx=Math.floor(mx/barW);
    if(idx>=0&&idx<arr.length){
      redraw(idx);
      showTooltip(e, `<b>${arr[idx].k}</b><br>${fmt(arr[idx].v)}${opts.unit||''}`);
    }
  };
  c.onmouseleave = () => { redraw(); hideTooltip(); };
}

function drawLine(id, series, opts={}) {
  // series = [{label,color,data:[{k,v}]}]
  const c=document.getElementById(id); if(!c||!series.length)return;
  const dpr=window.devicePixelRatio||1;
  const W=c.parentElement?.clientWidth||600;
  const H=opts.height||160;
  c.style.width='100%'; c.width=W*dpr; c.height=H*dpr;
  const ctx=c.getContext('2d'); ctx.scale(dpr,dpr);
  const pad={top:12,bot:24,left:36,right:10};
  const cW=W-pad.left-pad.right, cH=H-pad.top-pad.bot;
  ctx.clearRect(0,0,W,H);
  const allVals=series.flatMap(s=>s.data.map(d=>d.v));
  const maxV=Math.max(...allVals,1);
  const allKeys=[...new Set(series.flatMap(s=>s.data.map(d=>d.k)))].sort();
  if(!allKeys.length)return;
  // Grid lines
  ctx.strokeStyle='#e8edf8'; ctx.lineWidth=1;
  [0.25,0.5,0.75,1].forEach(f=>{
    const y=pad.top+cH*(1-f);
    ctx.beginPath(); ctx.moveTo(pad.left,y); ctx.lineTo(pad.left+cW,y); ctx.stroke();
    ctx.fillStyle='#8b96b8'; ctx.font="9px 'JetBrains Mono',monospace"; ctx.textAlign='right';
    ctx.fillText(fmt(Math.round(maxV*f)),pad.left-4,y+3);
  });
  // X labels
  const step=Math.max(1,Math.floor(allKeys.length/10));
  allKeys.forEach((k,i)=>{
    if(i%step!==0)return;
    const x=pad.left+i/(allKeys.length-1||1)*cW;
    ctx.fillStyle='#8b96b8'; ctx.font="9px 'JetBrains Mono',monospace"; ctx.textAlign='center';
    ctx.fillText(k,x,H-5);
  });
  // Series
  series.forEach(s=>{
    const pts=allKeys.map(k=>{ const d=s.data.find(d=>d.k===k); return d?d.v:null; });
    ctx.beginPath(); ctx.strokeStyle=s.color; ctx.lineWidth=2.5;
    let first=true;
    pts.forEach((v,i)=>{
      if(v==null)return;
      const x=pad.left+i/(allKeys.length-1||1)*cW;
      const y=pad.top+cH*(1-v/maxV);
      if(first){ctx.moveTo(x,y);first=false;}else ctx.lineTo(x,y);
    });
    ctx.stroke();
    // Dots
    pts.forEach((v,i)=>{
      if(v==null)return;
      const x=pad.left+i/(allKeys.length-1||1)*cW;
      const y=pad.top+cH*(1-v/maxV);
      ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2);
      ctx.fillStyle=s.color; ctx.fill();
    });
  });

  // Tooltip on mousemove
  c.onmousemove = e => {
    const rect=c.getBoundingClientRect();
    const mx=(e.clientX-rect.left)*(W/rect.width)-pad.left;
    const idx=Math.round(mx/cW*(allKeys.length-1));
    if(idx>=0&&idx<allKeys.length){
      const lines=series.map(s=>{
        const d=s.data.find(d=>d.k===allKeys[idx]);
        return d?`<span style="color:${s.color}">●</span> ${s.label||''}: <b>${fmt(d.v)}</b>`:'';
      }).filter(Boolean).join('<br>');
      showTooltip(e, `<b>${allKeys[idx]}</b><br>${lines}`);
    }
  };
  c.onmouseleave = () => hideTooltip();
}

function drawDonut(cId, legId, data, colors) {
  const c=document.getElementById(cId); if(!c||!data.length)return;
  const pal=colors||COLORS;
  const ctx=c.getContext('2d');
  const W=c.width/window.devicePixelRatio||140;
  const CX=W/2, CY=W/2, R=W/2-10, RIN=W/2-32;
  const total=data.reduce((s,d)=>s+(d.cnt||d.v||0),0);

  // Store arc ranges for hit-test
  const arcs=[];
  let a=-Math.PI/2;
  data.forEach((d,i)=>{
    const v=d.cnt||d.v||0; const da=v/total*Math.PI*2;
    arcs.push({start:a, end:a+da, i, d});
    a+=da;
  });

  function redraw(hi=-1){
    ctx.clearRect(0,0,c.width,c.height);
    const dpr=window.devicePixelRatio||1;
    ctx.save(); ctx.scale(dpr,dpr);
    arcs.forEach(({start,end,i,d})=>{
      const isHi=i===hi;
      const rr=isHi?R+4:R;
      ctx.beginPath(); ctx.moveTo(CX,CY); ctx.arc(CX,CY,rr,start,end); ctx.closePath();
      ctx.fillStyle=isHi?colorBright(pal[i%pal.length]):pal[i%pal.length]; ctx.fill();
      if(isHi){ ctx.strokeStyle='#fff'; ctx.lineWidth=2; ctx.stroke(); }
    });
    ctx.beginPath(); ctx.arc(CX,CY,RIN,0,Math.PI*2);
    ctx.fillStyle='#ffffff'; ctx.fill();
    ctx.restore();
  }
  redraw();

  c.onmousemove = e => {
    const rect=c.getBoundingClientRect();
    const mx=e.clientX-rect.left-CX, my=e.clientY-rect.top-CY;
    const dist=Math.sqrt(mx*mx+my*my);
    if(dist<RIN||dist>R+8){ redraw(); hideTooltip(); return; }
    let ang=Math.atan2(my,mx); if(ang<-Math.PI/2)ang+=Math.PI*2;
    const hit=arcs.find(ar=>ang>=ar.start&&ang<ar.end);
    if(hit){
      redraw(hit.i);
      const v=hit.d.cnt||hit.d.v||0;
      const pct=total?Math.round(v/total*100):0;
      showTooltip(e,`<b>${hit.d.pub_type||hit.d.name||'—'}</b><br>${fmt(v)} (${pct}%)`);
    }
  };
  c.onmouseleave=()=>{ redraw(); hideTooltip(); };

  if(legId){
    document.getElementById(legId).innerHTML=data.map((d,i)=>`
      <div class="dl-row"><div class="dl-dot" style="background:${pal[i%pal.length]}"></div>
      <div class="dl-name">${d.pub_type||d.name||'—'}</div>
      <div class="dl-val">${fmt(d.cnt||d.v||0)}</div></div>`).join('');
  }
}

function drawRadar(id, series, labels, opts={}) {
  // series=[{label,color,values:[...]}], labels=[...]
  const c=document.getElementById(id); if(!c)return;
  const W=opts.size||220, H=opts.size||220;
  const dpr=window.devicePixelRatio||1;
  c.width=W*dpr; c.height=H*dpr; c.style.width=W+'px'; c.style.height=H+'px';
  const ctx=c.getContext('2d'); ctx.scale(dpr,dpr);
  const cx=W/2, cy=H/2, r=Math.min(cx,cy)-30;
  const n=labels.length;
  const angle=i=>-Math.PI/2+i/n*Math.PI*2;
  ctx.clearRect(0,0,W,H);
  // Web
  [0.25,0.5,0.75,1].forEach(f=>{
    ctx.beginPath(); ctx.strokeStyle='#e8edf8'; ctx.lineWidth=1;
    labels.forEach((_,i)=>{ const a=angle(i); const x=cx+r*f*Math.cos(a),y=cy+r*f*Math.sin(a); i===0?ctx.moveTo(x,y):ctx.lineTo(x,y); });
    ctx.closePath(); ctx.stroke();
  });
  // Spokes + labels
  labels.forEach((lbl,i)=>{
    const a=angle(i);
    ctx.beginPath(); ctx.strokeStyle='#dde3f0'; ctx.lineWidth=1;
    ctx.moveTo(cx,cy); ctx.lineTo(cx+r*Math.cos(a),cy+r*Math.sin(a)); ctx.stroke();
    const lx=cx+(r+16)*Math.cos(a), ly=cy+(r+16)*Math.sin(a);
    ctx.fillStyle='#4a5578'; ctx.font="bold 9px 'Sora',sans-serif"; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(lbl,lx,ly);
  });
  // Series
  series.forEach(s=>{
    const maxV=Math.max(...series.flatMap(sr=>sr.values),1);
    ctx.beginPath(); ctx.strokeStyle=s.color; ctx.lineWidth=2; ctx.fillStyle=s.color+'30';
    s.values.forEach((v,i)=>{
      const a=angle(i); const rr=v/maxV*r;
      const x=cx+rr*Math.cos(a), y=cy+rr*Math.sin(a);
      i===0?ctx.moveTo(x,y):ctx.lineTo(x,y);
    });
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Dots
    s.values.forEach((v,i)=>{
      const a=angle(i); const rr=v/maxV*r;
      ctx.beginPath(); ctx.arc(cx+rr*Math.cos(a),cy+rr*Math.sin(a),3.5,0,Math.PI*2);
      ctx.fillStyle=s.color; ctx.fill();
    });
  });
}

function drawHist(id, data, opts={}) {
  const c=document.getElementById(id); if(!c||!data.length)return;
  const dpr=window.devicePixelRatio||1;
  const H=opts.height||100; const W=c.parentElement?.clientWidth||400;
  c.width=W*dpr; c.height=H*dpr; c.style.width='100%';
  const ctx=c.getContext('2d'); ctx.scale(dpr,dpr);
  const maxV=Math.max(...data.map(d=>d.cnt),1);
  const bW=W/data.length;
  const pad={top:6,bot:18};
  const cH=H-pad.top-pad.bot;
  const color=opts.color||'#7c3aed';

  function redraw(hi=-1){
    ctx.clearRect(0,0,W,H);
    data.forEach((d,i)=>{
      const bH=Math.max(2,d.cnt/maxV*cH);
      const x=i*bW+1, y=pad.top+cH-bH;
      const isHi=i===hi;
      const g=ctx.createLinearGradient(0,y,0,pad.top+cH);
      g.addColorStop(0, isHi?colorBright(color):color);
      g.addColorStop(1, (isHi?colorBright(color):color)+'25');
      ctx.fillStyle=g; ctx.beginPath();
      if(ctx.roundRect)ctx.roundRect(x,y,bW-2,bH,2); else ctx.rect(x,y,bW-2,bH);
      ctx.fill();
      if(isHi){
        ctx.fillStyle=color; ctx.font="bold 10px 'JetBrains Mono',monospace"; ctx.textAlign='center';
        ctx.fillText(d.cnt, x+bW/2, Math.max(y-4,10));
      }
      if(i%3===0){ ctx.fillStyle='#8b96b8'; ctx.font="9px 'JetBrains Mono',monospace"; ctx.textAlign='center'; ctx.fillText(d.h_index,x+bW/2,H-3); }
    });
  }
  redraw();

  c.onmousemove = e => {
    const rect=c.getBoundingClientRect();
    const mx=(e.clientX-rect.left)*(W/rect.width);
    const idx=Math.floor(mx/bW);
    if(idx>=0&&idx<data.length){
      redraw(idx);
      showTooltip(e,`<b>H-индекс: ${data[idx].h_index}</b><br>${data[idx].cnt} судлаач`);
    }
  };
  c.onmouseleave=()=>{ redraw(); hideTooltip(); };
}

// ── Pager ─────────────────────────────────────────────────────
function pager(id, cur, total, cb) {
  const el=document.getElementById(id); if(!el)return;
  if(total<=1){el.innerHTML='';return;}
  const pages=[]; for(let i=1;i<=total;i++){ if(i===1||i===total||Math.abs(i-cur)<=2)pages.push(i); else if(pages[pages.length-1]!=='…')pages.push('…'); }
  el.innerHTML=[`<button class="pg" data-p="${cur-1}" ${cur===1?'disabled':''}>‹</button>`,
    ...pages.map(p=>p==='…'?`<span class="pg-dots">…</span>`:`<button class="pg${p===cur?' active':''}" data-p="${p}">${p}</button>`),
    `<button class="pg" data-p="${cur+1}" ${cur===total?'disabled':''}>›</button>`].join('');
  el.querySelectorAll('.pg[data-p]').forEach(b=>b.addEventListener('click',()=>{ const p=parseInt(b.dataset.p); if(!isNaN(p)&&p>=1&&p<=total&&!b.disabled)cb(p); }));
}

// ── Auth ──────────────────────────────────────────────────────
let currentUser=null;
const getToken=()=>localStorage.getItem('token');

async function checkAuth() {
  const tok=getToken(); if(!tok){renderUser(null);return;}
  try{ currentUser=await api('/api/auth/me'); renderUser(currentUser); }
  catch{ localStorage.removeItem('token'); currentUser=null; renderUser(null); }
}
function renderUser(u) {
  const tel=document.getElementById('topbarUser');
  const sel=document.getElementById('sidebarUser');
  if(u){
    tel.innerHTML='';
    sel.innerHTML='';
  } else {
    tel.innerHTML='';
    sel.innerHTML='';
  }
}
function showAuthModal(){ document.getElementById('authModal').classList.remove('hidden'); }
function closeAuthModal(){ document.getElementById('authModal').classList.add('hidden'); }
function switchAuthTab(tab){
  ['login','register'].forEach(t=>{
    document.getElementById('tab'+cap(t)).classList.toggle('active',t===tab);
    document.getElementById('auth'+cap(t)+'Form').style.display=t===tab?'':'none';
  });
}
async function doLogin(){
  const username=document.getElementById('loginUser').value.trim(), password=document.getElementById('loginPass').value;
  document.getElementById('loginErr').textContent='';
  try{ const r=await api('/api/auth/login',{method:'POST',body:JSON.stringify({username,password})}); localStorage.setItem('token',r.token); currentUser={username:r.username,role:r.role}; renderUser(currentUser); closeAuthModal(); }
  catch(e){ document.getElementById('loginErr').textContent=e.message; }
}
async function doRegister(){
  const username=document.getElementById('regUser').value.trim(), password=document.getElementById('regPass').value;
  document.getElementById('regErr').textContent='';
  try{ await api('/api/auth/register',{method:'POST',body:JSON.stringify({username,password})}); switchAuthTab('login'); document.getElementById('loginUser').value=username; }
  catch(e){ document.getElementById('regErr').textContent=e.message; }
}
async function doLogout(){ await api('/api/auth/logout',{method:'POST'}).catch(()=>{}); localStorage.removeItem('token'); currentUser=null; renderUser(null); if(currentPage==='myprofile')showPage('home'); }

// ── Year filter ────────────────────────────────────────────────
let yearFilter={from:'',to:''};
async function loadYearOptions(){
  try{ const ys=await api('/api/years');
    ['yearFrom','yearTo'].forEach(id=>{ const sel=document.getElementById(id); ys.forEach(y=>{ const o=document.createElement('option'); o.value=y;o.textContent=y; sel.appendChild(o); }); });
  }catch{}
}
function applyYearFilter(){ yearFilter.from=document.getElementById('yearFrom').value; yearFilter.to=document.getElementById('yearTo').value; refreshPage(); }
function clearYearFilter(){ document.getElementById('yearFrom').value=''; document.getElementById('yearTo').value=''; yearFilter={from:'',to:''}; refreshPage(); }
const yearParams=()=>{ const p={}; if(yearFilter.from)p.yearFrom=yearFilter.from; if(yearFilter.to)p.yearTo=yearFilter.to; return p; };
function refreshPage(){ const m={home:initHome,documents:()=>{docState.page=1;loadDocs();},reports:()=>loadReport(currentReportType)}; m[currentPage]?.(); }

// ── Router ─────────────────────────────────────────────────────
let currentPage='home', prevPage='home', currentReportType='overview';
function showPage(name){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.remove('active'));
  document.getElementById('page-'+name)?.classList.add('active');
  document.querySelector(`[data-page="${name}"]`)?.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');
  currentPage=name;
  const m={home:initHome,authors:initAuthors,documents:initDocs,affiliations:initAffils,reports:()=>loadReport(currentReportType),compare:()=>{if(compareIds.length>=2)loadCompare();}};
  m[name]?.();
}
document.querySelectorAll('[data-page]').forEach(el=>el.addEventListener('click',e=>{
  e.preventDefault(); const pg=el.dataset.page;
  if(pg==='myprofile'&&!currentUser){showAuthModal();return;}
  prevPage=currentPage==='author'?prevPage:currentPage; showPage(pg);
}));
document.querySelectorAll('.see-all').forEach(b=>b.addEventListener('click',()=>showPage(b.dataset.page)));
document.getElementById('backBtn')?.addEventListener('click',()=>showPage(prevPage||'authors'));
document.getElementById('affilBackBtn')?.addEventListener('click',()=>showPage('affiliations'));
document.getElementById('burgerBtn')?.addEventListener('click',()=>document.getElementById('sidebar').classList.toggle('open'));

// ── HOME ──────────────────────────────────────────────────────
let yearChartData=[], yearChartType='bar';
function setYearChartType(type,btn){
  yearChartType=type;
  document.querySelectorAll('.dc-btn').forEach(b=>b.classList.remove('active')); btn.classList.add('active');
  drawYearMain(yearChartData);
}
function drawYearMain(arr){
  yearChartData=arr;
  if(yearChartType==='line') drawLine('yearBarChart',[{label:'Бүтээл',color:'#2563eb',data:arr}],{height:160});
  else drawBars('yearBarChart',arr,{height:160,color:'#2563eb'});
}

async function initHome(){
  try{
    const res=await api('/api/stats?'+new URLSearchParams(yearParams()));
    document.getElementById('kpiRow').innerHTML=[
      {icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>`,val:fmt(res.authors),lbl:'Судлаачид',bg:'#dbeafe',c:'#2563eb',page:'authors'},
      {icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,val:fmt(res.docs),lbl:'Бүтээл',bg:'#d1fae5',c:'#059669',page:'documents'},
      {icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,val:fmt(res.cited),lbl:'Нийт иш татагдсан',bg:'#ede9fe',c:'#7c3aed',page:'reports'},
      {icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,val:res.maxH,lbl:'H-индекс (max)',bg:'#fef3c7',c:'#d97706',page:'reports'},
      {icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>`,val:res.affils,lbl:'Байгууллага',bg:'#cffafe',c:'#0891b2',page:'affiliations'},
    ].map(k=>`<div class="kpi kpi-link" onclick="showPage('${k.page}')" style="cursor:pointer"><div class="kpi-icon" style="background:${k.bg};color:${k.c}">${k.icon}</div><div class="kpi-val">${k.val}</div><div class="kpi-lbl">${k.lbl}</div></div>`).join('');
    document.getElementById('sbAuthors').textContent=res.authors;
    document.getElementById('sbDocs').textContent=fmt(res.docs);
    const yd=(res.yearDist||[]).filter(r=>r.yr>=2000).map(r=>({k:r.yr,v:r.cnt}));
    setTimeout(()=>{ drawYearMain(yd); drawDonut('typeDonut','typeDonutLeg',res.typeDist||[]); },60);
    document.getElementById('homeTopTbody').innerHTML=(res.topAuthors||[]).map((a,i)=>`
      <tr><td>${rnkEl(i)}</td>
      <td><div class="a-name" onclick="openAuthor(${a.id},'home')">${mnName(a)}</div><div class="a-lat">${a.indexed_name||''}</div></td>
      <td><span class="affil-chip affil-link" title="${a.affil_current||''}" onclick="event.stopPropagation();if('${a.affil_current}')openAffilDetail(encodeURIComponent('${a.affil_current||''}'))">${a.affil_current||'—'}</span></td>
      <td class="tc"><span class="num-b">${a.doc_count}</span></td>
      <td class="tc"><span class="num-g">${fmt(a.cited_by_count)}</span></td>
      <td class="tc"><span class="h-badge">${a.h_index}</span></td></tr>`).join('');
  }catch(e){console.error(e);}
}

// ── AUTHORS ───────────────────────────────────────────────────
const aS={page:1,search:'',ner:'',ovog:'',affil:'',sort:'cited_by_count'};
let affilLoaded=false, compareMode=false, compareIds=[], compareNames={};

async function initAuthors(){
  if(!affilLoaded){ try{ const af=await api('/api/affiliations'); const sel=document.getElementById('authAffil'); af.forEach(a=>{ const o=document.createElement('option'); o.value=a.name;o.textContent=a.name; sel.appendChild(o); }); affilLoaded=true; }catch{} }
  loadAuthors();
}

async function loadAuthors(){
  aS.search=document.getElementById('authSearch')?.value||'';
  aS.ner=document.getElementById('authNer')?.value||'';
  aS.ovog=document.getElementById('authOvog')?.value||'';
  aS.affil=document.getElementById('authAffil')?.value||'';
  aS.sort=document.getElementById('authSortSel')?.value||aS.sort;
  const p=new URLSearchParams({page:aS.page,limit:15,search:aS.search,ner:aS.ner,ovog:aS.ovog,affil:aS.affil,sort:aS.sort});
  try{
    const res=await api('/api/authors?'+p);
    document.getElementById('authTotal').textContent=res.total;
    const off=(res.page-1)*res.limit;
    const rows = res.data.map((a,i)=>{
      const chk = compareMode ? '<input type="checkbox" class="cmp-chk" onchange="toggleCmp('+a.id+',\''+((a.indexed_name||mnName(a)).replace(/'/g,"\\'"))+'\')" '+(compareIds.includes(a.id)?'checked':'')+'>': '';
      return '<tr><td>'+chk+'</td>'
        +'<td>'+rnkEl(off+i)+'</td>'
        +'<td><div class="a-name" onclick="openAuthor('+a.id+',\'authors\')">'+mnName(a)+'</div><div class="a-lat">'+(a.indexed_name||'')+'</div></td>'
        +'<td><span class="affil-chip affil-link" onclick="event.stopPropagation();if(\''+a.affil_current+'\')openAffilDetail(encodeURIComponent(\''+a.affil_current+'\'))" title="'+(a.affil_current||'')+'">'+(a.affil_current||'—')+'</span></td>'
        +'<td class="tc"><span class="num-b">'+a.doc_count+'</span></td>'
        +'<td class="tc"><span class="num-g">'+fmt(a.cited_by_count)+'</span></td>'
        +'<td class="tc"><span class="h-badge">'+a.h_index+'</span></td>'
        +'<td class="tc"><button class="btn-sm" onclick="openAuthor('+a.id+',\'authors\')">Харах</button></td></tr>';
    });
    document.getElementById('authTbody').innerHTML = rows.length ? rows.join('') : '<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--text3)">Олдсонгүй</td></tr>';
    pager('authPager',res.page,res.totalPages,p2=>{aS.page=p2;loadAuthors();});
  }catch{}
}

function setAuthSort(k){ document.getElementById('authSortSel').value=k; aS.page=1; loadAuthors(); }
const dAuth=debounce(()=>{aS.page=1;loadAuthors();},260);
document.getElementById('authSearch')?.addEventListener('input',dAuth);
document.getElementById('authNer')?.addEventListener('input',dAuth);
document.getElementById('authOvog')?.addEventListener('input',dAuth);
document.getElementById('authAffil')?.addEventListener('change',()=>{aS.page=1;loadAuthors();});
document.getElementById('authSortSel')?.addEventListener('change',()=>{aS.page=1;loadAuthors();});

function toggleCompareMode(){ compareMode=!compareMode; document.getElementById('cmpModeBtn').classList.toggle('active',compareMode); document.getElementById('cmpModeBtn').textContent=compareMode?'✕ Горим цуцлах':'+ Харьцуулах горим'; document.getElementById('compareTray').style.display=compareMode?'flex':'none'; loadAuthors(); }
function toggleCmp(id,name){ if(compareIds.includes(id)){compareIds=compareIds.filter(x=>x!==id);delete compareNames[id];}else{if(compareIds.length>=4){alert('Хамгийн ихдээ 4 судлаач');return;}compareIds.push(id);compareNames[id]=name;} renderCmpTray(); }
function renderCmpTray(){ document.getElementById('ctSlots').innerHTML=compareIds.map(id=>`<span class="ct-chip">${compareNames[id]}<span class="ct-chip-x" onclick="toggleCmp(${id},'')">✕</span></span>`).join(''); }
function goCompare(){ if(compareIds.length<2){alert('2+ судлаач сонгоно уу');return;} showPage('compare'); }
function clearCompare(){ compareIds=[];compareNames={};renderCmpTray();loadAuthors(); }

// ── AUTHOR DETAIL ─────────────────────────────────────────────
let curAuthorId=null, authorYf='', authorYt='';

async function openAuthor(id,from){
  prevPage=from||'authors'; curAuthorId=id; authorYf=''; authorYt='';
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-author').classList.add('active');
  currentPage='author'; document.getElementById('sidebar').classList.remove('open');
  window.scrollTo(0,0); await loadAuthorPage(id,1);
}

async function loadAuthorPage(id,page){
  const yp=new URLSearchParams({page,limit:20}); if(authorYf)yp.set('yearFrom',authorYf); if(authorYt)yp.set('yearTo',authorYt);
  try{
    const res=await api(`/api/authors/${id}?${yp}`); const a=res.author;
    if(page===1){
      const ini=(cap(a.ner||'?')[0]||'?')+(cap(a.ovog||'')[0]||'');
      document.getElementById('authorSide').innerHTML=`
        <div class="av-circle">${ini}</div>
        <div class="av-name">${mnName(a)}</div>
        <div class="av-lat">${a.indexed_name||''}</div>
        ${a.affil_current?`<div class="av-affil">🏛 ${a.affil_current}</div>`:''}
        <div class="av-stats">
          <div class="avs-row"><span class="avs-lbl">Бүтээл</span><span class="avs-val" style="color:var(--accent)">${a.doc_count}</span></div>
          <div class="avs-row"><span class="avs-lbl">Иш татагдсан</span><span class="avs-val" style="color:var(--green)">${fmt(a.cited_by_count)}</span></div>
          <div class="avs-row"><span class="avs-lbl">Нийт цитат</span><span class="avs-val" style="color:var(--amber)">${fmt(a.citation_count)}</span></div>
          <div class="avs-row"><span class="avs-lbl">H-индекс</span><span class="avs-val" style="color:var(--purple)">${a.h_index}</span></div>
        </div>
        ${res.topDoc?`<div style="margin-top:14px;background:var(--surface2);border-radius:9px;padding:11px;border:1px solid var(--border)">
          <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:5px;font-weight:700">Их иш татагдсан</div>
          <div style="font-size:12px;font-weight:600;line-height:1.4;margin-bottom:5px">${res.topDoc.doc_title}</div>
          <span class="num-g">${fmt(res.topDoc.cite_count)} иш</span></div>`:''}
        ${res.topJournals?.length?`<div style="margin-top:10px;background:var(--surface2);border-radius:9px;padding:11px;border:1px solid var(--border)">
          <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;font-weight:700">Топ сэтгүүлүүд</div>
          ${res.topJournals.map(j=>`<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px"><span style="color:var(--text2);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:6px">${j.pub_name}</span><span class="num-b">${j.cnt}</span></div>`).join('')}
        </div>`:''}`;
      const yd=(res.yearDist||[]).map(r=>({k:r.yr,v:r.cnt}));
      const yrChips=`<div class="yr-range-bar"><span style="font-size:11px;color:var(--text3);font-weight:600">Он:</span>
        <span class="yr-chip active" onclick="setAuthorYear('','',this)">Бүгд</span>
        ${[2020,2015,2010].filter(y=>(res.yearDist||[]).some(r=>r.yr>=y)).map(y=>`<span class="yr-chip" onclick="setAuthorYear('${y}','',this)">${y}+</span>`).join('')}
      </div>`;
      document.getElementById('authorMain').innerHTML=`
        ${yrChips}
        <div class="charts-2">
          <div class="chart-card"><div class="cc-hd">Жилийн хэвлэлийн тоо</div><div class="bar-scroll-wrap"><canvas id="aYearC" height="120"></canvas></div></div>
          <div class="chart-card"><div class="cc-hd">Хэвлэлийн төрөл</div><div class="donut-wrap"><canvas id="aDonut" width="140" height="140"></canvas><div id="aDonutLeg"></div></div></div>
        </div>
        <div class="pub-list" id="pubListWrap">
          <div class="pub-list-header"><div class="cc-hd">Бүтээлүүд</div><span class="count-badge" id="pubCnt">—</span></div>
          <div id="pubListBody"></div><div class="pager" id="pubPager"></div>
        </div>`;
      setTimeout(()=>{ if(yd.length)drawBars('aYearC',yd,{height:120}); if(res.typeDist?.length)drawDonut('aDonut','aDonutLeg',res.typeDist); },60);
    }
    document.getElementById('pubCnt').textContent=res.totalDocs+' нийт';
    document.getElementById('pubListBody').innerHTML=res.docs.length?res.docs.map(d=>`
      <div class="pub-row">
        <div class="pub-cite">${fmt(d.cite_count)}</div>
        <div class="pub-body">
          <div class="pub-title">${d.doc_title||'—'}</div>
          <div class="pub-meta">${typePill(d.pub_type)}${d.year?`<span>${d.year}</span>`:''}${d.pub_name?`<span class="pub-jname">${d.pub_name}</span>`:''}${d.doi?`<span class="pub-doi"><a href="https://doi.org/${d.doi}" target="_blank">DOI ↗</a></span>`:''}</div>
        </div>
      </div>`):'<p style="padding:16px;color:var(--text3)">Тухайн хугацаанд бүтээл байхгүй</p>';
    pager('pubPager',res.page,res.totalPages,p2=>loadAuthorPage(id,p2));
  }catch(e){console.error(e);}
}
function setAuthorYear(f,t,el){ authorYf=f;authorYt=t; document.querySelectorAll('.yr-chip').forEach(c=>c.classList.remove('active')); el.classList.add('active'); loadAuthorPage(curAuthorId,1); }

// ── DOCUMENTS ─────────────────────────────────────────────────
const docState={page:1};
async function initDocs(){ loadDocs(); }
async function loadDocs(){
  const p=new URLSearchParams({page:docState.page,limit:20,search:document.getElementById('docSearch')?.value||'',type:document.getElementById('docType')?.value||'',sort:document.getElementById('docSort')?.value||'cite_count',...yearParams()});
  try{
    const res=await api('/api/documents?'+p);
    document.getElementById('docTotal').textContent=res.total;
    document.getElementById('docTbody').innerHTML=res.data.length?res.data.map(d=>`
      <tr><td><div style="font-weight:600;font-size:13px;line-height:1.4">${d.doc_title||'—'}</div><div style="font-size:11px;color:var(--text3)">${d.author_name||''}</div></td>
      <td><span style="font-size:11.5px;color:var(--text2)">${d.pub_name||'—'}</span></td>
      <td>${typePill(d.pub_type)}</td>
      <td class="tc"><span style="font-family:var(--mono);font-size:12px">${d.year||'—'}</span></td>
      <td class="tc"><span class="num-g">${fmt(d.cite_count)}</span></td>
      <td class="tc">${d.doi?`<a href="https://doi.org/${d.doi}" target="_blank" style="color:var(--accent);font-size:11.5px;font-weight:600">↗</a>`:'—'}</td></tr>`)
      :'<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--text3)">Олдсонгүй</td></tr>';
    pager('docPager',res.page,res.totalPages,p2=>{docState.page=p2;loadDocs();});
  }catch{}
}
const dDoc=debounce(()=>{docState.page=1;loadDocs();},280);
document.getElementById('docSearch')?.addEventListener('input',dDoc);
document.getElementById('docType')?.addEventListener('change',()=>{docState.page=1;loadDocs();});
document.getElementById('docSort')?.addEventListener('change',()=>{docState.page=1;loadDocs();});

// ── AFFILIATIONS ──────────────────────────────────────────────
let affilsData=null;
async function initAffils(){
  if(affilsData){renderAffilGrid(affilsData);return;}
  try{ affilsData=await api('/api/affiliations'); renderAffilGrid(affilsData); }catch{}
}

function renderAffilGrid(data){
  // Sort options
  const sort=document.getElementById('affilSort')?.value||'total_cited';
  const sorted=[...data].sort((a,b)=>(b[sort]||0)-(a[sort]||0));
  const maxCited=Math.max(...sorted.map(a=>a.total_cited),1);
  const maxDocs=Math.max(...sorted.map(a=>a.total_docs),1);
  document.getElementById('affilGrid').innerHTML=sorted.map((a,i)=>{
    const c=COLORS[i%COLORS.length];
    const cpd=a.cite_per_doc||0;
    return`<div class="affil-card" onclick="openAffilDetail('${encodeURIComponent(a.name)}')" style="--ac:${c}">
      <div class="ac-head">
        <div class="ac-icon" style="background:${c}18;color:${c}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>
        </div>
        <div class="ac-name">${a.name}</div>
        <div class="ac-count" style="background:${c}18;color:${c}">${a.author_count} судлаач</div>
      </div>
      <div class="ac-metrics">
        <div class="acm"><div class="acm-val" style="color:${c}">${fmt(a.total_docs)}</div><div class="acm-lbl">Бүтээл</div></div>
        <div class="acm"><div class="acm-val" style="color:var(--green)">${fmt(a.total_cited)}</div><div class="acm-lbl">Иш</div></div>
        <div class="acm"><div class="acm-val" style="color:var(--purple)">${a.max_h}</div><div class="acm-lbl">H max</div></div>
      </div>
      <div class="ac-extra">
        <div class="ace-row"><span class="ace-lbl">H-индекс (дундаж)</span><span class="ace-val">${a.avg_h}</span></div>
        <div class="ace-row"><span class="ace-lbl">Иш / бүтээл</span><span class="ace-val" style="color:var(--amber)">${cpd}</span></div>
        <div class="prog-bar"><div class="prog-fill" style="width:${Math.round(a.total_cited/maxCited*100)}%;background:${c}"></div></div>
      </div>
    </div>`;
  }).join('');
}

document.getElementById('affilSort')?.addEventListener('change',()=>{ if(affilsData)renderAffilGrid(affilsData); });

async function openAffilDetail(enc){
  const name=decodeURIComponent(enc);
  try{
    const {authors,topDocs,topJournals,yearDist,typeDist,hStats}=await api('/api/affiliations/'+encodeURIComponent(name));
    const totalCited=authors.reduce((s,a)=>s+(a.cited_by_count||0),0);
    const totalDocs=authors.reduce((s,a)=>s+(a.doc_count||0),0);
    const cpd=totalDocs?Math.round(totalCited/totalDocs*100)/100:0;

    document.getElementById('affilSide').innerHTML=`
      <div class="av-circle" style="font-size:22px">🏛</div>
      <div class="av-name" style="font-size:13px;line-height:1.35;text-align:center">${name}</div>
      <div class="av-stats" style="margin-top:14px">
        <div class="avs-row"><span class="avs-lbl">Судлаачид</span><span class="avs-val" style="color:var(--accent)">${authors.length}</span></div>
        <div class="avs-row"><span class="avs-lbl">Нийт бүтээл</span><span class="avs-val">${fmt(totalDocs)}</span></div>
        <div class="avs-row"><span class="avs-lbl">Нийт иш</span><span class="avs-val" style="color:var(--green)">${fmt(totalCited)}</span></div>
        <div class="avs-row"><span class="avs-lbl">Иш / бүтээл</span><span class="avs-val" style="color:var(--amber)">${cpd}</span></div>
        <div class="avs-row"><span class="avs-lbl">H-индекс (avg)</span><span class="avs-val" style="color:var(--purple)">${hStats?.avg||'—'}</span></div>
        <div class="avs-row"><span class="avs-lbl">H-индекс (max)</span><span class="avs-val" style="color:var(--purple)">${hStats?.mx||'—'}</span></div>
      </div>`;

    const yd=(yearDist||[]).map(r=>({k:r.yr,v:r.cnt}));
    document.getElementById('affilMain').innerHTML=`
      <div class="charts-2">
        <div class="chart-card"><div class="cc-hd">Жилийн хэвлэлийн тоо</div><div class="bar-scroll-wrap"><canvas id="afYearC" height="110"></canvas></div></div>
        <div class="chart-card"><div class="cc-hd">Хэвлэлийн төрөл</div><div class="donut-wrap"><canvas id="afDonut" width="120" height="120"></canvas><div id="afDonutLeg"></div></div></div>
      </div>
      <div class="chart-card" style="margin-bottom:0">
        <div class="cc-hd">H-индексийн тархалт</div>
        <canvas id="afHist" height="90"></canvas>
      </div>
      <div class="pub-list">
        <div class="pub-list-header"><div class="cc-hd">Судлаачид</div></div>
        ${authors.map((a,i)=>`
          <div class="pub-row" style="cursor:pointer" onclick="openAuthor(${a.id},'affil-detail')">
            <div class="pub-cite" style="font-size:11px;color:var(--text3);min-width:24px">${i+1}</div>
            <div class="pub-body"><div class="pub-title" style="font-size:13px">${mnName(a)}</div>
              <div class="pub-meta"><span class="num-g">${fmt(a.cited_by_count)} иш</span><span class="num-b">${a.doc_count} бүтээл</span><span class="h-badge">H:${a.h_index}</span></div>
            </div>
          </div>`).join('')}
      </div>
      ${topJournals?.length?`<div class="pub-list">
        <div class="pub-list-header"><div class="cc-hd">Топ сэтгүүлүүд</div></div>
        <table class="tbl"><thead><tr><th>#</th><th>Сэтгүүл</th><th class="tc">Нийт</th><th class="tc">Иш</th><th class="tc">Дундаж иш</th></tr></thead>
        <tbody>${topJournals.map((j,i)=>`<tr><td>${rnkEl(i)}</td><td style="font-weight:600;font-size:12.5px">${j.pub_name}</td><td class="tc"><span class="num-b">${j.cnt}</span></td><td class="tc"><span class="num-g">${fmt(j.cited)}</span></td><td class="tc">${j.avg_cite}</td></tr>`).join('')}</tbody></table>
      </div>`:''}
      ${topDocs.length?`<div class="pub-list">
        <div class="pub-list-header"><div class="cc-hd">Их иш татагдсан бүтээлүүд</div></div>
        ${topDocs.slice(0,8).map(d=>`<div class="pub-row"><div class="pub-cite">${fmt(d.cite_count)}</div><div class="pub-body"><div class="pub-title">${d.doc_title||'—'}</div><div class="pub-meta">${typePill(d.pub_type)}${d.year?`<span>${d.year}</span>`:''}${d.pub_name?`<span class="pub-jname">${d.pub_name}</span>`:''}${d.doi?`<span class="pub-doi"><a href="https://doi.org/${d.doi}" target="_blank">DOI ↗</a></span>`:''}</div></div></div>`).join('')}
      </div>`:''} `;

    // Draw charts
    const hHistData=authors.map(a=>({h_index:a.h_index,cnt:1}));
    const hBuckets=[];
    for(let h=0;h<=39;h++){const cnt=authors.filter(a=>a.h_index===h).length; if(cnt>0||h<=authors.reduce((m,a)=>Math.max(m,a.h_index),0))hBuckets.push({h_index:h,cnt});}
    setTimeout(()=>{
      if(yd.length)drawBars('afYearC',yd,{height:110});
      if(typeDist?.length)drawDonut('afDonut','afDonutLeg',typeDist);
      if(hBuckets.length)drawHist('afHist',hBuckets,{height:90,color:'#7c3aed'});
    },60);

    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    document.getElementById('page-affil-detail').classList.add('active');
    currentPage='affil-detail'; document.getElementById('sidebar').classList.remove('open');
    window.scrollTo(0,0);
  }catch(e){console.error(e);}
}

// ── COMPARE ───────────────────────────────────────────────────
async function loadCompare(){
  if(compareIds.length<2)return;
  try{
    const res=await api(`/api/compare?ids=${compareIds.join(',')}`);
    const authors=res.authors; const n=authors.length;
    const gcols=`repeat(${n},1fr)`;
    const metrics=[
      ['Бүтээл',a=>a.doc_count,'num-b'],
      ['Иш татагдсан',a=>a.cited_by_count,'num-g'],
      ['H-индекс',a=>a.h_index,'h-badge'],
      ['Иш / бүтээл',a=>a.citePerDoc,'num-a'],
      ['Идэвхтэй жил',a=>a.activeYears,''],
    ];
    // Radar data
    const radarLabels=['Бүтээл','Иш','H-индекс','Иш/Бүтээл','Идэвхт жил'];
    const radarSeries=authors.map((a,i)=>({
      label:a.indexed_name||mnName(a), color:COLORS[i],
      values:[a.doc_count, a.cited_by_count, a.h_index*10, a.citePerDoc*5, a.activeYears*3]
    }));

    document.getElementById('compareContent').innerHTML=`
      <div class="cmp-wrap">
        <!-- Author cards -->
        <div class="cmp-authors-row" style="grid-template-columns:${gcols}">
          ${authors.map((a,i)=>`
            <div class="cmp-author-card" onclick="openAuthor(${a.id},'compare')">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
                <div style="width:36px;height:36px;border-radius:50%;background:${COLORS[i]};display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;font-size:13px;flex-shrink:0">${(a.indexed_name||mnName(a))[0]}</div>
                <div><div style="font-weight:800;font-size:13.5px">${mnName(a)}</div><div style="font-size:11px;color:var(--text3)">${a.indexed_name||''}</div></div>
              </div>
              <div style="font-size:11.5px;color:var(--text2);background:var(--surface2);border-radius:6px;padding:6px 8px">${a.affil_current||'—'}</div>
            </div>`).join('')}
        </div>

        <!-- Metrics comparison -->
        <div class="cmp-metrics-table">
          ${metrics.map(([lbl,fn,cls])=>{
            const vals=authors.map(a=>+(fn(a)||0)); const maxV=Math.max(...vals);
            return`<div class="cmp-metric-row" style="grid-template-columns:${gcols} 100px">
              ${authors.map((a,i)=>{
                const v=fn(a)||0; const isWin=v===maxV&&maxV>0;
                return`<div class="cmp-val${isWin?' win':''}">${cls==='h-badge'?`<span class="h-badge">${v}</span>`:v}</div>`;
              }).join('')}
              <div class="cmp-metric-lbl">${lbl}</div>
            </div>`;
          }).join('')}
        </div>

        <!-- Advantage summary -->
        <div style="display:grid;grid-template-columns:${gcols};gap:12px">
          ${authors.map((a,i)=>{
            const wins=metrics.filter(([,fn])=>{ const v=+(fn(a)||0); return v===Math.max(...authors.map(x=>+(fn(x)||0)))&&v>0; });
            return`<div style="background:${COLORS[i]}10;border:1.5px solid ${COLORS[i]}40;border-radius:10px;padding:14px">
              <div style="font-weight:700;font-size:12.5px;margin-bottom:8px;color:${COLORS[i]}">${mnName(a)}</div>
              ${wins.length?wins.map(([lbl])=>`<div style="font-size:11.5px;color:var(--text2);display:flex;align-items:center;gap:5px;margin-bottom:4px"><span style="color:${COLORS[i]}">✓</span>${lbl}-р давуу</div>`).join('')
              :'<div style="font-size:11.5px;color:var(--text3)">Давуу талгүй</div>'}
            </div>`;
          }).join('')}
        </div>

        <!-- Radar chart -->
        <div class="chart-card">
          <div class="dc-hd"><div class="dc-title">5 метрикийн харьцуулалт (Radar)</div>
            <div style="display:flex;gap:10px">${authors.map((a,i)=>`<div style="display:flex;align-items:center;gap:5px;font-size:11.5px"><div style="width:10px;height:10px;border-radius:50%;background:${COLORS[i]}"></div>${a.indexed_name||mnName(a)}</div>`).join('')}</div>
          </div>
          <div style="display:flex;justify-content:center"><canvas id="cmpRadar"></canvas></div>
        </div>

        <!-- Overlapping line chart -->
        <div class="chart-card">
          <div class="dc-hd"><div class="dc-title">Жилийн бүтээлийн тоо (давхцсан)</div></div>
          <canvas id="cmpLine" height="160"></canvas>
        </div>

        <!-- Top docs side by side -->
        <div class="cmp-charts-grid" style="grid-template-columns:${gcols}">
          ${authors.map((a,i)=>`
            <div>
              <div class="chart-card" style="margin-bottom:12px"><div class="cc-hd" style="color:${COLORS[i]}">${a.indexed_name||mnName(a)} — Жилийн тоо</div><div class="bar-scroll-wrap"><canvas id="cmpBar${i}" height="90"></canvas></div></div>
              <div class="pub-list"><div class="pub-list-header"><div class="cc-hd">Top 3 бүтээл</div></div>
                ${(a.topDocs||[]).map(d=>`<div class="pub-row"><div class="pub-cite">${fmt(d.cite_count)}</div><div class="pub-body"><div class="pub-title" style="font-size:12px">${d.doc_title||'—'}</div><div class="pub-meta">${typePill(d.pub_type)}${d.year?`<span>${d.year}</span>`:''}</div></div></div>`).join('')}
              </div>
            </div>`).join('')}
        </div>
      </div>`;

    setTimeout(()=>{
      drawRadar('cmpRadar',radarSeries,radarLabels,{size:240});
      const lineSeries=authors.map((a,i)=>({label:a.indexed_name||mnName(a),color:COLORS[i],data:(a.yearDist||[]).filter(r=>r.yr>=2010).map(r=>({k:r.yr,v:r.cnt}))}));
      drawLine('cmpLine',lineSeries,{height:160});
      authors.forEach((a,i)=>{ const yd=(a.yearDist||[]).filter(r=>r.yr>=2010).map(r=>({k:r.yr,v:r.cnt})); drawBars(`cmpBar${i}`,yd,{height:90,color:COLORS[i]}); });
    },80);
  }catch(e){console.error(e);}
}

// ── REPORTS ───────────────────────────────────────────────────
let reportData=null;
document.getElementById('reportTabs')?.addEventListener('click',e=>{
  const btn=e.target.closest('.rtab'); if(!btn)return;
  const type=btn.dataset.rtype; if(type)loadReport(type,btn);
});

let reportAffilFilter = '';
function applyReportAffilFilter(){
  reportAffilFilter = document.getElementById('reportAffilFilter')?.value || '';
  loadReport(currentReportType);
}

async function loadReport(type,btn){
  currentReportType=type;
  document.querySelectorAll('.rtab').forEach(t=>t.classList.remove('active'));
  (btn||document.querySelector(`.rtab[data-rtype="${type}"]`))?.classList.add('active');
  if(type==='yearly'){showYearlyPicker();return;}
  const params = {type,...yearParams()};
  if(reportAffilFilter) params.affil = reportAffilFilter;
  try{
    reportData=await api('/api/reports?'+new URLSearchParams(params));
    // Populate affil dropdown on first load
    const sel=document.getElementById('reportAffilFilter');
    if(sel && sel.options.length===1 && reportData.affilList?.length){
      reportData.affilList.forEach(a=>{
        const o=document.createElement('option');
        o.value=a.name; o.textContent=a.name;
        sel.appendChild(o);
      });
    }
    // Restore selected affil
    if(sel) sel.value = reportAffilFilter;
    renderReport(reportData);
  }catch(e){console.error(e);}
}

function showYearlyPicker(){
  document.getElementById('reportContent').innerHTML=`
    <div class="yearly-picker">
      <span style="font-size:13px;color:var(--text2);font-weight:600">Тайлан харах он:</span>
      <select id="yrPickSel">${[...Array(27)].map((_,i)=>2025-i).map(y=>`<option value="${y}">${y}</option>`).join('')}</select>
      <button onclick="loadYearlyReport()">Тайлан үзэх →</button>
    </div>`;
}
async function loadYearlyReport(){
  const yr=document.getElementById('yrPickSel')?.value||2024;
  try{ reportData=await api('/api/reports?'+new URLSearchParams({type:'yearly',year:yr})); renderReport(reportData); }catch{}
}

function renderReport(data){
  // Show active filter banner
  const banner = reportAffilFilter
    ? `<div style="background:var(--accentl);border:1.5px solid #bfdbfe;border-radius:8px;padding:8px 14px;margin-bottom:12px;font-size:12.5px;display:flex;align-items:center;gap:8px">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.5"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>
        <span style="color:var(--accent);font-weight:600">Шүүлт: ${reportAffilFilter}</span>
        <span style="cursor:pointer;color:var(--accent);margin-left:4px" onclick="document.getElementById('reportAffilFilter').value='';applyReportAffilFilter()">✕ цэвэрлэх</span>
       </div>` : '';
  document.getElementById('reportContent').insertAdjacentHTML('afterbegin', banner);
  const el=document.getElementById('reportContent');

  if(data.type==='overview'){
    const yt=data.yearTrend||[];
    const yoyData=yt.map((r,i)=>{ const prev=yt[i-1]; const pct=prev&&prev.docs?Math.round((r.docs-prev.docs)/prev.docs*100):0; return{...r,pct}; });
    const maxPct=Math.max(...yoyData.map(r=>Math.abs(r.pct)),1);
    el.innerHTML=`
      <div class="report-kpi-grid">
        <div class="report-kpi"><div class="rk-val">${yt.length}</div><div class="rk-lbl">Хамрагдсан жил</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(yt.reduce((s,r)=>s+r.docs,0))}</div><div class="rk-lbl">Нийт бүтээл</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(yt.reduce((s,r)=>s+(r.cited||0),0))}</div><div class="rk-lbl">Нийт иш</div></div>
        <div class="report-kpi"><div class="rk-val">${yt.length?Math.max(...yt.map(r=>r.docs)):0}</div><div class="rk-lbl">Хамгийн олон (1 жил)</div></div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Жилийн бүтээлийн тоо (2000–)</div>
        <div style="padding:14px"><div class="bar-scroll-wrap"><canvas id="rptYearBar" height="140"></canvas></div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
        <div class="report-section">
          <div class="rs-hd">Жил тутмын өсөлт (%)</div>
          <table class="tbl"><thead><tr><th>Он</th><th class="tc">Бүтээл</th><th class="tc">Өсөлт %</th><th class="tc">Идэвхт судлаач</th></tr></thead>
          <tbody>${yoyData.filter(r=>r.yr>=2015).map(r=>`<tr><td><span style="font-family:var(--mono);font-weight:700">${r.yr}</span></td><td class="tc"><span class="num-b">${r.docs}</span></td><td class="tc"><span style="font-family:var(--mono);font-weight:700;color:${r.pct>=0?'var(--green)':'var(--red)'}">${r.pct>=0?'+':''}${r.pct}%</span></td><td class="tc">${r.active_authors||'—'}</td></tr>`).join('')}</tbody></table>
        </div>
        <div class="report-section">
          <div class="rs-hd">Хэвлэлийн төрөл</div>
          <table class="tbl"><thead><tr><th>Төрөл</th><th class="tc">Тоо</th><th class="tc">Нийт иш</th><th class="tc">Дундаж иш</th></tr></thead>
          <tbody>${(data.typeSummary||[]).map(t=>`<tr><td>${typePill(t.pub_type)}</td><td class="tc"><span class="num-b">${fmt(t.cnt)}</span></td><td class="tc"><span class="num-g">${fmt(t.total_cited)}</span></td><td class="tc">${t.avg_cited}</td></tr>`).join('')}</tbody></table>
        </div>
      </div>
      <div class="report-section">
        <div class="rs-hd">H-индексийн тархалт</div>
        <div style="padding:14px"><canvas id="rptHHist" height="100"></canvas></div>
      </div>`;
    setTimeout(()=>{
      drawBars('rptYearBar',yt.filter(r=>r.yr>=2000).map(r=>({k:r.yr,v:r.docs})),{height:140});
      if(data.hIndexDist?.length)drawHist('rptHHist',data.hIndexDist,{height:100,color:'#7c3aed'});
    },60);
  }

  if(data.type==='affiliation'){
    const afs=data.affiliations||[];
    const maxCited=Math.max(...afs.map(a=>a.total_cited),1);
    // Build affil trend series
    const trend=data.affilTrend||[];
    const top4=afs.slice(0,4).map(a=>a.name);
    const lineSeries=top4.map((name,i)=>({
      label:name.split(' ').slice(-2).join(' '), color:COLORS[i],
      data:trend.filter(r=>r.name===name).map(r=>({k:r.yr,v:r.cnt}))
    }));
    el.innerHTML=`
      <div class="report-section">
        <div class="rs-hd">Байгууллагын жилийн өсөлт (Top 4)</div>
        <div style="padding:14px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${top4.map((n,i)=>`<div style="display:flex;align-items:center;gap:5px;font-size:11.5px"><div style="width:10px;height:10px;border-radius:50%;background:${COLORS[i]}"></div>${n.split(' ').slice(-3).join(' ')}</div>`).join('')}</div>
          <canvas id="affilLineChart" height="160"></canvas>
        </div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Байгууллагын тайлан — Иш татагдсанаар</div>
        ${afs.map((a,i)=>`
          <div class="affil-rank-row">
            <div style="width:22px;flex-shrink:0">${rnkEl(i)}</div>
            <div class="arr-bar-wrap">
              <div class="arr-name" title="${a.name}">${a.name}</div>
              <div class="arr-prog"><div class="arr-fill" style="width:${Math.round(a.total_cited/maxCited*100)}%;background:${COLORS[i%COLORS.length]}"></div></div>
            </div>
            <div style="text-align:right;flex-shrink:0;padding-left:10px">
              <div class="num-g" style="font-size:13px">${fmt(a.total_cited)}</div>
              <div style="font-size:10.5px;color:var(--text3)">${a.author_count} судлаач</div>
            </div>
          </div>`).join('')}
      </div>
      <div class="report-section">
        <div class="rs-hd">Дэлгэрэнгүй харьцуулалт</div>
        <table class="tbl"><thead><tr><th>#</th><th>Байгууллага</th><th class="tc">Судлаач</th><th class="tc">Бүтээл</th><th class="tc">Нийт иш</th><th class="tc">Иш/бүтээл</th><th class="tc">H дундаж</th><th class="tc">H max</th></tr></thead>
        <tbody>${afs.map((a,i)=>`<tr><td>${rnkEl(i)}</td><td style="font-weight:600;font-size:12.5px">${a.name}</td><td class="tc"><span class="num-b">${a.author_count}</span></td><td class="tc">${fmt(a.total_docs)}</td><td class="tc"><span class="num-g">${fmt(a.total_cited)}</span></td><td class="tc"><span class="num-a">${a.cite_per_doc||'—'}</span></td><td class="tc">${a.avg_h}</td><td class="tc"><span class="h-badge">${a.max_h}</span></td></tr>`).join('')}</tbody></table>
      </div>`;
    setTimeout(()=>{ if(lineSeries.some(s=>s.data.length))drawLine('affilLineChart',lineSeries,{height:160}); },80);
  }

  if(data.type==='yearly'){
    const s=data.stats||{};
    el.innerHTML=`
      <div class="report-kpi-grid">
        <div class="report-kpi"><div class="rk-val">${data.year}</div><div class="rk-lbl">Тайлант он</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(s.total_docs)}</div><div class="rk-lbl">Нийт бүтээл</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(s.total_cited)}</div><div class="rk-lbl">Нийт иш</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(s.max_cited)}</div><div class="rk-lbl">Хамгийн их иш</div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 240px;gap:14px">
        <div class="report-section">
          <div class="rs-hd">Идэвхтэй судлаачид</div>
          <table class="tbl"><thead><tr><th>#</th><th>Судлаач</th><th>Байгууллага</th><th class="tc">Бүтээл</th><th class="tc">Иш</th></tr></thead>
          <tbody>${(data.topAuthors||[]).map((a,i)=>`<tr><td>${rnkEl(i)}</td><td><div class="a-name" onclick="openAuthor(${a.id},'reports')">${mnName(a)}</div><div class="a-lat">${a.indexed_name||''}</div></td><td><span class="affil-chip">${a.affil_current||'—'}</span></td><td class="tc"><span class="num-b">${a.docs_this_year}</span></td><td class="tc"><span class="num-g">${fmt(a.cited_this_year)}</span></td></tr>`).join('')}</tbody></table>
        </div>
        <div class="chart-card"><div class="cc-hd">Хэвлэлийн төрөл</div><canvas id="yrDonut" width="140" height="140"></canvas><div id="yrDonutLeg"></div></div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Их иш татагдсан бүтээлүүд (${data.year})</div>
        <table class="tbl"><thead><tr><th>Гарчиг</th><th>Сэтгүүл</th><th class="tc">Иш</th><th class="tc">Төрөл</th></tr></thead>
        <tbody>${(data.docs||[]).slice(0,15).map(d=>`<tr><td><div style="font-weight:600;font-size:12.5px">${d.doc_title||'—'}</div><div style="font-size:11px;color:var(--text3)">${d.author_name||''}</div></td><td style="font-size:11.5px;color:var(--text2)">${d.pub_name||'—'}</td><td class="tc"><span class="num-g">${fmt(d.cite_count)}</span></td><td class="tc">${typePill(d.pub_type)}</td></tr>`).join('')}</tbody></table>
      </div>`;
    setTimeout(()=>{ if(data.typeDist?.length)drawDonut('yrDonut','yrDonutLeg',data.typeDist); },60);
  }

  if(data.type==='top'){
    el.innerHTML=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div class="report-section">
        <div class="rs-hd">Top 20 судлаачид</div>
        <table class="tbl"><thead><tr><th>#</th><th>Судлаач</th><th class="tc">Иш</th><th class="tc">H</th></tr></thead>
        <tbody>${(data.topAuthors||[]).map((a,i)=>`<tr><td>${rnkEl(i)}</td><td><div class="a-name" onclick="openAuthor(${a.id},'reports')">${mnName(a)}</div><div class="a-lat" style="font-size:10px">${a.affil_current||''}</div></td><td class="tc"><span class="num-g">${fmt(a.cited_by_count)}</span></td><td class="tc"><span class="h-badge">${a.h_index}</span></td></tr>`).join('')}</tbody></table>
      </div>
      <div class="report-section">
        <div class="rs-hd">Top 20 их иш татагдсан бүтээл</div>
        <table class="tbl"><thead><tr><th>#</th><th>Бүтээл</th><th class="tc">Иш</th></tr></thead>
        <tbody>${(data.topCited||[]).map((d,i)=>`<tr><td>${rnkEl(i)}</td><td><div style="font-weight:600;font-size:12px;line-height:1.4">${d.doc_title||'—'}</div><div style="font-size:10.5px;color:var(--text3)">${d.year||''} · ${d.pub_name||''}</div></td><td class="tc"><span class="num-g">${fmt(d.cite_count)}</span></td></tr>`).join('')}</tbody></table>
      </div>
    </div>`;
  }

  if(data.type==='journals'){
    const jl=data.journals||[];
    const maxCnt=Math.max(...jl.map(j=>j.cnt),1);
    el.innerHTML=`
      <div class="report-kpi-grid">
        <div class="report-kpi"><div class="rk-val">${jl.length}</div><div class="rk-lbl">Нийт сэтгүүл</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(jl[0]?.cnt||0)}</div><div class="rk-lbl">Хамгийн их бүтээл</div></div>
        <div class="report-kpi"><div class="rk-val">${fmt(jl[0]?.total_cited||0)}</div><div class="rk-lbl">Хамгийн их иш</div></div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Top 6 сэтгүүлийн жилийн тренд</div>
        <div style="padding:14px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${jl.slice(0,6).map((j,i)=>`<div style="display:flex;align-items:center;gap:5px;font-size:11px"><div style="width:9px;height:9px;border-radius:50%;background:${COLORS[i]}"></div>${j.pub_name?.split(' ').slice(0,3).join(' ')}</div>`).join('')}</div>
          <canvas id="jrnlLine" height="150"></canvas>
        </div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Сэтгүүлийн дэлгэрэнгүй жагсаалт</div>
        ${jl.map((j,i)=>`
          <div class="affil-rank-row">
            <div style="width:22px;flex-shrink:0">${rnkEl(i)}</div>
            <div class="arr-bar-wrap">
              <div class="arr-name" title="${j.pub_name}">${j.pub_name}</div>
              <div class="arr-prog"><div class="arr-fill" style="width:${Math.round(j.cnt/maxCnt*100)}%;background:${COLORS[i%COLORS.length]}"></div></div>
            </div>
            <div style="display:grid;grid-template-columns:50px 60px 60px;gap:6px;text-align:right;flex-shrink:0;padding-left:10px">
              <div><div class="num-b" style="font-size:12px">${j.cnt}</div><div style="font-size:9.5px;color:var(--text3)">Бүтээл</div></div>
              <div><div class="num-g" style="font-size:12px">${fmt(j.total_cited)}</div><div style="font-size:9.5px;color:var(--text3)">Иш</div></div>
              <div><div class="num-a" style="font-size:12px">${j.avg_cite}</div><div style="font-size:9.5px;color:var(--text3)">Avg</div></div>
            </div>
          </div>`).join('')}
      </div>`;
    setTimeout(()=>{
      const jt=data.journalTrend||[];
      const top6=jl.slice(0,6).map(j=>j.pub_name);
      const ls=top6.map((name,i)=>({label:name.split(' ').slice(0,3).join(' '),color:COLORS[i],data:jt.filter(r=>r.pub_name===name).map(r=>({k:r.yr,v:r.cnt}))}));
      if(ls.some(s=>s.data.length))drawLine('jrnlLine',ls,{height:150});
    },80);
  }

  if(data.type==='hindex'){
    const groups=data.groups||[];
    el.innerHTML=`
      <div class="report-kpi-grid">
        ${groups.map(g=>`<div class="report-kpi"><div class="rk-val" style="color:var(--purple)">${g.cnt}</div><div class="rk-lbl">H: ${g.grp}</div><div style="font-size:11px;color:var(--text3);margin-top:3px">Avg бүтээл: ${g.avg_docs} · Avg иш: ${fmt(g.avg_cited)}</div></div>`).join('')}
      </div>
      <div class="report-section">
        <div class="rs-hd">H-индексийн тархалт (histogram)</div>
        <div style="padding:14px"><canvas id="hHistFull" height="120"></canvas></div>
      </div>
      <div class="report-section">
        <div class="rs-hd">H-индексээр Top 15 судлаач</div>
        <table class="tbl"><thead><tr><th>#</th><th>Судлаач</th><th>Байгууллага</th><th class="tc">H-индекс</th><th class="tc">Бүтээл</th><th class="tc">Иш</th></tr></thead>
        <tbody>${(data.topByH||[]).map((a,i)=>`<tr><td>${rnkEl(i)}</td><td><div class="a-name" onclick="openAuthor(${a.id},'reports')">${mnName(a)}</div><div class="a-lat">${a.indexed_name||''}</div></td><td><span class="affil-chip">${a.affil_current||'—'}</span></td><td class="tc"><span class="h-badge" style="font-size:13px">${a.h_index}</span></td><td class="tc"><span class="num-b">${a.doc_count}</span></td><td class="tc"><span class="num-g">${fmt(a.cited_by_count)}</span></td></tr>`).join('')}</tbody></table>
      </div>`;
    setTimeout(()=>{ if(data.hDist?.length)drawHist('hHistFull',data.hDist,{height:120,color:'#7c3aed'}); },60);
  }

  if(data.type==='growth'){
    const yt=data.yearly||[];
    const yoy=yt.map((r,i)=>{ const p=yt[i-1]; return{...r,pct:p&&p.docs?Math.round((r.docs-p.docs)/p.docs*100):0}; });
    const ag=data.affilGrowth||[];
    const top5names=[...new Set(ag.map(r=>r.name))].slice(0,5);
    const ls=top5names.map((n,i)=>({label:n.split(' ').slice(-2).join(' '),color:COLORS[i],data:ag.filter(r=>r.name===n).map(r=>({k:r.yr,v:r.cnt}))}));
    el.innerHTML=`
      <div class="report-section">
        <div class="rs-hd">Нийт бүтээлийн жилийн өсөлт</div>
        <div style="padding:14px"><canvas id="growthLine" height="140"></canvas></div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Байгууллагын өсөлтийн харьцуулалт</div>
        <div style="padding:14px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${top5names.map((n,i)=>`<div style="display:flex;align-items:center;gap:5px;font-size:11px"><div style="width:9px;height:9px;border-radius:50%;background:${COLORS[i]}"></div>${n.split(' ').slice(-3).join(' ')}</div>`).join('')}</div>
          <canvas id="growthAffilLine" height="160"></canvas>
        </div>
      </div>
      <div class="report-section">
        <div class="rs-hd">Жил тутмын дэлгэрэнгүй</div>
        <table class="tbl"><thead><tr><th>Он</th><th class="tc">Бүтээл</th><th class="tc">YoY %</th><th class="tc">Нийт иш</th><th class="tc">Идэвхт судлаач</th></tr></thead>
        <tbody>${yoy.filter(r=>r.yr>=2015).reverse().map(r=>`<tr><td><span style="font-family:var(--mono);font-weight:700">${r.yr}</span></td><td class="tc"><span class="num-b">${r.docs}</span></td><td class="tc"><span style="font-weight:700;font-family:var(--mono);color:${r.pct>=0?'var(--green)':'var(--red)'}">${r.pct>=0?'+':''}${r.pct}%</span></td><td class="tc"><span class="num-g">${fmt(r.cited)}</span></td><td class="tc">${r.active_authors}</td></tr>`).join('')}</tbody></table>
      </div>`;
    setTimeout(()=>{
      drawLine('growthLine',[{label:'Бүтээл',color:'#2563eb',data:yt.map(r=>({k:r.yr,v:r.docs}))}],{height:140});
      if(ls.some(s=>s.data.length))drawLine('growthAffilLine',ls,{height:160});
    },80);
  }
}

// ── MY PROFILE ────────────────────────────────────────────────
let editingDocId=null;
async function initMyProfile(){
  if(!currentUser){showPage('home');showAuthModal();return;}
  document.getElementById('myProfileTitle').textContent=`@${currentUser.username} — Миний бүтээлүүд`;
  try{ const docs=await api('/api/my/docs'); renderMyDocs(docs); }catch{}
}
function renderMyDocs(docs){
  const el=document.getElementById('myDocsList');
  if(!docs.length){ el.innerHTML=`<div class="empty-state"><div class="es-icon">📄</div><div class="es-title">Бүтээл байхгүй</div><div class="es-desc">+ Бүтээл нэмэх товчоор нэмнэ үү</div></div>`; return; }
  el.innerHTML=docs.map((d,i)=>`
    <div class="my-doc-card">
      <div class="mdc-num">${i+1}</div>
      <div class="mdc-body"><div class="mdc-title">${d.doc_title}</div>
        <div class="mdc-meta">${d.pub_type?typePill(d.pub_type):''}${d.pub_year?`<span>${d.pub_year}</span>`:''}${d.pub_name?`<span>${d.pub_name}</span>`:''}${d.doi?`<span><a href="https://doi.org/${d.doi}" target="_blank" style="color:var(--accent)">DOI ↗</a></span>`:''}${d.cite_count?`<span class="num-g">${fmt(d.cite_count)} иш</span>`:''}</div>
      </div>
      <div class="mdc-actions">
        <span class="mdc-edit" onclick="showEditDocModal(${d.id},${JSON.stringify(d).replace(/</g,'&lt;')})">Засах</span>
        <span class="mdc-del" onclick="deleteDoc(${d.id})">Устгах</span>
      </div>
    </div>`).join('');
}
function showAddDocModal(){ editingDocId=null; document.getElementById('docModalTitle').textContent='Бүтээл нэмэх'; ['dm_title','dm_pubname','dm_doi','dm_year','dm_cite'].forEach(id=>document.getElementById(id).value=''); document.getElementById('dm_type').value=''; document.getElementById('docModalErr').textContent=''; document.getElementById('docModal').style.display='flex'; }
function showEditDocModal(id,d){ editingDocId=id; document.getElementById('docModalTitle').textContent='Бүтээл засах'; document.getElementById('dm_title').value=d.doc_title||''; document.getElementById('dm_pubname').value=d.pub_name||''; document.getElementById('dm_type').value=d.pub_type||''; document.getElementById('dm_year').value=d.pub_year||''; document.getElementById('dm_doi').value=d.doi||''; document.getElementById('dm_cite').value=d.cite_count||''; document.getElementById('docModalErr').textContent=''; document.getElementById('docModal').style.display='flex'; }
function closeDocModal(){ document.getElementById('docModal').style.display='none'; }
async function saveDoc(){
  const body={doc_title:document.getElementById('dm_title').value.trim(),pub_name:document.getElementById('dm_pubname').value.trim(),pub_type:document.getElementById('dm_type').value,pub_year:parseInt(document.getElementById('dm_year').value)||null,doi:document.getElementById('dm_doi').value.trim(),cite_count:parseInt(document.getElementById('dm_cite').value)||0};
  if(!body.doc_title){document.getElementById('docModalErr').textContent='Гарчиг шаардлагатай';return;}
  try{ if(editingDocId)await api(`/api/my/docs/${editingDocId}`,{method:'PUT',body:JSON.stringify(body)}); else await api('/api/my/docs',{method:'POST',body:JSON.stringify(body)}); closeDocModal(); initMyProfile(); }
  catch(e){document.getElementById('docModalErr').textContent=e.message;}
}
async function deleteDoc(id){ if(!confirm('Устгах уу?'))return; try{await api(`/api/my/docs/${id}`,{method:'DELETE'});initMyProfile();}catch{} }

// ── TOP SEARCH (нэр/овог тусад нь) ────────────────────────────
const topSearch=document.getElementById('topSearch');
const topDrop=document.getElementById('topDrop');
let searchBy='all'; // 'all'|'ner'|'ovog'

document.querySelectorAll('.search-by-btn').forEach(b=>b.addEventListener('click',()=>{
  searchBy=b.dataset.by;
  document.querySelectorAll('.search-by-btn').forEach(x=>x.classList.remove('active'));
  b.classList.add('active');
  if(topSearch.value.trim().length>=2) dTopSearch(topSearch.value);
}));

const dTopSearch=debounce(async(q)=>{
  if(q.length<2){topDrop.classList.remove('open');return;}
  try{
    const rows=await api(`/api/search?q=${encodeURIComponent(q)}&by=${searchBy}`);
    if(!rows.length){topDrop.classList.remove('open');return;}
    topDrop.innerHTML=rows.map(a=>`
      <div class="ts-row" onclick="topSelectAuthor(${a.id})">
        <div class="ts-av">${(cap(a.ner||'?')[0]||'?')}</div>
        <div><div class="ts-row-name">${mnName(a)}</div><div class="ts-row-meta">${a.indexed_name||''} · ${a.affil_current||''}</div></div>
        <div class="ts-row-h">H:${a.h_index}</div>
      </div>`).join('');
    topDrop.classList.add('open');
  }catch{}
},220);

topSearch.addEventListener('input',e=>dTopSearch(e.target.value));
document.addEventListener('click',e=>{ if(!e.target.closest('.topbar-search-wrap'))topDrop.classList.remove('open'); });
function topSelectAuthor(id){ topDrop.classList.remove('open'); topSearch.value=''; openAuthor(id,currentPage); }

// ── CSV EXPORT ────────────────────────────────────────────────
async function exportCSV(type){
  try{
    let rows,headers,filename;
    if(type==='authors'){ const r=await api('/api/authors?limit=200'); headers=['ID','Нэр','Овог','Indexed Name','Байгууллага','Бүтээл','Иш татагдсан','H-индекс']; rows=r.data.map(a=>[a.id,cap(a.ner||''),cap(a.ovog||''),a.indexed_name||'',a.affil_current||'',a.doc_count,a.cited_by_count,a.h_index]); filename='authors.csv'; }
    else if(type==='documents'){ const r=await api('/api/documents?limit=200'); headers=['ID','Гарчиг','Сэтгүүл','Төрөл','Он','Иш','DOI']; rows=r.data.map(d=>[d.id,d.doc_title||'',d.pub_name||'',d.pub_type||'',d.year||'',d.cite_count,d.doi||'']); filename='documents.csv'; }
    const csv=[headers,...rows].map(r=>r.map(v=>`"${String(v||'').replace(/"/g,'""')}"`).join(',')).join('\n');
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'})); a.download=filename; a.click();
  }catch{}
}
async function exportCurrentReport(){
  if(!reportData)return;
  let rows=[],headers=[],filename='report.csv';
  const d=reportData;
  if(d.type==='affiliation'){headers=['Байгууллага','Судлаач','Бүтээл','Нийт иш','Иш/бүтээл','H avg','H max'];rows=(d.affiliations||[]).map(a=>[a.name,a.author_count,a.total_docs,a.total_cited,a.cite_per_doc,a.avg_h,a.max_h]);filename='affiliation_report.csv';}
  else if(d.type==='top'){headers=['#','Судлаач','Байгууллага','Иш','H'];rows=(d.topAuthors||[]).map((a,i)=>[i+1,mnName(a),a.affil_current||'',a.cited_by_count,a.h_index]);filename='top_authors.csv';}
  else if(d.type==='yearly'){headers=['Гарчиг','Сэтгүүл','Иш','Он'];rows=(d.docs||[]).map(doc=>[doc.doc_title||'',doc.pub_name||'',doc.cite_count,doc.year||'']);filename=`yearly_${d.year}.csv`;}
  else if(d.type==='overview'){headers=['Он','Бүтээл','Иш'];rows=(d.yearTrend||[]).map(r=>[r.yr,r.docs,r.cited]);filename='overview.csv';}
  else if(d.type==='journals'){headers=['Сэтгүүл','Бүтээл','Нийт иш','Дундаж иш'];rows=(d.journals||[]).map(j=>[j.pub_name,j.cnt,j.total_cited,j.avg_cite]);filename='journals.csv';}
  if(!rows.length)return;
  const csv=[headers,...rows].map(r=>r.map(v=>`"${String(v||'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'})); a.download=filename; a.click();
}

// ── INIT ──────────────────────────────────────────────────────
document.getElementById('reportTabs')?.addEventListener('click',e=>{ const btn=e.target.closest('.rtab'); if(!btn)return; loadReport(btn.dataset.rtype,btn); });

(async function init(){
  await checkAuth();
  await loadYearOptions();
  initHome();
})();

// ── ADD TO COMPARE FROM DETAIL PAGE ──────────────────────────
function addToCmpFromDetail() {
  if (!curAuthorId) return;
  if (compareIds.includes(curAuthorId)) { alert('Энэ судлаач аль хэдийн нэмэгдсэн байна'); return; }
  if (compareIds.length >= 4) { alert('Хамгийн ихдээ 4 судлаач харьцуулна'); return; }
  compareIds.push(curAuthorId);
  const nm = document.querySelector('.av-name')?.textContent || '#'+curAuthorId;
  compareNames[curAuthorId] = nm;
  renderCmpTray();
  alert('"'+nm+'" харьцуулалтад нэмэгдлээ');
}

// ══════════════════════════════════════════════════════════════
// URL ROUTING — Hash-based deep links
// /author/8  →  #author/8
// /affil/МУИС  →  #affil/МУИС
// ══════════════════════════════════════════════════════════════

function setUrl(hash) {
  history.pushState(null, '', '#' + hash);
}

// Override showPage to update URL
const _origShowPage = showPage;
window.showPage = function(name) {
  if (!['author','affil-detail'].includes(name)) {
    setUrl(name);
  }
  _origShowPage(name);
};

// Override openAuthor to set URL
const _origOpenAuthor = openAuthor;
window.openAuthor = async function(id, from) {
  setUrl('author/' + id);
  await _origOpenAuthor(id, from);
};

// Override openAffilDetail to set URL
const _origOpenAffilDetail = openAffilDetail;
window.openAffilDetail = async function(enc) {
  setUrl('affil/' + enc);
  await _origOpenAffilDetail(enc);
};

// Parse and navigate to hash on load / back/forward
async function navigateToHash(hash) {
  if (!hash || hash === '#' || hash === '#home') {
    _origShowPage('home'); return;
  }
  const h = hash.replace(/^#/, '');

  const authorMatch = h.match(/^author\/(\d+)$/);
  if (authorMatch) {
    await _origOpenAuthor(parseInt(authorMatch[1]), 'home');
    return;
  }

  const affilMatch = h.match(/^affil\/(.+)$/);
  if (affilMatch) {
    await _origOpenAffilDetail(affilMatch[1]);
    return;
  }

  const pages = ['home','authors','documents','affiliations','reports','compare'];
  if (pages.includes(h)) {
    _origShowPage(h);
    return;
  }

  _origShowPage('home');
}

// Handle browser back/forward
window.addEventListener('popstate', () => {
  navigateToHash(location.hash);
});

// On first load, read hash
window.addEventListener('DOMContentLoaded', () => {
  if (location.hash && location.hash !== '#') {
    navigateToHash(location.hash);
  }
});

// ══════════════════════════════════════════════════════════════
// SYNC STATUS UI — Sidebar-д sync товч + статус
// ══════════════════════════════════════════════════════════════

// ── Sync UI (topbar button) ───────────────────────────────────
async function initSyncStatus() {
  const el = document.getElementById('syncStatusBar');
  if (!el) return;
  try {
    const { hasKey, last } = await api('/api/sync/status');

    if (!hasKey) {
      // No key — show nothing, server already logs warning
      el.innerHTML = '';
      return;
    }

    const isRunning = last?.status === 'running';
    const ago = last ? (() => {
      const h = Math.floor((Date.now()/1000 - last.started_at) / 3600);
      if (h < 1) return 'саяхан';
      if (h < 24) return h + 'ц өмнө';
      return Math.floor(h/24) + 'өдрийн өмнө';
    })() : null;

    el.innerHTML = `
      <div class="sync-topbar-btn ${isRunning ? 'syncing' : ''}" id="syncTopBtn" onclick="triggerSync()" title="${ago ? 'Сүүлийн sync: ' + ago : 'Sync хийгдээгүй'}">
        <svg class="sync-icon ${isRunning ? 'spinning' : ''}" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
        </svg>
        <span id="syncTopLabel">${isRunning ? 'Sync явагдаж байна...' : 'Scopus Sync'}</span>
        ${last && !isRunning ? `<span class="sync-badge ${last.docs_added > 0 ? 'badge-green' : 'badge-gray'}">
          ${last.docs_added > 0 ? '+' + last.docs_added : '✓'}
        </span>` : ''}
      </div>`;
  } catch {
    // silently fail — no key or server not ready
  }
}

async function triggerSync() {
  const btn = document.getElementById('syncTopBtn');
  const lbl = document.getElementById('syncTopLabel');
  if (!btn || btn.classList.contains('syncing')) return;

  btn.classList.add('syncing');
  if (lbl) lbl.textContent = 'Sync явагдаж байна...';
  btn.querySelector('svg')?.classList.add('spinning');

  try {
    await api('/api/sync/run', { method: 'POST' });

    // Poll every 3s
    const poll = setInterval(async () => {
      try {
        const { last } = await api('/api/sync/status');
        if (last?.status === 'done') {
          clearInterval(poll);
          await initSyncStatus();
          refreshPage();
          // Show toast notification
          showSyncToast(`✓ Sync дууслаа! +${last.docs_added||0} шинэ, ${last.docs_updated||0} шинэчлэгдсэн`);
        }
      } catch {}
    }, 3000);
    setTimeout(() => clearInterval(poll), 600000);
  } catch(e) {
    btn.classList.remove('syncing');
    if (lbl) lbl.textContent = 'Scopus Sync';
    showSyncToast('Sync алдаа: ' + e.message, true);
  }
}

function showSyncToast(msg, isError=false) {
  const t = document.createElement('div');
  t.className = 'sync-toast' + (isError ? ' toast-error' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 4000);
}

// Init sync status on load
document.addEventListener('DOMContentLoaded', () => {
  initSyncStatus();
});
