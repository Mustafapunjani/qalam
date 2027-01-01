(function(){
"use strict";

/* ---------- Data ---------- */
const {FONTS, readAlts} = window.QalamFonts;       // shared with the photo editor
const INKS = {
  blue:  {name:"Blue",   c:"#1e3a9e", a:.96},
  black: {name:"Black",  c:"#1b1c22", a:.95},
  red:   {name:"Red",    c:"#b3261e", a:.95},
  pencil:{name:"Pencil", c:"#46474d", a:.8, pencil:true}
};
const SHADOWS = {
  off:  {name:"Off"},
  left: {name:"Left edge"},
  right:{name:"Right edge"},
  book: {name:"Book spine"}   // alternates sides page by page, like an open notebook
};
// Chisel-tip ("cut marker") lettering for headings. bold = extra stroke, as a fraction of the size
const GRAPH_INKS = Object.assign({}, INKS, {      // extra pens for graph curves only
  green: {name:"Green",  c:"#1f7a3d", a:.95},
  orange:{name:"Orange", c:"#cf6a12", a:.95},
  purple:{name:"Purple", c:"#6b3fa8", a:.95}
});
const LOOKS = {
  natural:{name:"Natural"}, clean:{name:"Clean scan"}, bw:{name:"Black and white"}, photo:{name:"Phone photo"}, none:{name:"Flat"}
};
const HEAD_FONTS = {
  cut:   {name:"Cut marker", family:"Fondamento",      x:.492, H:.703, bold:.03, digits:"Qalam Digits Cut"},
  bold:  {name:"Bold cut",   family:"Almendra",        x:.505, H:.660, bold:0, weight:700, digits:"Qalam Digits Bold"},
  fancy: {name:"Fancy cut",  family:"Berkshire Swash", x:.507, H:.907, bold:0, digits:"Qalam Digits Bold"},
  gothic:{name:"Gothic cut", family:"Pirata One",      x:.571, H:.771, bold:0},
  same:  {name:"Same as text"}
};
const W = 1240, H = 1754, REF_GAP = 46; // A4 at 150 dpi
const PAPERS = {
  notebook:{name:"Notebook",      gap:46, top:214, left:172, right:1168, bottom:1680, dateY:150},
  register:{name:"Register",      gap:46, top:230, left:180, right:1168, bottom:1680, dateY:132, dateX:990},
  exam:    {name:"Exam sheet",    gap:46, top:292, left:180, right:1160, bottom:1690, dateY:182, dateX:960},
  fourline:{name:"4-line copy",   gap:76, top:206, left:120, right:1140, bottom:1660, dateY:120},
  legal:   {name:"Legal pad",     gap:46, top:260, left:182, right:1168, bottom:1690, dateY:168, bg:"#fbf2a4"},
  cornell: {name:"Cornell notes", gap:46, top:214, left:362, right:1168, bottom:1398, dateY:150},
  graph:   {name:"Graph",         gap:60, top:180, left:120, right:1150, bottom:1650, dateY:118},
  dotted:  {name:"Dotted",        gap:60, top:180, left:120, right:1140, bottom:1650, dateY:118},
  blank:   {name:"Plain",         gap:50, top:170, left:120, right:1130, bottom:1650, dateY:110},
  vintage: {name:"Old paper",     gap:52, top:190, left:140, right:1110, bottom:1620, dateY:126, bg:"#eedfbd"}
};

function today(){
  const d = new Date();
  return String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+d.getFullYear();
}
const DEFAULTS = {
  heading:"A few notes",
  date:today(),
  text:"This page was typed, not written. Pick a handwriting style, change the ink and the paper, and turn on the scanned look to see how real it can get.\n\nEvery letter is drawn a little differently, each line drifts slightly, and the ink is never perfectly even, just like a real pen on real paper.\n\nPress “Shuffle variation” to get a fresh version of the same page.",
  font:"caveat", size:100, spacing:0, ink:"blue", paper:"notebook",
  headFont:"cut", headInk:"black", headSize:100,
  vari:55, drift:40, look:"natural", wear:50, mistakes:false, shadow:"off", shadowAmt:55, seed:20261025
};
const KEY = "qalam-settings-v1";
let state = Object.assign({}, DEFAULTS);
try{ const s = JSON.parse(localStorage.getItem(KEY) || "null"); if(s && typeof s === "object") { if(!s.look && s.scan === false) s.look = "none"; delete s.scan; delete s.badge; state = Object.assign(state, s); } }catch(e){}
function persist(){ try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }

/* ---------- Helpers ---------- */
function fontCss(f, size){ return (f.weight ? f.weight+" " : "")+size+"px "+(f.digits ? '"'+f.digits+'", ' : "")+'"'+f.family+'"'; }
function rngFrom(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
function mk(w,h){ const c=document.createElement("canvas"); c.width=w; c.height=h; return c; }
function rgba(hex,a){ const n=parseInt(hex.slice(1),16); return "rgba("+(n>>16&255)+","+(n>>8&255)+","+(n&255)+","+a+")"; }
function makeNoise(mode){
  const n=256, cv=mk(n,n), g=cv.getContext("2d"), im=g.createImageData(n,n), r=rngFrom(mode==="a"?7:11);
  for(let i=0;i<n*n;i++){
    const v=r(), j=i*4;
    if(mode==="a"){ im.data[j]=im.data[j+1]=im.data[j+2]=0; im.data[j+3]=Math.pow(v,3)*255; }
    else { const gv=185+v*70; im.data[j]=gv; im.data[j+1]=gv; im.data[j+2]=gv-5; im.data[j+3]=255; }
  }
  g.putImageData(im,0,0); return cv;
}
const NOISE_A = makeNoise("a"), NOISE_G = makeNoise("g");
const CAN_FILTER = (()=>{ try{ const g = mk(1,1).getContext("2d"); g.filter = "blur(1px)"; return g.filter === "blur(1px)"; }catch(e){ return false; } })();
const mctx = mk(4,4).getContext("2d");
let mcache = new Map();
/* ---------- Uploaded font ---------- */
let CUSTOM = null, customFace = null, customSeq = 0;
const FONT_KEY = "qalam-font-v1";
function fontById(id){ if(id==="custom" && CUSTOM) return CUSTOM; return FONTS.find(f=>f.id===id) || FONTS[0]; }
function getFont(){ return fontById(state.font); }

async function loadCustom(buf, name){
  const family = "QalamUser" + (++customSeq);
  let face;
  try{ face = new FontFace(family, buf.slice(0)); await face.load(); }
  catch(e){ setStatus("That file isn’t a font Qalam can read. Use a .ttf, .otf, .woff or .woff2 file."); return false; }
  if(customFace) document.fonts.delete(customFace);
  document.fonts.add(face); customFace = face;
  mctx.font = '1000px "'+family+'"';
  let x = (mctx.measureText("x").actualBoundingBoxAscent || 0)/1000;
  let h = (mctx.measureText("H").actualBoundingBoxAscent || 0)/1000;
  if(!(x > .1 && x < 1.5)) x = .45;
  if(!(h > .2 && h < 2)) h = .7;
  const {alts, altCount} = readAlts(buf);
  CUSTOM = {id:"custom", family, name: name || "Your font", x, H:h, cursive: !!state.customCursive, alts, altCount};
  mcache = new Map();
  return true;
}
function storeCustom(buf, name){
  try{
    const u = new Uint8Array(buf); let bin = "";
    for(let i=0; i<u.length; i+=0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i+0x8000));
    localStorage.setItem(FONT_KEY, JSON.stringify({name, data: btoa(bin)}));
  }catch(e){}
}
async function restoreCustom(){
  try{
    const s = JSON.parse(localStorage.getItem(FONT_KEY) || "null");
    if(s && s.data){
      const b = atob(s.data), u = new Uint8Array(b.length);
      for(let i=0; i<b.length; i++) u[i] = b.charCodeAt(i);
      await loadCustom(u.buffer, s.name);
    }
  }catch(e){}
  if(state.font === "custom" && !CUSTOM) state.font = DEFAULTS.font;
}

/* ---------- Layout ---------- */
function makeEnv(st, scale){
  const font = fontById(st.font);
  const paperKey = PAPERS[st.paper] ? st.paper : "notebook";
  const paper = PAPERS[paperKey];
  const eff = (font.x + font.H*0.6)/2;
  const fs = REF_GAP*0.36*(st.size/100)/eff;
  const ruler = (font, ls)=>{
  const measure = (t,size)=>{
    if(!t) return 0;
    const k = (font.weight||"")+font.family+"|"+size+"|"+t; let v = mcache.get(k);
    if(v===undefined){ mctx.font = fontCss(font, size); v = mctx.measureText(t).width; if(mcache.size>20000) mcache.clear(); mcache.set(k,v); }
    return v;
  };
  const measureW = (t,size)=> measure(t,size) + ls*Math.max(0,t.length-1);
  const spaceW = size=> Math.max(measure(" ",size), size*0.26)*1.1 + ls;
  return {font, ls, measure, measureW, spaceW};
  };
  const inkKey = INKS[st.ink] ? st.ink : "blue";
  const env = Object.assign({st, scale, paperKey, paper, fs, warnings: [], inkKey, ink: INKS[inkKey],
          vari: st.vari/100, drift: st.drift/100}, ruler(font, st.spacing*fs*0.01));
  // Headings have their own lettering and are written more carefully than the text
  const hf = HEAD_FONTS[st.headFont] || HEAD_FONTS.cut, k = st.headSize/100;
  env.headInk = INKS[st.headInk] ? st.headInk : "black";
  if(hf.family){
    env.head = Object.assign({}, env, ruler(hf, REF_GAP*0.02), {hand: 0.45 + env.vari, marker:true});
    env.headSizes = [44, 31, 25].map(cap=> cap*k/hf.H);    // main heading, "# ", "## " by capital height
  } else {
    env.head = env;
    env.headSizes = [1.3, 1.18, 1.06].map(m=> fs*m*k);
  }
  return env;
}

function misspell(w, r){
  const ch = w.split(""), i = 1 + Math.floor(r()*(ch.length-2));
  const op = r();
  if(op < .45 && ch[i] !== ch[i+1]){ const t=ch[i]; ch[i]=ch[i+1]; ch[i+1]=t; }
  else if(op < .75){ ch.splice(i,1); }
  else { return w.slice(0, Math.max(2, Math.ceil(w.length*0.55))); }
  const out = ch.join("");
  return out === w ? w.slice(0,-1) : out;
}

/* ---------- Ink colours inside the text ----------
   [black] switches ink from that point on; [/black] goes back to the ink used before it. */
const INK_TAG = /\[(\/?)(blue|black|red|pencil)\]/gi;
function readInks(line, stack, base){
  // -> plain text plus the ink of every character. base = ink when no tag on this line applies (headings)
  let text = "", last = 0, floor = stack.length, m;
  const cols = [];
  const add = t=>{
    const key = base ? (stack.length > floor ? stack[stack.length-1] : base) : stack[stack.length-1];
    text += t; for(let i=0; i<t.length; i++) cols.push(key);
  };
  INK_TAG.lastIndex = 0;
  while((m = INK_TAG.exec(line))){
    add(line.slice(last, m.index)); last = INK_TAG.lastIndex;
    const key = m[2].toLowerCase();
    if(!m[1]) stack.push(key);
    else { const at = stack.lastIndexOf(key); if(at > 0) stack.length = at; }   // index 0 is the main ink
    floor = Math.min(floor, stack.length);
  }
  add(line.slice(last));
  return {text, cols};
}
function toWords(run){
  const out = [], re = /\S+/g; let m;
  while((m = re.exec(run.text))) out.push({t:m[0], cols:run.cols.slice(m.index, m.index+m[0].length)});
  return out;
}

function layout(env){
  const {st, paper, fs} = env;
  const lr = rngFrom(st.seed ^ 0x5bd1e995);
  const ys = []; for(let y=paper.top; y<=paper.bottom; y+=paper.gap) ys.push(y);
  const maxW = paper.right - paper.left - 24;
  const pages = []; let cur, li;
  const newPage = ()=>{ cur={lines:[]}; pages.push(cur); li=0; };
  newPage();
  const push = line=>{ if(li>=ys.length) newPage(); line.y=ys[li++]; cur.lines.push(line); };
  const splitLong = (tok,size,e)=>{
    const out=[]; let from=0;
    for(let i=1; i<=tok.t.length; i++){
      if(i===tok.t.length || e.measureW(tok.t.slice(from,i+1),size) > maxW){
        out.push({t:tok.t.slice(from,i), cols:tok.cols.slice(from,i), struck:tok.struck}); from=i;
      }
    }
    return out;
  };
  // level: 0 = main heading, 1 = "# ", 2 = "## ", undefined = normal text
  const wrap = (tokens,size,level)=>{
    const heading = level !== undefined, e = heading ? env.head : env;
    const sp = e.spaceW(size); let line=[], w=0;
    const flush = ()=>{
      if(!line.length) return;
      if(level===0 && e.marker) push({words:[], size});       // big marker lettering takes two ruled lines
      push({words:line, width:w, size, heading, center:level===0});
      line=[]; w=0;
    };
    for(const tok of tokens){
      const parts = e.measureW(tok.t,size) > maxW ? splitLong(tok,size,e) : [tok];
      for(const p of parts){
        const tw = e.measureW(p.t,size);
        if(line.length && w + sp + tw > maxW) flush();
        w += (line.length ? sp : 0) + tw;
        line.push({t:p.t, cols:p.cols, struck:p.struck, w:tw});
      }
    }
    flush();
  };
  const stack = [env.inkKey];
  const title = toWords(readInks((st.heading||"").trim(), [env.headInk], env.headInk));
  if(title.length) wrap(title, env.headSizes[0], 0);
  const blocks = window.QalamGraph
    ? window.QalamGraph.splitBlocks(st.text)
    : String(st.text||"").replace(/\r/g,"").split("\n").map(t=>({text:t}));
  const GRAPH_PX = {small:280, medium:420, large:580};
  let graphNo = 0, circuitNo = 0;
  for(const blk of blocks){
    if(blk.graph){
      graphNo++;
      const rows = Math.min(ys.length, Math.max(4, Math.ceil(GRAPH_PX[blk.graph.size] / paper.gap)));
      if(li + rows > ys.length) newPage();
      cur.lines.push({words:[], graph:blk.graph, ink:stack[stack.length-1], y:ys[li], yLast:ys[li+rows-1], size:fs});
      li += rows;
      blk.graph.errors.forEach(e=>env.warnings.push("Graph "+graphNo+": "+e));
      continue;
    }
    if(blk.circuit){
      circuitNo++;
      const rows = Math.min(ys.length, Math.max(4, Math.ceil(CIRCUIT_PX[blk.circuit.size] / paper.gap)));
      blk.circuit.errors.forEach(e=>env.warnings.push("Circuit "+circuitNo+": "+e));
      if(blk.circuit.empty) continue;
      if(li + rows > ys.length) newPage();
      cur.lines.push({words:[], circuit:blk.circuit, ink:stack[stack.length-1], y:ys[li], yLast:ys[li+rows-1], size:fs});
      li += rows;
      continue;
    }
    const para = blk.text;
    if(!para.trim()){ push({words:[], size:fs}); continue; }
    const hm = /^((?:\s|\[\/?(?:blue|black|red|pencil)\])*)(##?)\s+(?=\S)/i.exec(para);
    if(hm){
      const words = toWords(readInks(hm[1] + para.slice(hm[0].length), stack, env.headInk));
      const level = hm[2].length;
      // Marker headings are tall: leave a line free above them unless there already is one
      const above = cur.lines[cur.lines.length-1];
      if(env.head.marker && words.length && above && above.words.length && (level===1 || above.center)) push({words:[], size:fs});
      // a heading never sits alone on the last line of a page
      if(li >= ys.length-1) newPage();
      if(words.length) wrap(words, env.headSizes[level], level);
      continue;
    }
    const run = readInks(para, stack);
    if(!run.text.trim()) continue;                            // a line with only colour tags takes no space
    const toks = [];
    for(const tok of toWords(run)){
      const word = tok.t;
      const roll = lr();
      if(st.mistakes && word.length>=4 && /^[A-Za-z]{4,}/.test(word) && roll < 0.035){
        const bad = misspell(word.replace(/[^A-Za-z]+$/,""), lr);
        toks.push({t:bad, cols:Array(bad.length).fill(tok.cols[0]), struck:true});
      }
      toks.push(tok);
    }
    wrap(toks, fs);
  }
  return pages;
}

/* ---------- Drawing ---------- */
function drawPaper(p, env){
  const {paperKey, paper, font, fs, st} = env;
  const BLUE = "rgba(96,140,200,.55)", RED = "rgba(212,62,62,.6)", PRINT = "rgba(70,100,150,.8)";
  const hline = (y,color,w,x0,x1)=>{ p.strokeStyle=color; p.lineWidth=w; p.beginPath(); p.moveTo(x0||0,y); p.lineTo(x1===undefined?W:x1,y); p.stroke(); };
  const vline = (x,color,w,y0,y1)=>{ p.strokeStyle=color; p.lineWidth=w; p.beginPath(); p.moveTo(x,y0||0); p.lineTo(x,y1===undefined?H:y1); p.stroke(); };
  const label = (t,x,y,size)=>{ p.fillStyle=PRINT; p.font="500 "+(size||22)+"px system-ui, -apple-system, Segoe UI, sans-serif"; p.fillText(t,x,y); };
  const rows = (y0,y1,color,w)=>{ for(let y=y0; y<=y1; y+=paper.gap) hline(y,color,w); };

  p.fillStyle = paper.bg || "#fdfdfa"; p.fillRect(0,0,W,H);
  p.save(); p.globalCompositeOperation="multiply"; p.globalAlpha = paperKey==="vintage" ? .22 : .07;
  p.fillStyle=p.createPattern(NOISE_G,"repeat"); p.fillRect(0,0,W,H); p.restore();

  if(paperKey==="notebook" || paperKey==="register"){
    rows(paper.top, paper.bottom, BLUE, 1.6);
    const mx = paperKey==="register" ? [146,153] : [148];
    for(const x of mx) vline(x, RED, 1.8);
    if(paperKey==="register"){
      hline(paper.top-paper.gap, "rgba(96,140,200,.75)", 2.6);
      label("Date", 910, 134);
      hline(138, "rgba(70,100,150,.6)", 1.4, 968, 1168);
    }
  } else if(paperKey==="exam"){
    p.strokeStyle="rgba(70,100,150,.65)"; p.lineWidth=2.2; p.strokeRect(60,56,1120,170);
    const field = (t,lx,y,x0,x1)=>{ label(t,lx,y); hline(y+4,"rgba(70,100,150,.55)",1.4,x0,x1); };
    field("Name", 90, 118, 168, 720); field("Roll No.", 760, 118, 858, 1150);
    field("Class", 90, 188, 160, 440); field("Subject", 478, 188, 570, 840); field("Date", 880, 188, 942, 1150);
    rows(paper.top, paper.bottom, BLUE, 1.6);
    vline(146, RED, 1.8, 250); vline(153, RED, 1.8, 250);
  } else if(paperKey==="fourline"){
    const cap = fs*font.H, xh = fs*font.x;
    for(let y=paper.top; y<=paper.bottom; y+=paper.gap){
      const b = y - 3;
      hline(b-cap, "rgba(214,80,80,.5)", 1.4); hline(b-xh, BLUE, 1.3);
      hline(b, "rgba(70,115,190,.7)", 1.6); hline(b+xh*0.85, "rgba(214,80,80,.5)", 1.4);
    }
  } else if(paperKey==="legal"){
    hline(paper.top-paper.gap*1.6, "rgba(200,60,60,.55)", 2.2); hline(paper.top-paper.gap*1.6+6, "rgba(200,60,60,.55)", 1.2);
    rows(paper.top, paper.bottom, "rgba(70,120,185,.5)", 1.5);
    vline(146, "rgba(200,60,60,.6)", 1.8); vline(154, "rgba(200,60,60,.6)", 1.8);
  } else if(paperKey==="cornell"){
    rows(paper.top, 1680, BLUE, 1.6);
    vline(330, "rgba(200,70,70,.6)", 2, 160, 1430);
    hline(1430, "rgba(70,100,150,.7)", 2.4);
    label("Cues", 60, 196, 20); label("Notes", 362, 196, 20); label("Summary", 60, 1466, 20);
  } else if(paperKey==="dotted"){
    p.fillStyle="rgba(90,105,135,.45)";
    for(let y=30; y<H; y+=30) for(let x=30; x<W; x+=30){ p.beginPath(); p.arc(x,y,1.7,0,6.2832); p.fill(); }
  } else if(paperKey==="vintage"){
    const r = rngFrom((st.seed|0) ^ 0x2c1b3c6d);
    for(let i=0;i<5;i++){
      const x=r()*W, y=r()*H, rad=60+r()*220, g=p.createRadialGradient(x,y,rad*0.2,x,y,rad);
      g.addColorStop(0,"rgba(150,105,45,"+(0.05+r()*0.07).toFixed(3)+")"); g.addColorStop(1,"rgba(150,105,45,0)");
      p.fillStyle=g; p.fillRect(0,0,W,H);
    }
    const e=p.createRadialGradient(W/2,H/2,H*0.3,W/2,H/2,H*0.72);
    e.addColorStop(0,"rgba(120,80,30,0)"); e.addColorStop(1,"rgba(120,80,30,.28)");
    p.fillStyle=e; p.fillRect(0,0,W,H);
  } else if(paperKey==="graph"){
    for(let i=0;i*30<=W;i++){ const x=i*30; p.strokeStyle= i%5 ? "rgba(96,140,200,.22)" : "rgba(96,140,200,.42)"; p.lineWidth = i%5 ? 1 : 1.4; p.beginPath(); p.moveTo(x,0); p.lineTo(x,H); p.stroke(); }
    for(let i=0;i*30<=H;i++){ const y=i*30; p.strokeStyle= i%5 ? "rgba(96,140,200,.22)" : "rgba(96,140,200,.42)"; p.lineWidth = i%5 ? 1 : 1.4; p.beginPath(); p.moveTo(0,y); p.lineTo(W,y); p.stroke(); }
  }
}

/* Marker lettering: every letter is bent, tilted and sized a little differently, so no two match */
function wobble(r, amp, len){
  const a = r()*6.283, b = r()*6.283, f = 6.283/(len*(0.8+r()*0.5)), g = f*(2.1+r());
  return v=> amp*(Math.sin(v*f+a)*0.7 + Math.sin(v*g+b)*0.3);
}
function drawMarkerWord(t, x, base, size, env, r, cols){
  const {font, hand, ls, measure, scale} = env;
  const k = scale*2, pad = size*0.4, h = size*1.9, baseY = size*1.25;
  let dy = 0, dx = 0;
  for(let i=0; i<t.length; i++){
    const ch = t[i], adv = measure(ch, size), w = adv + pad*2;
    const cw = Math.ceil(w*k), hh = Math.ceil(h*k);
    const g = env.use(cols[i], env), ink = env.ink;
    // the clean letter, with the pen pressed a bit harder or softer each time
    const a = mk(cw, hh), ac = a.getContext("2d");
    ac.scale(k,k); ac.font = fontCss(font, size); ac.fillStyle = ac.strokeStyle = ink.c;
    ac.lineJoin = "round"; ac.lineWidth = Math.max(0.3, size*(font.bold + (r()-.35)*0.022*hand));
    ac.strokeText(ch, pad, baseY); ac.fillText(ch, pad, baseY);
    // bend it: shift each row sideways, then each column up or down
    const b = mk(cw, hh), bc = b.getContext("2d"), wx = wobble(r, size*0.021*hand*k, size*0.75*k);
    for(let y=0; y<hh; y++) bc.drawImage(a, 0, y, cw, 1, wx(y), y, cw, 1);
    const d = mk(cw, hh), dc = d.getContext("2d"), wy = wobble(r, size*0.019*hand*k, size*0.65*k);
    for(let xx=0; xx<cw; xx++) dc.drawImage(b, xx, 0, 1, hh, xx, wy(xx), 1, hh);
    // ink is thinner where the marker moved fast
    const gr = dc.createLinearGradient(0, hh*0.2, cw*(r()-.2), hh*0.75);
    gr.addColorStop(0, "rgba(0,0,0,"+(r()*0.14*hand).toFixed(3)+")"); gr.addColorStop(.5, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,"+(r()*0.2*hand).toFixed(3)+")");
    dc.globalCompositeOperation = "destination-out"; dc.fillStyle = gr; dc.fillRect(0,0,cw,hh);

    dy = dy*0.5 + (r()-.5)*size*0.075*hand;
    dx = dx*0.4 + (r()-.5)*size*0.05*hand;
    const cx = x + measure(t.slice(0,i), size) + ls*i;
    g.save(); g.translate(cx + adv/2 + dx, base(cx) + dy); g.rotate((r()-.5)*0.075*hand);
    g.transform(1 + (r()-.5)*0.08*hand, 0, (r()-.5)*0.09*hand, 1 + (r()-.5)*0.10*hand, 0, 0);
    g.globalAlpha = ink.a; g.drawImage(d, -adv/2 - pad, -baseY, cw/k, hh/k); g.restore();
  }
}
function markerLine(c, x1, x2, base, size, env, r){
  // One pull of a flat-tipped marker: thickness changes, the line bows, and the ends are cut at an angle
  const h = env.hand, th = size*0.075, len = x2-x1;
  x1 -= r()*size*0.18*h; x2 += (r()-.25)*size*0.35*h;
  const tilt = (r()-.5)*Math.min(size*0.16, len*0.02)*h, bow = (r()-.5)*Math.min(size*0.16, len*0.025)*h;
  const mid = wobble(r, size*0.018*h, size*3.2), shake = wobble(r, size*0.007*h, size*0.55);
  const thick = wobble(r, th*0.24*h, size*2.4), edge = wobble(r, th*0.07*h, size*0.3);
  const top = [], bot = [], n = Math.max(8, Math.ceil(len/5));
  for(let i=0; i<=n; i++){
    const u = i/n, xx = x1 + (x2-x1)*u;
    const y = base(xx) + size*0.19 + tilt*(u-.5)*2 + bow*Math.sin(u*Math.PI) + mid(xx) + shake(xx);
    const w = Math.max(th*0.4, th*(1.12 - 0.3*u) + thick(xx));       // starts heavy, lifts off lighter
    top.push([xx + w*0.45, y - w/2 + edge(xx)]); bot.push([xx - w*0.45, y + w/2 + edge(xx+40)]);
  }
  c.save(); c.globalAlpha = env.ink.a*0.95; c.beginPath();
  top.concat(bot.reverse()).forEach(([a,b],i)=> i ? c.lineTo(a,b) : c.moveTo(a,b));
  c.closePath(); c.fill(); c.restore();
}

function drawWord(c, t, x, base, size, env, r, cols){
  if(env.marker){ drawMarkerWord(t, x, base, size, env, r, cols); return; }
  const {font, vari, ls, measure} = env;
  if(font.alts){ // fonts from the Qalam font maker: pick one of the writer's samples for each letter
    let s = "";
    for(const ch of t){ const a = font.alts[ch]; s += a ? a[Math.floor(r()*a.length)] : ch; }
    t = s;
  }
  const cf = font.cursive ? 0.35 : 1;
  let key = null;
  if(!cols) c.font = fontCss(font, size);
  const ws = (r()-.5)*0.025*vari;
  let dy = 0;
  for(let i=0;i<t.length;i++){
    const ch = t[i];
    const cx = x + measure(t.slice(0,i), size) + ls*i;
    if(ch===" ") continue;
    if(cols && cols[i] !== key){ key = cols[i]; c = env.use(key, env); c.font = fontCss(font, size); }
    dy = dy*0.55 + (r()-.5)*2*size*0.05*vari*cf;
    const rot = (r()-.5)*2*0.05*vari*cf;
    const sc = 1 + (r()-.5)*2*0.06*vari*cf;
    c.globalAlpha = env.ink.a*(1 - r()*0.25*vari);
    const y = base(cx) + dy + ws*(cx-x);
    c.save(); c.translate(cx,y); c.rotate(rot+ws); c.scale(sc,sc);
    c.fillText(ch,0,0); c.restore();
  }
  c.globalAlpha = 1;
}
function scribble(c, x, w, base, size, env, r){
  const xh = size*env.font.x;
  c.save(); c.globalAlpha = env.ink.a; c.lineWidth = Math.max(1.6, size*0.055); c.beginPath();
  const step = Math.max(5, size*0.16); let i=0;
  for(let xx=x-3; xx<=x+w+3; xx+=step, i++){
    const y = base(xx) - xh*0.5 + (i%2 ? -1 : 1)*xh*0.4 + (r()-.5)*xh*0.2;
    if(i===0) c.moveTo(xx,y); else c.lineTo(xx,y);
  }
  c.stroke(); c.restore();
}
function underline(c, x1, x2, base, size, env, r){
  if(env.marker){ markerLine(c, x1, x2, base, size, env, r); return; }
  c.save(); c.globalAlpha = env.ink.a*0.9; c.lineWidth = Math.max(1.6, size*0.045); c.beginPath();
  let first = true;
  for(let xx=x1; xx<=x2; xx+=14){ const y = base(xx) + size*0.2 + (r()-.5)*1.8; if(first){ c.moveTo(xx,y); first=false; } else c.lineTo(xx,y); }
  c.stroke(); c.restore();
}

function scanify(pc, scale, r){
  const w = pc.width, h = pc.height, out = mk(w,h), o = out.getContext("2d");
  o.fillStyle = "#d6d6d1"; o.fillRect(0,0,w,h);
  o.save(); o.translate(w/2,h/2); o.rotate((r()-.5)*2*0.006);
  o.filter = "blur("+(0.45*scale).toFixed(2)+"px)";
  o.drawImage(pc,-w/2,-h/2); o.filter = "none"; o.restore();
  const side = r() < .5;
  const lg = o.createLinearGradient(side?0:w,0,side?w:0,0);
  lg.addColorStop(0,"rgba(0,0,0,.08)"); lg.addColorStop(.14,"rgba(0,0,0,0)"); lg.addColorStop(1,"rgba(0,0,0,.025)");
  o.fillStyle = lg; o.fillRect(0,0,w,h);
  const rg = o.createRadialGradient(w/2,h*.45,h*.22,w/2,h/2,h*.78);
  rg.addColorStop(0,"rgba(0,0,0,0)"); rg.addColorStop(1,"rgba(45,35,20,.1)");
  o.fillStyle = rg; o.fillRect(0,0,w,h);
  o.globalCompositeOperation = "multiply";
  o.globalAlpha = .16; o.fillStyle = o.createPattern(NOISE_G,"repeat"); o.fillRect(0,0,w,h);
  o.globalAlpha = 1; o.fillStyle = "rgb(255,250,241)"; o.fillRect(0,0,w,h);
  o.globalCompositeOperation = "source-over";
  return out;
}

/* Side shadow: the dark band a page gets near the spine or along one edge when it's photographed.
   Drawn as a per-pixel mask so it falls off smoothly and its width wanders a little down the page. */
function shadowSide(mode, idx){
  if(mode === "left" || mode === "right") return mode;
  if(mode === "book") return idx % 2 ? "right" : "left";
  return null;
}
function sideShadow(cv, side, amount, seed){
  const w = cv.width, h = cv.height, s = Math.max(0, Math.min(1, amount/100));
  if(!s) return cv;
  const r = rngFrom(seed);
  const base = w*(0.10 + 0.10*s);                       // shadow reach, as a share of page width
  const tilt = (r()-.5)*0.35, bulge = 0.08 + r()*0.16, ph = r()*6.283, wob = 0.03 + r()*0.03;
  const maxD = Math.ceil(base*(1 + Math.abs(tilt) + bulge + wob) + 2);
  const mw = Math.min(w, maxD), mask = mk(mw, h), mg = mask.getContext("2d");
  const im = mg.createImageData(mw, h), d = im.data;
  for(let y=0; y<h; y++){
    const t = y/h;
    const reach = base*(1 + tilt*(2*t-1) + bulge*(Math.sin(Math.PI*t) - .5) + wob*Math.sin(t*11 + ph));
    for(let x=0; x<mw; x++){
      const u = x/reach;
      if(u >= 1) break;
      const a = s*(0.62*Math.exp(-u*8.5) + 0.2*(1-u)*(1-u));
      const j = (y*mw + x)*4;
      d[j] = 30; d[j+1] = 24; d[j+2] = 16; d[j+3] = Math.min(255, a*255);
    }
  }
  mg.putImageData(im, 0, 0);
  const o = cv.getContext("2d");
  o.save();
  if(side === "right"){ o.translate(w, 0); o.scale(-1, 1); }
  o.globalCompositeOperation = "multiply";
  o.drawImage(mask, 0, 0);
  // light falls off a little towards the far edge too
  const far = o.createLinearGradient(w, 0, w*0.9, 0);
  far.addColorStop(0, "rgba(30,24,16,"+(0.07*s).toFixed(3)+")"); far.addColorStop(1, "rgba(30,24,16,0)");
  o.fillStyle = far; o.fillRect(w*0.9, 0, w*0.1, h);
  o.restore();
  return cv;
}

/* ---------- Used paper ----------
   Real sheets aren't flat or evenly lit: they buckle, get folded, handled and smudged. */
function fadePrint(p, paper, m, r){
  // printed lines come out lighter in patches
  for(let i=0; i<9; i++){
    const x = r()*W, y = r()*H, q = 120 + r()*260, g = p.createRadialGradient(x,y,0,x,y,q);
    const c = paper.bg || "#fdfdfa";
    g.addColorStop(0, rgba(c, (0.2 + r()*0.35)*m)); g.addColorStop(1, rgba(c, 0));
    p.fillStyle = g; p.fillRect(x-q, y-q, q*2, q*2);
  }
}
function bendPage(src, k, m, r){
  // shift columns up/down and rows sideways by a few pixels so ruled lines bow gently
  const w = src.width, h = src.height, step = Math.max(1, Math.round(k));
  const a = mk(w,h), ac = a.getContext("2d"), wy = wobble(r, 7*m*k, 1150*k), wy2 = wobble(r, 1.6*m*k, 260*k);
  ac.drawImage(src,0,0);
  for(let x=0; x<w; x+=step) ac.drawImage(src, x,0,step,h, x, wy(x)+wy2(x), step, h);
  const b = mk(w,h), bc = b.getContext("2d"), wx = wobble(r, 5*m*k, 1300*k), wx2 = wobble(r, 1.2*m*k, 300*k);
  bc.drawImage(a,0,0);
  for(let y=0; y<h; y+=step) bc.drawImage(a, 0,y,w,step, wx(y)+wx2(y), y, w, step);
  return b;
}
function crease(g, x1, y1, x2, y2, strength, k, r){
  // a fold catches light on one side and shades the other
  const len = Math.hypot(x2-x1, y2-y1), nx = -(y2-y1)/len, ny = (x2-x1)/len, wob = wobble(r, 3*k, 330*k), jag = wobble(r, 0.8*k, 45*k);
  const line = (off, color, lw)=>{
    g.strokeStyle = color; g.lineWidth = lw*k; g.beginPath();
    for(let d=0; d<=len; d+=9*k){ const u = d/len, o = wob(d)+jag(d)+off*k, x = x1+(x2-x1)*u+nx*o, y = y1+(y2-y1)*u+ny*o; d ? g.lineTo(x,y) : g.moveTo(x,y); }
    g.stroke();
  };
  const band = 90*k, gr = g.createLinearGradient(x1, y1, x1+nx*band, y1+ny*band);
  gr.addColorStop(0, "rgba(40,34,25,"+(0.11*strength)+")"); gr.addColorStop(1, "rgba(40,34,25,0)");
  g.fillStyle = gr; g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2); g.lineTo(x2+nx*band,y2+ny*band); g.lineTo(x1+nx*band,y1+ny*band); g.fill();
  line(2.2, "rgba(50,42,32,"+(0.13*strength)+")", 3.4);
  line(0.9, "rgba(50,42,32,"+(0.24*strength)+")", 1.2);
  line(-0.9, "rgba(255,255,255,"+(0.6*strength)+")", 1.8);
}
function wearPage(pc, k, m, r, inkLayers){
  const w = pc.width, h = pc.height, g = pc.getContext("2d");
  g.save(); g.setTransform(1,0,0,1,0,0);
  // writing on the back of the sheet shows through very faintly
  g.globalCompositeOperation = "multiply"; g.globalAlpha = 0.03*m; g.filter = "blur("+(1.6*k).toFixed(1)+"px)";
  g.translate(w,0); g.scale(-1,1); const off = (430+r()*300)*k;
  inkLayers.forEach(c=>{ g.drawImage(c, 0, off); g.drawImage(c, 0, off-h); });
  g.restore();
  const out = bendPage(pc, k, m, r), o = out.getContext("2d");
  // uneven tone: a tiny random image stretched over the page
  const t = mk(9,13), tc = t.getContext("2d");
  for(let y=0;y<13;y++) for(let x=0;x<9;x++){ const v = 205 + Math.floor(r()*50); tc.fillStyle = "rgb("+v+","+(v-2)+","+(v-7)+")"; tc.fillRect(x,y,1,1); }
  o.globalCompositeOperation = "multiply"; o.imageSmoothingQuality = "high";
  o.globalAlpha = 0.42*m; o.drawImage(t, 0.5,0.5,8,12, 0,0,w,h);
  o.globalAlpha = 1;
  // finger smudges, mostly near the edges
  for(let i=0, n=2+Math.round(r()*3*m); i<n; i++){
    const x = (r()<.5 ? r()*.16 : .84+r()*.16)*w, y = (0.15+r()*0.8)*h, q = (22+r()*45)*k;
    o.save(); o.translate(x,y); o.rotate(r()*3); o.scale(1, 0.45+r()*0.4);
    const s = o.createRadialGradient(0,0,0,0,0,q); s.addColorStop(0,"rgba(95,85,72,"+(0.11*m)+")"); s.addColorStop(1,"rgba(95,85,72,0)");
    o.fillStyle = s; o.fillRect(-q,-q,q*2,q*2); o.restore();
  }
  // specks
  for(let i=0; i<26*m; i++){ o.fillStyle = "rgba(70,60,48,"+(0.12+r()*0.25).toFixed(2)+")"; o.beginPath(); o.arc(r()*w, r()*h, (0.4+r()*0.9)*k, 0, 6.2832); o.fill(); }
  o.globalCompositeOperation = "source-over";
  // folds: one across the middle, plus a bent corner and small creases on well used paper
  const my = h*(0.47+r()*0.06);
  crease(o, -5, my, w+5, my+(r()-.5)*16*k, 0.75*m, k, r);
  if(m > 0.35){ const q = (70+r()*90)*k, right = r()<.6; right ? crease(o, w-q, h+4, w+4, h-q*(0.7+r()*.5), m, k, r) : crease(o, -4, q, q*(0.7+r()*.5), -4, m, k, r); }
  for(let i=0, n=Math.floor(m*5); i<n; i++){
    const x = r()*w, y = r()*h, an = r()*6.283, l = (90+r()*260)*k;
    crease(o, x, y, x+Math.cos(an)*l, y+Math.sin(an)*l, 0.38*m, k, r);
  }
  return out;
}

/* ---------- Page looks ---------- */
function levels(cv, fn){ const g = cv.getContext("2d"), im = g.getImageData(0,0,cv.width,cv.height); fn(im.data); g.putImageData(im,0,0); return cv; }
function cleanLook(pc, bw){
  // white points per channel take the cream tint out of the paper
  const table = (lo,hi)=>{
    const t = new Uint8ClampedArray(256);
    for(let i=0;i<256;i++){ const u = Math.min(1, Math.max(0, (i-lo)/(hi-lo))); t[i] = 255*(bw ? u*u*(3-2*u) : Math.pow(u,1.12)); }
    return t;
  };
  const lut = table(105,196), R = table(22,218), G = table(22,212), B = table(22,196);
  return levels(pc, d=>{
    for(let i=0;i<d.length;i+=4){
      if(bw){ d[i]=d[i+1]=d[i+2]=lut[Math.round(d[i]*.3+d[i+1]*.59+d[i+2]*.11)]; }
      else { d[i]=R[d[i]]; d[i+1]=G[d[i+1]]; d[i+2]=B[d[i+2]]; }
    }
  });
}
function photoLook(pc, k, r){
  const w = pc.width, h = pc.height, out = mk(w,h), o = out.getContext("2d");
  const tone = [["#6d5038","#4d3725"],["#57595c","#3c3e41"],["#7b6a55","#5a4c3b"]][Math.floor(r()*3)];
  const bg = o.createLinearGradient(0,0,w,h); bg.addColorStop(0,tone[0]); bg.addColorStop(1,tone[1]);
  o.fillStyle = bg; o.fillRect(0,0,w,h);
  for(let i=0;i<60;i++){ o.fillStyle = "rgba(0,0,0,"+(r()*0.07).toFixed(3)+")"; o.fillRect(0, r()*h, w, (1+r()*7)*k); }
  // the page seen at a slight angle: each row gets its own left and right edge
  const m = ()=> (0.022+r()*0.022), tl = m()*w*1.35, tr = w-m()*w*1.35, bl = m()*w*0.7, br = w-m()*w*0.7;
  const top = m()*h, bot = h-m()*h, el = wobble(r, 1.6*k, 420*k), er = wobble(r, 1.6*k, 420*k);
  const edge = y=>{ const u = (y-top)/(bot-top); return [tl+(bl-tl)*u+el(y), tr+(br-tr)*u+er(y)]; };
  o.save(); o.shadowColor = "rgba(0,0,0,.6)"; o.shadowBlur = 26*k; o.shadowOffsetX = 7*k; o.shadowOffsetY = 10*k; o.fillStyle = "#ddd8cc";
  o.beginPath(); o.moveTo(tl+3,top+3); o.lineTo(tr-3,top+3); o.lineTo(br-3,bot-3); o.lineTo(bl+3,bot-3); o.fill(); o.restore();
  o.imageSmoothingQuality = "high";
  for(let y=Math.ceil(top); y<bot; y++){ const [a,b] = edge(y), sy = Math.min(h-1, (y-top)/(bot-top)*h); o.drawImage(pc, 0, sy, w, 1, a, y, b-a, 1.6); }
  // room light from one corner, and the soft shadow of a hand or phone
  o.globalCompositeOperation = "multiply";
  const side = r()<.5 ? 0 : w, lg = o.createRadialGradient(side, 0, h*0.1, side, 0, h*1.25);
  lg.addColorStop(0,"rgb(255,250,238)"); lg.addColorStop(.55,"rgb(233,226,212)"); lg.addColorStop(1,"rgb(178,170,156)");
  o.fillStyle = lg; o.fillRect(0,0,w,h);
  const sx = w-side+(side ? -1 : 1)*-w*0.1, sg = o.createRadialGradient(sx, h*0.95, 0, sx, h*0.95, h*0.5);
  sg.addColorStop(0,"rgba(60,55,50,.34)"); sg.addColorStop(.5,"rgba(60,55,50,.15)"); sg.addColorStop(1,"rgba(60,55,50,0)");
  o.fillStyle = sg; o.fillRect(0,0,w,h);
  o.globalAlpha = .13; o.fillStyle = o.createPattern(NOISE_G,"repeat"); o.fillRect(0,0,w,h);
  return out;
}
function drawPage(pg, idx, env, r){
  const {st, scale, paper, fs, inkKey, drift, measureW} = env;
  const cw = Math.round(W*scale), chh = Math.round(H*scale);
  const pc = mk(cw,chh), p = pc.getContext("2d"); p.scale(scale,scale); drawPaper(p, env);
  const wear = (st.wear||0)/100, wr = rngFrom((st.seed ^ 0x1f2e3d) + idx*7919);
  if(wear) fadePrint(p, paper, wear, wr);
  // Pen and pencil are drawn on separate layers because pencil gets a grainier texture
  const layers = {};
  const use = (key, e)=>{
    const ink = GRAPH_INKS[key], id = ink.pencil ? "pencil" : "pen";
    let g = layers[id];
    if(!g){ g = layers[id] = mk(cw,chh).getContext("2d"); g.scale(scale,scale); g.lineCap = "round"; g.lineJoin = "round"; g.textBaseline = "alphabetic"; }
    g.fillStyle = ink.c; g.strokeStyle = ink.c;
    e.ink = ink;
    return g;
  };
  env.use = env.head.use = use;

  const date = (st.date||"").trim();
  if(idx===0 && date){
    const ds = fs*0.95, dw = measureW(date, ds);
    const x = paper.dateX || paper.right - dw;
    const y0 = paper.dateY, sl = (r()-.5)*0.006*drift;
    drawWord(use(inkKey, env), date, x, xx=> y0 + sl*(xx-x), ds, env, r);
  }
  for(const line of pg.lines){
    if(line.graph){ drawGraph(use(line.ink, env), line, env, r); continue; }
    if(line.circuit){ drawCircuit(use(line.ink, env), line, env, r); continue; }
    if(!line.words.length) continue;
    const e = line.heading ? env.head : env, {vari, drift} = e;
    const slope = (r()-.5)*2*0.004*drift, amp = 2.4*drift*(line.size/40), ph = r()*6.283, fr = 150 + r()*80;
    let x = line.center ? (paper.left+paper.right)/2 - line.width/2 : paper.left + r()*8*vari;
    const x0 = x, y0 = line.y - 3;
    const base = xx=> y0 + slope*(xx-x0) + amp*Math.sin(xx/fr + ph);
    const sp = e.spaceW(line.size);
    let last = x;
    for(const wd of line.words){
      drawWord(null, wd.t, x, base, line.size, e, r, wd.cols);
      if(wd.struck) scribble(use(wd.cols[0], e), x, wd.w, base, line.size, e, r);
      last = x + wd.w;
      x += wd.w + sp*(1 + (r()-.5)*0.7*vari);
    }
    if(line.heading) underline(use(line.words[0].cols[0], e), x0-(line.center ? 8 : 2), last+10, base, line.size, e, r);
  }
  p.setTransform(1,0,0,1,0,0);
  for(const id of Object.keys(layers)){
    const c = layers[id];
    c.setTransform(1,0,0,1,0,0);
    if(id==="pen" && CAN_FILTER){
      // ink bleeds slightly into the paper: one blurred copy of the whole layer behind the letters.
      // Same look as a canvas shadow on each letter, but done once per page instead of once per letter.
      const soft = mk(cw,chh), sg = soft.getContext("2d");
      sg.filter = "blur("+(0.55*scale).toFixed(2)+"px)"; sg.drawImage(c.canvas,0,0); sg.filter = "none";
      c.globalCompositeOperation = "destination-over"; c.globalAlpha = .4; c.drawImage(soft,0,0);
    }
    c.globalCompositeOperation = "destination-out"; c.globalAlpha = id==="pencil" ? .5 : .16;
    c.fillStyle = c.createPattern(NOISE_A,"repeat"); c.fillRect(0,0,cw,chh);
    p.globalCompositeOperation = "multiply"; p.drawImage(c.canvas,0,0);
  }
  p.globalCompositeOperation = "source-over";
  let out = wear ? wearPage(pc, scale, wear, wr, Object.values(layers).map(c=>c.canvas)) : pc;
  const look = LOOKS[st.look] ? st.look : "natural";
  const side = shadowSide(st.shadow, idx);
  // own random stream, so turning the shadow on or off doesn't reshuffle the letters
  const shade = cv=> side ? sideShadow(cv, side, st.shadowAmt, ((st.seed|0) ^ 0x3c6ef372) + idx*7919) : cv;
  if(look === "photo") return photoLook(shade(out), scale, wr);   // the shadow falls on the page, not the table
  if(look !== "none") out = scanify(out, scale, wr);
  if(look === "clean" || look === "bw") out = cleanLook(out, look === "bw");
  return shade(out);
}

/* ---------- Graphs ---------- */
function penPath(c, pts, env, r, width){
  // A pen stroke through pts with a slight, smooth hand wobble
  if(pts.length < 2) return;
  const v = 0.35 + 1.1*env.vari, ph = r()*6.283, ph2 = r()*6.283, f1 = 0.018 + r()*0.015, f2 = 0.07 + r()*0.03;
  let dist = 0;
  c.save(); c.lineWidth = width; c.globalAlpha = env.ink.a*(0.9 + r()*0.1); c.beginPath();
  for(let i=0; i<pts.length; i++){
    const [x,y] = pts[i];
    if(i) dist += Math.hypot(x - pts[i-1][0], y - pts[i-1][1]);
    const a = pts[Math.max(0,i-1)], b = pts[Math.min(pts.length-1,i+1)];
    const dx = b[0]-a[0], dy = b[1]-a[1], L = Math.hypot(dx,dy) || 1;
    const off = v*(Math.sin(dist*f1 + ph)*0.8 + Math.sin(dist*f2 + ph2)*0.3);
    const px = x - dy/L*off, py = y + dx/L*off;
    if(i) c.lineTo(px,py); else c.moveTo(px,py);
  }
  c.stroke(); c.restore();
}
function penLine(c, x1, y1, x2, y2, env, r, width){
  const n = Math.max(2, Math.ceil(Math.hypot(x2-x1, y2-y1)/8)), pts = [];
  for(let i=0; i<=n; i++) pts.push([x1+(x2-x1)*i/n, y1+(y2-y1)*i/n]);
  penPath(c, pts, env, r, width);
}
function mathRuns(text){
  // "y = x^2 + 2^(x+1)" -> normal and raised (superscript) pieces
  const runs = [], re = /\^(\([^)]*\)|-?[A-Za-z0-9.]+)/g;
  let last = 0, m;
  while((m = re.exec(text))){
    if(m.index > last) runs.push({t:text.slice(last, m.index), sup:false});
    runs.push({t:m[1].replace(/^\((.*)\)$/,"$1"), sup:true});
    last = re.lastIndex;
  }
  if(last < text.length) runs.push({t:text.slice(last), sup:false});
  return runs;
}
function mathWidth(text, size, env){
  return mathRuns(text).reduce((w,run)=> w + env.measureW(run.t, run.sup ? size*0.62 : size) + (run.sup ? 2 : 0), 0);
}
function drawMath(c, text, x, y, size, env, r){
  for(const run of mathRuns(text)){
    const s = run.sup ? size*0.62 : size, yy = run.sup ? y - size*0.36 : y;
    drawWord(c, run.t, x + (run.sup ? 1 : 0), ()=>yy, s, env, r);
    x += env.measureW(run.t, s) + (run.sup ? 2 : 0);
  }
}
function niceStep(span, maxTicks){
  const raw = span / Math.max(1, maxTicks), p = Math.pow(10, Math.floor(Math.log10(raw)));
  for(const m of [1,2,5,10]) if(m*p >= raw - 1e-12) return m*p;
  return 10*p;
}
function fmtNum(v){
  if(Math.abs(v) < 1e-9) return "0";
  return String(parseFloat(v.toFixed(4)));
}
function graphRanges(g){
  let xr = g.xr;
  if(!xr){
    xr = [-5, 5];
    if(g.points.length){
      const xs = g.points.map(p=>p.x).concat(g.vlines.map(v=>v.x));
      const lo = Math.min(...xs, g.curves.length ? -5 : Infinity), hi = Math.max(...xs, g.curves.length ? 5 : -Infinity);
      const pad = Math.max(1, (hi-lo)*0.15);
      xr = [Math.floor(lo - pad), Math.ceil(hi + pad)];
    }
  }
  let yr = g.yr;
  if(!yr){
    const vals = [];
    for(const cv of g.curves) for(let i=0; i<=300; i++){
      const y = cv.f(xr[0] + (xr[1]-xr[0])*i/300);
      if(Number.isFinite(y)) vals.push(y);
    }
    vals.sort((a,b)=>a-b);
    let lo = vals.length ? vals[Math.floor(vals.length*0.03)] : -5;
    let hi = vals.length ? vals[Math.max(0, Math.ceil(vals.length*0.97)-1)] : 5;
    for(const p of g.points){ lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
    if(hi - lo < 1e-9){ lo -= 1; hi += 1; }
    const span = hi - lo;
    if(lo > 0 && lo < span*0.6) lo = 0;          // show the x-axis when it's close
    if(hi < 0 && -hi < span*0.6) hi = 0;
    const pad = (hi - lo)*0.1;
    yr = [lo - pad, hi + pad];
  }
  return {xr, yr};
}
function drawGraph(c, line, env, r){
  const {paper, paperKey, fs} = env, g = line.graph;
  if(!g.curves.length && !g.points.length && !g.vlines.length) return;
  let {xr, yr} = graphRanges(g);
  const top = line.y + 4, bottom = line.yLast - 6;   // leave room for the text line above
  const textL = paper.left, textR = paper.right - 24;
  let bh = bottom - top, bw = Math.min(textR - textL - 40, bh*1.5);
  let bx = (textL + textR)/2 - bw/2, by = top;

  if(paperKey === "graph"){                        // put axes and units on the printed grid
    const cell = 30, gx = [Math.floor(xr[0]), Math.ceil(xr[1])], gy = [Math.floor(yr[0]), Math.ceil(yr[1])];
    const ty = Math.ceil(top/cell)*cell;
    const ux = Math.floor((textR - textL - 60)/(gx[1]-gx[0])/cell)*cell, uy = Math.floor((bottom-ty)/(gy[1]-gy[0])/cell)*cell;
    if(ux >= cell && uy >= cell){
      xr = gx; yr = gy; bw = ux*(gx[1]-gx[0]); bh = uy*(gy[1]-gy[0]);
      bx = Math.round(((textL+textR)/2 - bw/2)/cell)*cell; by = ty;
    }
  }
  const sx = x=> bx + (x - xr[0])/(xr[1]-xr[0])*bw;
  const sy = y=> by + bh - (y - yr[0])/(yr[1]-yr[0])*bh;
  const lw = Math.max(1.8, fs*0.05), ls = fs*0.58;
  const inX = v=> v >= xr[0] && v <= xr[1], inY = v=> v >= yr[0] && v <= yr[1];
  const axX = inX(0) ? 0 : (xr[0] > 0 ? xr[0] : xr[1]);
  const axY = inY(0) ? 0 : (yr[0] > 0 ? yr[0] : yr[1]);
  const ax = sx(axX), ay = sy(axY);

  // Everything already drawn, so labels can avoid it
  const placed = [], obst = [];
  const addLine = (x1,y1,x2,y2)=>{ const n = Math.ceil(Math.hypot(x2-x1,y2-y1)/6); for(let i=0;i<=n;i++) obst.push([x1+(x2-x1)*i/n, y1+(y2-y1)*i/n]); };
  const fits = (x,y,w,h)=> x >= bx-4 && x+w <= bx+bw+30 && y-h >= by-6 && y <= by+bh+4 &&
    !placed.some(q=> x < q.x+q.w+6 && x+w+6 > q.x && y-h < q.y+4 && y+4 > q.y-q.h) &&
    !obst.some(([px,py])=> px > x-4 && px < x+w+4 && py > y-h-4 && py < y+6);

  // axes with arrowheads
  const xTip = bx + bw + 16, yTip = by - 16, j = ()=> (r()-.5)*4;
  penLine(c, bx - 8 + j(), ay, xTip, ay, env, r, lw);
  penLine(c, xTip, ay, xTip - 13, ay - 6 + j()*0.5, env, r, lw);
  penLine(c, xTip, ay, xTip - 13, ay + 6 + j()*0.5, env, r, lw);
  penLine(c, ax, by + bh + 8 + j(), ax, yTip, env, r, lw);
  penLine(c, ax, yTip, ax - 6 + j()*0.5, yTip + 13, env, r, lw);
  penLine(c, ax, yTip, ax + 6 + j()*0.5, yTip + 13, env, r, lw);
  addLine(bx - 8, ay, xTip, ay); addLine(ax, by + bh + 8, ax, yTip);
  drawMath(c, "x", xTip + 6, ay + ls*0.35, fs*0.75, env, r);
  drawMath(c, "y", ax + 10, yTip + fs*0.2, fs*0.75, env, r);

  // ticks and numbers
  const sxStep = niceStep(xr[1]-xr[0], Math.floor(bw/48)), syStep = niceStep(yr[1]-yr[0], Math.floor(bh/40));
  for(let v = Math.ceil(xr[0]/sxStep - 1e-9)*sxStep; v <= xr[1] + 1e-9; v += sxStep){
    if(Math.abs(v - axX) < sxStep*1e-6) continue;
    const px = sx(v), t = fmtNum(v), w = mathWidth(t, ls, env);
    penLine(c, px, ay - 6, px, ay + 6, env, r, lw*0.85);
    const tx = px - w/2 - (v < 0 ? ls*0.15 : 0), tyy = ay + 8 + ls*0.95;
    placed.push({x:tx, y:tyy, w, h:ls*0.8});
    drawMath(c, t, tx, tyy, ls, env, r);
  }
  for(let v = Math.ceil(yr[0]/syStep - 1e-9)*syStep; v <= yr[1] + 1e-9; v += syStep){
    if(Math.abs(v - axY) < syStep*1e-6) continue;
    const py = sy(v), t = fmtNum(v), w = mathWidth(t, ls, env);
    penLine(c, ax - 6, py, ax + 6, py, env, r, lw*0.85);
    placed.push({x:ax - w - 12, y:py + ls*0.35, w, h:ls*0.8});
    drawMath(c, t, ax - w - 12, py + ls*0.35, ls, env, r);
  }
  if(axX === 0 && axY === 0) drawMath(c, "O", ax - mathWidth("O", ls, env) - 10, ay + 8 + ls*0.95, ls, env, r);

  // curves, clipped to the graph area and broken at gaps like 1/x or tan x
  const clipped = (item, fn)=>{
    const pen = item.ink ? env.use(item.ink, env) : c;
    pen.save(); pen.beginPath(); pen.rect(bx - 3, by - 3, bw + 6, bh + 6); pen.clip();
    if(item.dash) pen.setLineDash(item.dash === "dotted" ? [1, 9] : [15, 11]);
    fn(pen); pen.restore();
    env.use(line.ink, env);
  };
  const labelled = (item, fn)=>{ fn(item.ink ? env.use(item.ink, env) : c); env.use(line.ink, env); };
  const curvePaths = [];
  for(const cv of g.curves){
    clipped(cv, c=>{
    const N = Math.ceil(bw/3); let seg = [], prev = null;
    const flush = ()=>{ if(seg.length > 1) penPath(c, seg, env, r, lw*1.15); seg = []; };
    for(let i=0; i<=N; i++){
      const x = xr[0] + (xr[1]-xr[0])*i/N, y = cv.f(x);
      if(!Number.isFinite(y) || Math.abs(y) > 1e7){ flush(); prev = null; continue; }
      const py = sy(y);
      if(prev !== null && Math.abs(py - prev) > bh*0.8) flush();
      seg.push([sx(x), Math.max(by - bh, Math.min(by + 2*bh, py))]);
      if(i % 2 === 0 && py >= by - 4 && py <= by + bh + 4) obst.push([sx(x), py]);
      prev = py;
    }
    flush();
    });
    curvePaths.push(cv);
  }
  for(const vl of g.vlines) if(inX(vl.x)){ clipped(vl, c=>penLine(c, sx(vl.x), by, sx(vl.x), by + bh, env, r, lw*1.1)); addLine(sx(vl.x), by, sx(vl.x), by + bh); }

  // points
  for(const p of g.points){
    if(!inX(p.x) || !inY(p.y)) continue;
    const px = sx(p.x), py = sy(p.y);
    labelled(p, c=>{ c.save(); c.globalAlpha = env.ink.a; c.beginPath(); c.arc(px + (r()-.5), py + (r()-.5), Math.max(3.2, fs*0.085), 0, 6.2832); c.fill(); c.restore(); });
    const t = p.name + "(" + fmtNum(p.x) + ", " + fmtNum(p.y) + ")", w = mathWidth(t, ls, env);
    const opts = [[px + 9, py - 9], [px - w - 9, py - 9], [px + 9, py + ls + 6], [px - w - 9, py + ls + 6]];
    const at = opts.find(o=>fits(o[0], o[1], w, ls)) || opts[0];
    placed.push({x:at[0], y:at[1], w, h:ls});
    labelled(p, c=>drawMath(c, t, at[0], at[1], ls, env, r));
  }

  // labels for curves and vertical lines
  const lsz = fs*0.68;
  for(const cv of curvePaths){
    const w = mathWidth(cv.label, lsz, env);
    let spot = null;
    for(const fr of [0.86, 0.78, 0.92, 0.7, 0.62, 0.55, 0.45, 0.35, 0.25, 0.15, 0.08]){
      const x = xr[0] + (xr[1]-xr[0])*fr, y = cv.f(x);
      if(!Number.isFinite(y) || !inY(y)) continue;
      const px = sx(x), py = sy(y);
      for(const [lx, ly] of [[px + 10, py - 10], [px - w - 10, py - 10], [px + 10, py + lsz + 10], [px - w - 10, py + lsz + 10], [px + 16, py - 22], [px - w - 16, py + lsz + 22]]){
        if(fits(lx, ly, w, lsz)){ spot = [lx, ly]; break; }
      }
      if(spot) break;
    }
    if(!spot) spot = [bx + bw - w, by + lsz];
    placed.push({x:spot[0], y:spot[1], w, h:lsz});
    labelled(cv, c=>drawMath(c, cv.label, spot[0], spot[1], lsz, env, r));
  }
  for(const vl of g.vlines){
    if(!inX(vl.x)) continue;
    const w = mathWidth(vl.label, lsz, env), px = sx(vl.x);
    const at = [[px + 8, by + lsz], [px - w - 8, by + lsz], [px + 8, by + bh - 4], [px - w - 8, by + bh - 4]].find(o=>fits(o[0], o[1], w, lsz)) || [px + 8, by + lsz];
    placed.push({x:at[0], y:at[1], w, h:lsz});
    labelled(vl, c=>drawMath(c, vl.label, at[0], at[1], lsz, env, r));
  }
}

/* ---------- Circuits ---------- */
const CIRCUIT_PX = {small:300, medium:400, large:540};
function omega(c, x, y, size, env, r){
  // Most handwriting fonts have no ohm sign, so it's drawn as one pen stroke
  const pts = [[0,0],[.1,0],[.2,-.01]];
  for(let a=118; a<=422; a+=16) pts.push([.34+.27*Math.cos(a*Math.PI/180), -.36+.31*Math.sin(a*Math.PI/180)]);
  pts.push([.48,-.01],[.58,0],[.68,0]);
  penPath(c, pts.map(p=>[x+p[0]*size, y+p[1]*size]), env, r, Math.max(1.6, size*0.06));
}
function eachRun(text, size, env, fn){
  let x = 0;
  for(const run of window.QalamCircuit.labelRuns(text)){
    const s = run.p ? size*0.64 : size, dy = run.p<0 ? size*0.2 : run.p>0 ? -size*0.36 : 0;
    for(const t of run.t.split(/(Ω)/)){
      if(!t) continue;
      if(fn) fn(t, x, dy, s);
      x += t==="Ω" ? s*0.8 : env.measureW(t, s) + (run.p ? 2 : 0);
    }
  }
  return x;
}
function drawLabel(c, text, x, y, size, env, r){
  eachRun(text, size, env, (t,dx,dy,s)=> t==="Ω" ? omega(c, x+dx+s*0.07, y+dy, s, env, r) : drawWord(c, t, x+dx, ()=>y+dy, s, env, r));
}
// half length along the wire and half height of each symbol, before scaling
const PART_SIZE = {battery:[19,27], cell:[7,27], resistor:[44,14], rheostat:[44,28], capacitor:[7,24], inductor:[44,16], bulb:[23,23], ac:[23,23],
  ammeter:[23,23], voltmeter:[23,23], galvanometer:[23,23], motor:[23,23], source:[23,23], switch:[28,24], closed:[28,8], diode:[17,18], led:[17,40], fuse:[32,12]};
function drawPart(c, part, cx, cy, vert, k, env, r, lw, outward){
  // u runs along the wire (left to right or top to bottom), v across it
  const at = (u,v)=> vert ? [cx+v*k, cy+u*k] : [cx+u*k, cy+v*k];
  const line = (u1,v1,u2,v2,w)=> penLine(c, ...at(u1,v1), ...at(u2,v2), env, r, lw*(w||1));
  const path = pts=> penPath(c, pts.map(p=>at(p[0],p[1])), env, r, lw);
  const ring = R=>{ const a0 = r()*6.28, pts = []; for(let i=0;i<=34;i++){ const a = a0+i*0.192; pts.push([R*Math.cos(a), R*Math.sin(a)]); } path(pts); };
  const letter = t=>{ const s = 34*k, w = env.measureW(t, s); drawWord(c, t, cx-w/2, ()=>cy+s*0.3, s, env, r); };
  const dot = (u,v)=>{ const [x,y] = at(u,v); c.save(); c.globalAlpha = env.ink.a; c.beginPath(); c.arc(x, y, 3.6*k, 0, 6.2832); c.fill(); c.restore(); };
  const f = part.signs === "-+" ? -1 : 1, up = outward;           // up = the side the label is on
  const zigzag = ()=>{ const p = [[-44,0]]; for(let i=0;i<6;i++) p.push([-44+7.33+i*14.67, (i%2 ? 13 : -13)+(r()-.5)*3]); p.push([44,0]);
    for(let i=1;i<p.length;i++) line(p[i-1][0], p[i-1][1], p[i][0], p[i][1]); };
  switch(part.kind){
    case "battery": for(const [u,h] of [[-19,27],[-6.5,13],[6.5,27],[19,13]]) line(u*f, -h, u*f, h, 1.1); break;
    case "cell": line(-7*f,-27,-7*f,27,1.1); line(7*f,-13,7*f,13,1.5); break;
    case "capacitor": line(-7,-24,-7,24,1.1); line(7,-24,7,24,1.1); break;
    case "resistor": zigzag(); break;
    case "rheostat": zigzag(); line(-26,26,26,-26); line(26,-26,13,-23); line(26,-26,22,-13); break;
    case "inductor": { const p = []; for(let i=0;i<4;i++) for(let a=0;a<=10;a++) p.push([-33+i*22-11*Math.cos(a*.3142), up*16*Math.sin(a*.3142)]); path(p); break; }
    case "bulb": ring(23); line(-16,-16,16,16); line(-16,16,16,-16); break;
    case "ac": { ring(23); const p = []; for(let i=0;i<=16;i++) p.push([-13+i*1.63, -8*Math.sin(i*.3927)]);
      penPath(c, p.map(q=>[cx+q[0]*k, cy+q[1]*k]), env, r, lw); break; }
    case "ammeter": ring(23); letter("A"); break;
    case "voltmeter": ring(23); letter("V"); break;
    case "galvanometer": ring(23); letter("G"); break;
    case "motor": ring(23); letter("M"); break;
    case "source": { ring(23); const s = 5.5*k;                    // + and - stay upright on the page, whichever way the wire runs
      const [px,py] = at(part.flip ? 10 : -10, 0), [mx,my] = at(part.flip ? -10 : 10, 0);
      penLine(c, px-s, py, px+s, py, env, r, lw); penLine(c, px, py-s, px, py+s, env, r, lw); penLine(c, mx-s, my, mx+s, my, env, r, lw); break; }
    case "switch": dot(-26,0); dot(26,0); line(-26,0,20,up*22); break;
    case "closed": dot(-26,0); dot(26,0); line(-26,0,26,0); break;
    case "fuse": line(-32,-11,32,-11); line(32,-11,32,11); line(32,11,-32,11); line(-32,11,-32,-11); line(-32,0,32,0); break;
    case "diode": case "led":
      line(-17*f,-17,-17*f,17); line(-17*f,-17,17*f,0); line(17*f,0,-17*f,17); line(17*f,-17,17*f,17); line(-17,0,17,0);
      if(part.kind === "led") for(const o of [-6,8]){ line(o,up*15,o+11,up*30); line(o+11,up*30,o+4,up*28); line(o+11,up*30,o+11,up*22); }
      break;
  }
}
function drawCircuit(c, line, env, r){
  const {paper, fs} = env, g = line.circuit, S = g.sides;
  if(g.empty) return;
  if(g.mesh){ drawMesh(c, line, env, r); return; }
  const k = {small:.82, medium:1, large:1.2}[g.size], lw = Math.max(1.8, fs*0.05);
  let ls = Math.min(fs*0.8, 40)*Math.sqrt(k);
  const textL = paper.left, textR = paper.right - 24;
  const pen = (ink, fn)=>{ fn(ink ? env.use(ink, env) : c); env.use(line.ink, env); };
  const width = p=> p.label ? eachRun(p.label, ls, env) : 0;
  const reach = list=> list.length ? Math.max(...list.map(p=> 34*k + (p.label ? 10 + width(p) : 0))) : 6;
  const slotNeed = list=> Math.max(0, ...list.map(p=> Math.max(width(p)+22, (PART_SIZE[p.kind][0]*2 + (p.signs || p.branch ? 84 : 40))*k)));

  // Loop size: leave room outside for labels, and widen it when the top or bottom is crowded
  const topPad = S.top.length ? 44*k + ls : 12, botPad = S.bottom.length ? 44*k + ls*1.1 : 10;
  const y1 = line.y + 2 + topPad, y2 = line.yLast - 4 - botPad, bh = y2 - y1;
  const per = list=> S.middle.length ? 2*Math.ceil(list.length/2) : list.length;
  let padL = reach(S.left), padR = reach(S.right), avail = textR - textL - padL - padR;
  const want = Math.max(bh*(S.middle.length ? 2.1 : 1.75), S.middle.length && g.currents.length ? 2*(reach(S.middle) + 130*k) : 0, slotNeed(S.top)*per(S.top), slotNeed(S.bottom)*per(S.bottom));
  if(avail < 260 || want > avail*1.02){                           // very long labels: write them smaller
    const q = Math.max(0.62, Math.min(1, avail/want)); ls *= q; padL = reach(S.left); padR = reach(S.right); avail = textR - textL - padL - padR;
  }
  const bw = Math.max(200, Math.min(avail, want));
  const x1 = textL + padL + (avail - bw)/2, x2 = x1 + bw, xm = (x1+x2)/2;

  // Where each part sits on its side
  const placed = {};
  const spots = (list, a, b)=> list.map((p,i)=> a + (b-a)*(i+.5)/list.length);
  for(const side of window.QalamCircuit.SIDES){
    const list = S[side], flat = side==="top" || side==="bottom";
    let pos;
    if(!flat) pos = spots(list, y1, y2);
    else if(S.middle.length){ const n = Math.ceil(list.length/2); pos = spots(list.slice(0,n), x1, xm).concat(spots(list.slice(n), xm, x2)); }
    else pos = spots(list, x1, x2);
    const room = flat ? (S.middle.length ? bw/2/Math.max(1,Math.ceil(list.length/2)) : bw/Math.max(1,list.length)) : bh/Math.max(1,list.length);
    placed[side] = list.map((p,i)=>{
      const kk = Math.min(k, room*0.44/(PART_SIZE[p.kind][0] + (p.signs ? 16 : 0)));
      return {p, at:pos[i], k:kk, half:PART_SIZE[p.kind][0]*kk, high:PART_SIZE[p.kind][1]*kk};
    });
  }

  // Free space inside the loop, for the current arrow
  const inside = {left:14, right:14, top:14, bottom:14, midL:14, midR:14};
  const sign = (plus, x, y, q)=>{
    if(g.signInk === "off") return;
    const s = 6.5*q;
    pen(g.signInk, c=>{ penLine(c, x-s, y, x+s, y, env, r, lw); if(plus) penLine(c, x, y-s, x, y+s, env, r, lw); });
  };
  const outDir = {left:-1, right:1, top:-1, bottom:1, middle:-1};

  const drawSide = (side, a, b, fixed)=>{
    const vert = side==="left" || side==="right" || side==="middle", out = outDir[side];
    const wire = (from,to)=>{ if(to - from > 1) vert ? penLine(c, fixed, from, fixed, to, env, r, lw) : penLine(c, from, fixed, to, fixed, env, r, lw); };
    let last = a - (side==="middle" ? 0 : r()*3);
    for(const q of placed[side]){ wire(last, q.at - q.half); last = q.at + q.half; }
    wire(last, b + (side==="middle" ? 0 : r()*3));
    for(const q of placed[side]){
      const cx = vert ? fixed : q.at, cy = vert ? q.at : fixed, p = q.p;
      pen(p.ink, c=> drawPart(c, p, cx, cy, vert, q.k, env, r, lw, out));
      const lab = (t, x, y)=> pen(p.ink, c=> drawLabel(c, t, x, y, ls, env, r));
      const w = width(p);
      if(p.label){
        if(vert) lab(p.label, out<0 ? cx - q.high - 10 - w : cx + q.high + 10, cy + ls*0.3);
        else { const gap = Math.max(q.high + 9, p.signs && p.signs!=="none" ? 35*q.k : 0); lab(p.label, cx - w/2, out<0 ? cy - gap : cy + gap + ls*0.7); }
      }
      if(p.signs && p.signs !== "none"){
        const d = q.half + 13*q.k, plusFirst = p.signs === "+-", v = 15*q.k;
        const sx = vert ? cx + (p.branch || side==="right" ? out*v : v) : 0;
        if(vert){ sign(plusFirst, sx, cy-d, q.k); sign(!plusFirst, sx, cy+d, q.k); }
        else { sign(plusFirst, cx-d, cy+out*v, q.k); sign(!plusFirst, cx+d, cy+out*v, q.k); }
      }
      let depth = vert ? q.high : q.high*0.6;
      if(p.branch){                                                // a part connected in parallel, inside the loop
        const b = p.branch, [bl,bhi] = PART_SIZE[b.kind], bk = q.k*0.92, off = (vert ? 74 : 66)*q.k*-out;
        const tap = Math.max(q.half, bl*bk) + 26*q.k, half = bl*bk;
        const P = (u,v)=> vert ? [cx+v, cy+u] : [cx+u, cy+v];
        const L = (u1,v1,u2,v2)=> penLine(c, ...P(u1,v1), ...P(u2,v2), env, r, lw);
        for(const e of [-1,1]){
          L(e*tap, 0, e*tap, off); L(e*tap, off, e*half, off);
          const [dx,dy] = P(e*tap, 0); c.save(); c.globalAlpha = env.ink.a; c.beginPath(); c.arc(dx, dy, 4*q.k, 0, 6.2832); c.fill(); c.restore();
        }
        const [bx,by] = P(0, off), bw2 = b.label ? eachRun(b.label, ls*0.92, env) : 0;
        pen(b.ink, c=>{
          drawPart(c, b, bx, by, vert, bk, env, r, lw, -out);
          if(b.label) drawLabel(c, b.label, vert ? (out<0 ? bx + bhi*bk + 8 : bx - bhi*bk - 8 - bw2) : bx - bw2/2, vert ? by + ls*0.3 : by - out*(bhi*bk + 7) + (out<0 ? ls*0.65 : 0), ls*0.92, env, r);
        });
        if(b.signs && b.signs !== "none"){
          const d = half + 12*bk, first = b.signs === "+-", o = off - out*14*bk;
          sign(first, ...P(-d, o), bk); sign(!first, ...P(d, o), bk);
        }
        depth = Math.abs(off) + bhi*bk + (b.label ? (vert ? bw2 + 8 : ls) : 0);
      }
      const key = side==="middle" ? "midR" : side;
      inside[key] = Math.max(inside[key], depth + 14);
      if(side==="middle") inside.midL = Math.max(inside.midL, q.high + (p.label ? w + 12 : 0) + 14);
    }
  };
  drawSide("top", x1, x2, y1); drawSide("right", y1, y2, x2);
  drawSide("bottom", x1, x2, y2); drawSide("left", y1, y2, x1);
  if(S.middle.length){
    drawSide("middle", y1, y2, xm);
    for(const y of [y1,y2]){ c.save(); c.globalAlpha = env.ink.a; c.beginPath(); c.arc(xm, y, 4.2*k, 0, 6.2832); c.fill(); c.restore(); }
  }

  // Loop current: a nearly closed circle with an arrowhead and its name in the middle
  g.currents.forEach((cur, i)=>{
    if(i && !S.middle.length) return;
    let a = x1 + inside.left, b = x2 - inside.right;
    if(S.middle.length){ if(i) a = xm + inside.midR; else b = xm - inside.midL; }
    const t = y1 + inside.top, d = y2 - inside.bottom, cx = (a+b)/2, cy = (t+d)/2;
    const lw2 = eachRun(cur.label, ls, env), R = Math.min(Math.max(44*k, lw2/2 + 14), (b-a)/2, (d-t)/2);
    if(R < 16) { env.warnings.push("There’s no room inside the circuit for the current arrow. Try size large."); return; }
    const m = cur.ccw ? -1 : 1, pts = [];
    for(let deg=138; deg<=438; deg+=8) pts.push([cx + m*R*Math.cos(deg*Math.PI/180), cy + R*Math.sin(deg*Math.PI/180)]);
    pen(cur.ink, c=>{
      penPath(c, pts, env, r, lw);
      const [ex,ey] = pts[pts.length-1], h = Math.max(9, 13*k);
      penLine(c, ex, ey, ex + m*h*0.75, ey - h*0.95, env, r, lw); penLine(c, ex, ey, ex + m*h*1.05, ey + h*0.5, env, r, lw);
      const s = Math.min(ls, R*1.1);
      drawLabel(c, cur.label, cx - eachRun(cur.label, s, env)/2, cy + s*0.3, s, env, r);
    });
  });
}

/* Circuits with several loops: upright wires side by side, joined by the top, the bottom and branches across.
   Every symbol and label reserves its own box, and each loop arrow goes in the biggest space left in its loop. */
function drawMesh(c, line, env, r){
  const {paper, fs} = env, g = line.circuit, M = g.mesh, bayN = M.top.length;
  const k = {small:.72, medium:.88, large:1}[g.size], lw = Math.max(1.8, fs*0.05);
  let ls = Math.min(fs*0.8, 40)*Math.sqrt(k);
  const textL = paper.left, textR = paper.right - 24;
  const pen = (ink, fn)=>{ fn(ink ? env.use(ink, env) : c); env.use(line.ink, env); };
  const width = p=> p.label ? eachRun(p.label, ls, env) : 0;
  const partsOf = v=> [].concat(...v.segs);
  const reach = list=> Math.max(8, ...list.map(p=> PART_SIZE[p.kind][1]*k + 12 + width(p)));
  const slot = list=> list.length*Math.max(0, ...list.map(p=> Math.max(width(p) + 24, (PART_SIZE[p.kind][0]*2 + (p.signs ? 76 : 36))*k)));
  const named = g.currents.length ? Math.max(40*k, ...g.currents.filter(x=>!x.part).map(x=> eachRun(x.label, ls, env)/2 + 12)) : 20;

  // Widths: each bay gets a share of the page that matches what it has to hold; labels shrink if it's still tight
  let padL, padR, needs, avail;
  const measure = ()=>{
    padL = reach(partsOf(M.lines[0])); padR = reach(partsOf(M.lines[bayN])); avail = textR - textL - padL - padR;
    needs = M.top.map((t,b)=> Math.max(slot(t), slot(M.bottom[b]), ...M.across.filter(h=>h.bay===b).map(h=>slot(h.items) + 30*k),
      (b ? reach(partsOf(M.lines[b])) : 14) + 2*named + 46*k));
  };
  const total = ()=> needs.reduce((a,b)=>a+b, 0);
  measure();
  for(let i=0; i<12 && total() > avail && ls > fs*0.42; i++){ ls *= 0.95; measure(); }
  const has = rows=> rows.some(l=>l.length);
  const topPad = has(M.top) ? 46*k + ls : 12, botPad = Math.max(has(M.bottom) ? 46*k + ls*1.1 : 10, M.ground ? 50*k : 0);
  const y1 = line.y + 2 + topPad, y2 = line.yLast - 4 - botPad, bh = y2 - y1;
  const bw = Math.min(avail, Math.max(total(), bh*(M.rows ? 1.5 : 2)));
  const X = [textL + padL + (avail - bw)/2];
  needs.forEach((n,b)=> X.push(X[b] + bw*n/total()));
  const rowY = i=> y1 + bh*(i+1)/(M.rows+1);

  const boxes = [], spotOf = new Map();
  const box = (a,b,x,y)=> boxes.push([Math.min(a,x), Math.min(b,y), Math.max(a,x), Math.max(b,y)]);
  const sign = (plus, x, y, q)=>{
    if(g.signInk === "off") return;
    const s = 6.5*q; box(x-s, y-s, x+s, y+s);
    pen(g.signInk, c=>{ penLine(c, x-s, y, x+s, y, env, r, lw); if(plus) penLine(c, x, y-s, x, y+s, env, r, lw); });
  };
  const dot = (x,y)=>{ c.save(); c.globalAlpha = env.ink.a; c.beginPath(); c.arc(x, y, 4.6*k, 0, 6.2832); c.fill(); c.restore(); };

  // A straight run of wire with its parts spread along it. out: the side (-1 left/up, 1 right/down) for labels
  const run = (list, vert, a, b, fixed, out)=>{
    const room = (b-a)/Math.max(1, list.length);
    const wire = (from,to)=>{ if(to - from > 1) vert ? penLine(c, fixed, from, fixed, to, env, r, lw) : penLine(c, from, fixed, to, fixed, env, r, lw); };
    let last = a;
    const put = list.map((p,i)=>{
      const q = Math.min(k, room*0.46/(PART_SIZE[p.kind][0] + (p.signs ? 20 : 4))), at = a + room*(i+.5), half = PART_SIZE[p.kind][0]*q;
      wire(last, at - half); last = at + half;
      return {p, q, at, half, high:PART_SIZE[p.kind][1]*q};
    });
    wire(last, b);
    for(const {p, q, at, half, high} of put){
      const cx = vert ? fixed : at, cy = vert ? at : fixed, w = width(p), shown = p.signs && p.signs !== "none";
      spotOf.set(p, {cx, cy, vert, out, half, high, q});
      vert ? box(cx-high, cy-half, cx+high, cy+half) : box(cx-half, cy-high, cx+half, cy+high);
      pen(p.ink, c=> drawPart(c, p, cx, cy, vert, q, env, r, lw, out));
      if(p.label){
        const gap = Math.max(high + 9, shown ? 33*q : 0);
        const lx = vert ? (out<0 ? cx - high - 10 - w : cx + high + 10) : cx - w/2, ly = vert ? cy + ls*0.3 : out<0 ? cy - gap : cy + gap + ls*0.7;
        pen(p.ink, c=> drawLabel(c, p.label, lx, ly, ls, env, r));
        box(lx, ly - ls*0.75, lx + w, ly + ls*0.25);
      }
      if(shown){
        const d = half + 12*q, v = 15*q, first = p.signs === "+-";
        if(vert){ sign(first, cx + out*v, cy-d, q); sign(!first, cx + out*v, cy+d, q); }
        else { sign(first, cx-d, cy + out*v, q); sign(!first, cx+d, cy + out*v, q); }
      }
    }
  };
  for(let b=0;b<bayN;b++){ run(M.top[b], false, X[b], X[b+1], y1, -1); run(M.bottom[b], false, X[b], X[b+1], y2, 1); }
  M.lines.forEach((v,i)=>{
    const stops = [y1, ...v.nodes.map(n=>rowY(M.rowOf[n])), y2];
    v.segs.forEach((seg,j)=> run(seg, true, stops[j], stops[j+1], X[i], i ? 1 : -1));
    v.nodes.forEach((n,j)=> dot(X[i], stops[j+1]));
    if(i && i < bayN){ dot(X[i], y1); dot(X[i], y2); }
  });
  M.across.forEach(h=> run(h.items, false, X[h.bay], X[h.bay+1], rowY(h.row), -1));
  if(M.ground){                                                    // on the first stretch of bottom wire with no parts
    const b = [Math.floor((bayN-1)/2), ...M.bottom.keys()].find(i=>!M.bottom[i].length), gx = b === undefined ? X[0] : (X[b]+X[b+1])/2;
    dot(gx, y2); penLine(c, gx, y2, gx, y2+20*k, env, r, lw);
    [18,11,4].forEach((h,i)=> penLine(c, gx-h*k, y2+(20+8*i)*k, gx+h*k, y2+(20+8*i)*k, env, r, lw));
  }

  // Currents through a part: a straight arrow beside it, on the side away from the label
  for(const cur of g.currents) if(cur.part){
    const s = spotOf.get(cur.part), v = -s.out*(s.high + 16*k), L = 32*k, m = cur.back ? -1 : 1, h = 10*k, w = eachRun(cur.label, ls, env);
    const P = (u,o)=> s.vert ? [s.cx+v+o, s.cy+u*m] : [s.cx+u*m, s.cy+v+o];
    pen(cur.ink, c=>{
      penLine(c, ...P(-L,0), ...P(L,0), env, r, lw); penLine(c, ...P(L,0), ...P(L-h,-h*.6), env, r, lw); penLine(c, ...P(L,0), ...P(L-h,h*.6), env, r, lw);
      const [tx,ty] = P(L,0), lx = s.vert ? (v<0 ? tx - w - 10 : tx + 10) : m>0 ? tx + 9 : tx - 9 - w, ly = (s.vert ? s.cy : ty) + ls*0.3;
      drawLabel(c, cur.label, lx, ly, ls, env, r);
      box(lx, ly-ls*.75, lx+w, ly+ls*.25);
    });
    box(...P(-L,-h), ...P(L,h));
  }
  // Loop currents
  for(const cur of g.currents) if(cur.loop){
    const l = cur.loop, a = X[l.bay], b = X[l.bay+1], t = l.above===null ? y1 : rowY(l.above), d = l.below===null ? y2 : rowY(l.below);
    const lw2 = eachRun(cur.label, ls, env), goal = Math.max(40*k, lw2/2 + 12); let best = null;
    for(let i=1;i<40;i++) for(let j=1;j<30;j++){
      const x = a + (b-a)*i/40, y = t + (d-t)*j/30; let R = Math.min(x-a, b-x, y-t, d-y);
      for(const q of boxes) R = Math.min(R, Math.hypot(Math.max(q[0]-x, 0, x-q[2]), Math.max(q[1]-y, 0, y-q[3])));
      R = Math.min(R - 11*k, goal);
      const off = Math.hypot(x-(a+b)/2, y-(t+d)/2);
      if(!best || R > best.R + .5 || (R > best.R - .5 && off < best.off)) best = {x, y, R, off};
    }
    if(best.R < 15){ env.warnings.push("There’s no room for the "+cur.label+" arrow. Try size large."); continue; }
    const {x:cx, y:cy, R} = best, m = cur.ccw ? -1 : 1, pts = [];
    for(let deg=138; deg<=438; deg+=8) pts.push([cx + m*R*Math.cos(deg*Math.PI/180), cy + R*Math.sin(deg*Math.PI/180)]);
    pen(cur.ink, c=>{
      penPath(c, pts, env, r, lw);
      const [ex,ey] = pts[pts.length-1], h = Math.max(8, 12*k);
      penLine(c, ex, ey, ex + m*h*0.75, ey - h*0.95, env, r, lw); penLine(c, ex, ey, ex + m*h*1.05, ey + h*0.5, env, r, lw);
      const s = Math.min(ls, R*1.1);
      drawLabel(c, cur.label, cx - eachRun(cur.label, s, env)/2, cy + s*0.3, s, env, r);
    });
  }
}

let lastWarnings = [];
function buildPages(st, scale){
  const env = makeEnv(st, scale);
  const pages = layout(env);
  lastWarnings = env.warnings;
  const r = rngFrom(st.seed);
  return pages.map((pg,i)=> drawPage(pg, i, env, r));
}

/* ---------- UI ---------- */
const $ = id=>document.getElementById(id);
const pagesEl = $("pages"), countEl = $("count"), statusEl = $("status"), pdfBtn = $("pdf");
let pageCount = 0;

function setStatus(msg){ statusEl.textContent = msg || ""; }

function buildFontTiles(){
  const box = $("fonts"); box.textContent = "";
  for(const f of (CUSTOM ? [CUSTOM, ...FONTS] : FONTS)){
    const b = document.createElement("button");
    b.type = "button"; b.className = "font-tile"; b.dataset.id = f.id;
    b.setAttribute("aria-pressed", String(state.font===f.id));
    b.setAttribute("aria-label", f.name);
    const s = document.createElement("span"); s.className = "s"; s.style.fontFamily = '"'+f.family+'", cursive'; s.textContent = "Hello";
    const n = document.createElement("span"); n.className = "n"; n.textContent = f.name;
    b.append(s,n);
    b.addEventListener("click", ()=>{ state.font = f.id; changed(true); syncPressed(); });
    box.append(b);
  }
  const up = document.createElement("button");
  up.type = "button"; up.className = "font-tile upload";
  up.innerHTML = '<span class="s" aria-hidden="true">+</span><span class="n">Upload font</span>';
  up.setAttribute("aria-label", CUSTOM ? "Upload a different font" : "Upload a font file");
  up.addEventListener("click", ()=>$("fontFile").click());
  box.append(up);
}
function syncCustom(){
  $("customRow").hidden = !CUSTOM;
  if(!CUSTOM) return;
  $("customName").textContent = CUSTOM.name;
  $("customCursive").checked = !!state.customCursive;
  $("customNote").textContent = CUSTOM.alts
    ? "Made with the Qalam font maker: " + CUSTOM.altCount + " extra letter samples found, so each letter picks one of your versions at random."
    : "";
}
function buildChips(boxId, map, key, withDot){
  const box = $(boxId); box.textContent = "";
  for(const k of Object.keys(map)){
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.dataset.k = k;
    b.setAttribute("aria-pressed", String(state[key]===k));
    if(withDot){ const d = document.createElement("span"); d.className = "dot"; d.style.background = map[k].c; if(map[k].pencil) d.style.background = "repeating-linear-gradient(45deg,#6b6c72 0 2px,#9a9ba1 2px 4px)"; b.append(d); }
    b.append(document.createTextNode(map[k].name));
    b.addEventListener("click", ()=>{ state[key] = k; changed(true); syncPressed(); });
    box.append(b);
  }
}
function syncPressed(){
  document.querySelectorAll("#fonts .font-tile").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.id===state.font)));
  document.querySelectorAll("#inks .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.ink)));
  document.querySelectorAll("#looks .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.look)));
  document.querySelectorAll("#headInks .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.headInk)));
  document.querySelectorAll("#headFonts .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.headFont)));
  document.querySelectorAll("#papers .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.paper)));
  document.querySelectorAll("#shadows .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===state.shadow)));
  $("shadowAmtRow").hidden = !SHADOWS[state.shadow] || state.shadow === "off";
}
const OUTS = {
  size: v=>v+"%",
  headSize: v=>v+"%",
  spacing: v=> (v>0?"+":"")+v,
  vari: v=> v<15 ? "Steady" : v<45 ? "Light" : v<75 ? "Natural" : "Messy",
  wear: v=> v<10 ? "Brand new" : v<40 ? "Light" : v<70 ? "Used" : "Worn",
  drift: v=> v<15 ? "Straight" : v<50 ? "Slight" : v<80 ? "Noticeable" : "Wavy",
  shadowAmt: v=> v<30 ? "Soft" : v<70 ? "Medium" : "Deep"
};
function bindInputs(){
  for(const k of ["heading","date","text"]){
    const el = $(k); el.value = state[k];
    el.addEventListener("input", ()=>{ state[k] = el.value; changed(); });
  }
  for(const k of Object.keys(OUTS)){
    const el = $(k), out = $(k+"Out"); el.value = state[k]; out.textContent = OUTS[k](+el.value);
    el.addEventListener("input", ()=>{ state[k] = +el.value; out.textContent = OUTS[k](state[k]); changed(); });
  }
  for(const k of ["mistakes"]){
    const el = $(k); el.checked = !!state[k];
    el.addEventListener("change", ()=>{ state[k] = el.checked; changed(true); });
  }
}

let timer = 0, token = 0;
// fast = a click (font, ink, paper…): redraw straight away. Typing waits a moment so every key doesn't redraw.
function changed(fast){ persist(); clearTimeout(timer); timer = setTimeout(render, fast ? 0 : 180); }

async function ensureFont(){
  const f = getFont();
  const sample = ((state.heading||"")+(state.date||"")+(state.text||"")).slice(0,3000) || "Hello";
  const hf = HEAD_FONTS[state.headFont] || HEAD_FONTS.cut;
  await Promise.all([f, hf].filter(x=>x.family).map(x=>document.fonts.load(fontCss(x, 40), sample+"0123456789").catch(()=>{})));
}

// The preview only needs as many pixels as the screen shows; downloads still use full quality.
function previewScale(){
  const cssW = Math.min(760, pagesEl.clientWidth || 760), dpr = window.devicePixelRatio || 1;
  return Math.round(Math.max(0.45, Math.min(1, cssW*dpr/W))*100)/100;
}
const yieldToBrowser = ()=> new Promise(res=>requestAnimationFrame(()=>setTimeout(res,0)));
let endEl = null;

function pageFigure(i){
  let fig = pagesEl.children[i];
  if(fig && fig.classList.contains("page")) return fig;
  fig = document.createElement("figure"); fig.className = "page";
  const cap = document.createElement("figcaption");
  const lab = document.createElement("span"); lab.textContent = "Page "+(i+1);
  const b = document.createElement("button"); b.type = "button"; b.className = "linkbtn"; b.textContent = "Save as image";
  b.addEventListener("click", ()=>savePng(i));
  cap.append(lab, b); fig.append(cap);
  pagesEl.insertBefore(fig, pagesEl.children[i] || null);
  return fig;
}

async function render(){
  const t = ++token;
  await ensureFont();
  if(t !== token) return;
  let env, pages;
  try{ env = makeEnv(state, previewScale()); pages = layout(env); lastWarnings = env.warnings; }
  catch(e){ setStatus("The preview couldn’t be drawn. Try a different handwriting style."); return; }
  const r = rngFrom(state.seed), n = pages.length;
  if(endEl) endEl.remove();
  // Draw page by page and show each one as soon as it's ready, so the first page updates
  // almost instantly even for long text. A newer change cancels the rest.
  for(let i=0; i<n; i++){
    let cv;
    try{ cv = drawPage(pages[i], i, env, r); }
    catch(e){ setStatus("The preview couldn’t be drawn. Try a different handwriting style."); return; }
    if(t !== token) return;
    cv.setAttribute("role","img"); cv.setAttribute("aria-label","Handwritten page "+(i+1)+" of "+n);
    const fig = pageFigure(i), old = fig.querySelector("canvas");
    if(old) old.replaceWith(cv); else fig.prepend(cv);
    if(i < n-1){ await yieldToBrowser(); if(t !== token) return; }
  }
  while(pagesEl.children.length > n) pagesEl.lastElementChild.remove();
  pageCount = n;
  countEl.textContent = n === 1 ? "1 page" : n+" pages";
  pdfBtn.textContent = pdfLabel();
  if(lastWarnings.length){ setStatus(lastWarnings.join(" ")); graphStatus = true; }
  else if(graphStatus){ setStatus(""); graphStatus = false; }
  if(n > 1){
    // a second download button under the last page, so nobody has to scroll back up
    endEl = document.createElement("div"); endEl.className = "pages-end";
    const b = document.createElement("button"); b.type = "button"; b.className = "btn primary"; b.dataset.pdf = "";
    b.textContent = "Download all "+n+" pages as one PDF";
    b.addEventListener("click", savePdf);
    endEl.append(b); pagesEl.append(endEl);
  }
}
function pdfLabel(){ return pageCount > 1 ? "Download all "+pageCount+" pages (PDF)" : "Download PDF"; }
let graphStatus = false;

function saveBlob(blob, filename){
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 30000);
}
function saveError(){ setStatus("The file couldn’t be saved. Try again."); }
async function savePng(i){
  setStatus("Preparing a high-quality image…");
  try{
    await ensureFont();
    const cv = buildPages(state, 1.6)[i];
    const blob = await new Promise(res=>cv.toBlob(res,"image/png"));
    saveBlob(blob, fileBase()+"-page-"+(i+1)+".png");
    setStatus("");
  }catch(e){ saveError(e); }
}
function fileBase(){
  const h = (state.heading||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,50);
  return h || "handwriting";
}
const nextFrame = ()=> new Promise(res=>setTimeout(res, 0));
async function savePdf(){
  if(!window.jspdf){ setStatus("The PDF tool didn’t load. Reload the page and try again."); return; }
  const btns = document.querySelectorAll("[data-pdf]");
  btns.forEach(b=>b.disabled = true); setStatus("Preparing your PDF…");
  try{
    await ensureFont();
    const pages = buildPages(state, 1.6);
    const doc = new window.jspdf.jsPDF({unit:"mm", format:"a4", compress:true});
    for(let i=0; i<pages.length; i++){
      if(pages.length > 1){ setStatus("Adding page "+(i+1)+" of "+pages.length+"…"); await nextFrame(); }
      if(i) doc.addPage();
      doc.addImage(pages[i].toDataURL("image/jpeg",0.9),"JPEG",0,0,210,297);
    }
    saveBlob(doc.output("blob"), fileBase()+".pdf");
    setStatus(pages.length > 1 ? "Saved all "+pages.length+" pages in one PDF." : "");
  }catch(e){ saveError(e); }
  finally{ btns.forEach(b=>b.disabled = false); }
}

/* ---------- Colour and heading buttons above the text box ---------- */
function replaceText(from, to, str, selFrom, selTo){
  const ta = $("text"); ta.focus(); ta.setSelectionRange(from, to);
  // execCommand keeps Ctrl+Z working; setRangeText is the fallback
  let ok = false;
  try{ ok = str ? document.execCommand("insertText", false, str) : document.execCommand("delete"); }catch(e){}
  if(!ok) ta.setRangeText(str, from, to, "end");
  ta.setSelectionRange(selFrom, selTo);
  lastCaret = selTo; state.text = ta.value; changed();
}
function inGraph(v, pos){
  const before = v.slice(0, pos).toLowerCase();
  return ["graph","circuit"].some(b=>before.lastIndexOf("["+b+"]") > before.lastIndexOf("[/"+b+"]"));
}
function toolMsg(t){ $("inkMsg").textContent = t || ""; }
function applyInk(key){
  const ta = $("text"), v = ta.value, open = "["+key+"]", close = "[/"+key+"]";
  let a = ta.selectionStart, b = ta.selectionEnd;
  if(lastCaret === null) a = b = v.length;                    // they haven't clicked into the text yet
  if(inGraph(v, a) || inGraph(v, b)){ toolMsg("Put the cursor outside the graph or circuit block to change colour."); return; }
  toolMsg("");
  if(a === b){ replaceText(a, b, open, a+open.length, a+open.length); return; }
  // Take out colours already inside the selection. Tags whose partner is outside it move to the edges.
  const opened = [], closers = [];
  const inner = v.slice(a, b).replace(INK_TAG, (tag, slash, k)=>{
    k = k.toLowerCase();
    if(!slash) opened.push(k);
    else { const at = opened.lastIndexOf(k); if(at >= 0) opened.splice(at, 1); else closers.push(tag); }
    return "";
  });
  const pre = closers.join("") + open + (/^\s*\[(graph|circuit)/i.test(inner) ? "\n" : "");
  const post = (/\[(\/(?:graph|circuit)|(?:graph|circuit)\s*:.*)\][^\S\n]*$/i.test(inner) ? "\n" : "") + close + opened.map(k=>"["+k+"]").join("");
  replaceText(a, b, pre + inner + post, a+pre.length, a+pre.length+inner.length);
}
function toggleHeading(){
  const ta = $("text"), v = ta.value, pos = lastCaret === null ? v.length : ta.selectionStart;
  if(inGraph(v, pos)){ toolMsg("Put the cursor outside the graph or circuit block to add a heading."); return; }
  toolMsg("");
  const from = v.lastIndexOf("\n", pos-1)+1, nl = v.indexOf("\n", pos), to = nl < 0 ? v.length : nl;
  const line = v.slice(from, to), m = /^\s*(##?)\s+/.exec(line);
  // plain -> heading -> smaller heading -> plain
  const next = !m ? "# "+line : m[1]==="#" ? "## "+line.slice(m[0].length) : line.slice(m[0].length);
  replaceText(from, to, next, from+next.length, from+next.length);
}
document.querySelectorAll("#inkBar button").forEach(b=>{
  b.addEventListener("mousedown", e=>e.preventDefault());     // keep the selection in the text box
  b.addEventListener("click", ()=> b.dataset.ink ? applyInk(b.dataset.ink) : toggleHeading());
});

/* ---------- Add a graph form ---------- */
let graphSize = "medium", lastCaret = null;
["click","keyup","select","input"].forEach(ev=>$("text").addEventListener(ev, ()=>{ lastCaret = $("text").selectionEnd; }));
document.querySelectorAll("#gSize .chip").forEach(b=>b.addEventListener("click", ()=>{
  graphSize = b.dataset.size;
  document.querySelectorAll("#gSize .chip").forEach(x=>x.setAttribute("aria-pressed", String(x===b)));
}));
$("gInsert").addEventListener("click", ()=>{
  const msg = $("gMsg"), num = v=> v.trim()==="" ? null : Number(v.replace(/[−–]/g,"-"));
  // A whole [graph] block pasted here works too: drop the wrapper and keep the lines inside
  const eqs = $("gEq").value.replace(/\[graph\s*:([^\]]*)\]/gi, (m,body)=>body.replace(/;/g,"\n"))
    .split("\n").map(t=>t.trim()).filter(t=>t && !/^\[\/?graph\]$/i.test(t));
  const pasted = window.QalamGraph.parseBlock(eqs);   // ranges and size written in the box win over the form
  const pts = $("gPts").value.trim();
  const x0 = num($("gX0").value), x1 = num($("gX1").value), y0 = num($("gY0").value), y1 = num($("gY1").value);
  if(!eqs.length && !pts){ msg.textContent = "Add at least one equation or point."; return; }
  for(const [a,b,name] of [[x0,x1,"x"],[y0,y1,"y"]]){
    if((a===null) !== (b===null)){ msg.textContent = "Fill in both "+name+" values, or leave both empty."; return; }
    if(a!==null && (!Number.isFinite(a) || !Number.isFinite(b) || a===b)){ msg.textContent = "The "+name+" range needs two different numbers."; return; }
  }
  const lines = eqs.slice();
  if(pts) lines.push(pts);
  if(x0!==null && !pasted.xr) lines.push("x from "+Math.min(x0,x1)+" to "+Math.max(x0,x1));
  if(y0!==null && !pasted.yr) lines.push("y from "+Math.min(y0,y1)+" to "+Math.max(y0,y1));
  if(graphSize !== "medium" && !eqs.some(t=>/^size\b/i.test(t))) lines.push("size "+graphSize);
  const check = window.QalamGraph.parseBlock(lines);
  if(check.errors.length){ msg.textContent = check.errors[0]; return; }
  msg.textContent = "";
  insertBlock("[graph]\n" + lines.join("\n") + "\n[/graph]");
  $("gEq").value = ""; $("gPts").value = "";
});
function insertBlock(block){
  const ta = $("text"), v = ta.value;
  const at = lastCaret === null ? v.length : Math.min(lastCaret, v.length);   // end of text unless they clicked into it
  let start = v.slice(0, at), end = v.slice(at);
  // keep the block on its own lines: finish the current line first
  const nl = end.indexOf("\n");
  if(start && !start.endsWith("\n") && nl !== -1 && nl > 0){ start += end.slice(0, nl); end = end.slice(nl); }
  else if(start && !start.endsWith("\n") && nl === -1){ start += end; end = ""; }
  const before = start && !start.endsWith("\n") ? "\n" : "";
  const after = end.startsWith("\n") ? "" : "\n";
  ta.value = start + before + block + after + end;
  state.text = ta.value; changed(true);
  const pos = (start + before + block).length;
  ta.focus(); ta.setSelectionRange(pos, pos); lastCaret = pos;
}

/* ---------- Add a circuit form ---------- */
let circuitSize = "medium";
document.querySelectorAll("#cSize .chip").forEach(b=>b.addEventListener("click", ()=>{
  circuitSize = b.dataset.size;
  document.querySelectorAll("#cSize .chip").forEach(x=>x.setAttribute("aria-pressed", String(x===b)));
}));
$("cAdd").addEventListener("click", ()=>{
  // "Add part" writes the part into the list below, joining parts that share a side
  const side = $("cSide").value, name = $("cName").value.replace(/,/g," ").trim(), val = $("cVal").value.replace(/,/g," ").trim();
  const part = ($("cPart").value + " " + name + (val ? (name ? " = " : " ") + val : "")).trim();
  const lines = $("cList").value.split("\n").filter(t=>t.trim()), at = lines.findIndex(t=>new RegExp("^\\s*"+side+"\\s*:","i").test(t));
  if(at >= 0) lines[at] = lines[at].trim().replace(/,$/,"") + ", " + part; else lines.push(side + ": " + part);
  $("cList").value = lines.join("\n"); $("cName").value = ""; $("cVal").value = ""; $("cMsg").textContent = "";
});
$("cExample").addEventListener("click", ()=>{
  $("cList").value = "left: battery V1 = 3 V\ntop: resistor R1 = 1 kΩ +-, battery V2 = 0.8 V\nright: battery V3 = 2 V";
  $("cCur").value = "I"; $("cDir").value = "clockwise"; $("cMsg").textContent = "";
});
$("cExample2").addEventListener("click", ()=>{
  $("cList").value = "left: resistor R2 = 1 kΩ\ntop: resistor R1 = 200 Ω, node A, battery V1 = 8 V, node B, resistor R5 = 440 Ω\nmiddle 1 (A to bottom): resistor R3 = 330 Ω\nmiddle 2 (B to bottom): resistor R4 = 1.2 kΩ\nright: resistor R6 = 600 Ω\npolarity: V1 + on right\ncurrent: I1 clockwise in left loop, I2 clockwise in centre loop, I3 clockwise in right loop";
  $("cCur").value = ""; $("cMsg").textContent = "";
});
$("cInsert").addEventListener("click", ()=>{
  const msg = $("cMsg"), cur = $("cCur").value.trim();
  const lines = $("cList").value.split("\n").map(t=>t.trim()).filter(t=>t && !/^\[\/?circuit\]$/i.test(t));
  if(!lines.length){ msg.textContent = "Add at least one part first."; return; }
  if(cur && !lines.some(t=>/^current\b/i.test(t))) lines.push("current: "+cur+" "+$("cDir").value);
  if(circuitSize !== "medium" && !lines.some(t=>/^size\b/i.test(t))) lines.push("size "+circuitSize);
  const check = window.QalamCircuit.parseBlock(lines);
  if(check.errors.length){ msg.textContent = check.errors[0]; return; }
  msg.textContent = "";
  insertBlock("[circuit]\n" + lines.join("\n") + "\n[/circuit]");
  $("cList").value = ""; $("cCur").value = "";
});

$("shuffle").addEventListener("click", ()=>{ state.seed = Math.floor(Math.random()*2147483647); changed(true); });
pdfBtn.addEventListener("click", savePdf);

buildFontTiles();
buildChips("inks", INKS, "ink", true);
buildChips("looks", LOOKS, "look", false);
buildChips("headInks", INKS, "headInk", true);
buildChips("headFonts", HEAD_FONTS, "headFont", false);
document.querySelectorAll("#headFonts .chip").forEach(b=>{ const f = HEAD_FONTS[b.dataset.k]; if(f.family){ b.style.fontFamily = '"'+f.family+'", cursive'; b.style.fontWeight = f.weight || 400; b.style.fontSize = "17px"; } });
buildChips("papers", PAPERS, "paper", false);
buildChips("shadows", SHADOWS, "shadow", false);
syncPressed();
bindInputs();
$("fontFile").addEventListener("change", async e=>{
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  if(!f) return;
  if(f.size > 15*1024*1024){ setStatus("That font file is over 15 MB. Choose a smaller one."); return; }
  setStatus("Loading your font…");
  const buf = await f.arrayBuffer(), name = f.name.replace(/\.[^.]+$/, "");
  if(!(await loadCustom(buf, name))) return;
  storeCustom(buf, name);
  state.font = "custom";
  setStatus(""); buildFontTiles(); syncCustom(); changed();
});
$("customRemove").addEventListener("click", ()=>{
  if(customFace) document.fonts.delete(customFace);
  CUSTOM = null; customFace = null;
  try{ localStorage.removeItem(FONT_KEY); }catch(e){}
  if(state.font === "custom") state.font = DEFAULTS.font;
  buildFontTiles(); syncCustom(); changed();
});
$("customCursive").addEventListener("change", e=>{
  state.customCursive = e.target.checked;
  if(CUSTOM) CUSTOM.cursive = state.customCursive;
  changed();
});
restoreCustom()
  .then(()=>{ buildFontTiles(); syncCustom(); return document.fonts && document.fonts.ready; })
  .then(render);

})();
