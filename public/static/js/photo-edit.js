/* Edit a photo: box words in a photo of a page, clear them and write new ones. Runs entirely in the browser. */
(function(){
"use strict";
const {FONTS, readAlts} = window.QalamFonts, {erase, strokeWidth} = window.QalamErase;
const FONT_KEY = "qalam-font-v1", MAX_SIDE = 3000;       // FONT_KEY must match converter.js
const $ = id=>document.getElementById(id);
const photo = $("photo"), over = $("over"), stage = $("stage"), statusEl = $("status");
const mk = (w,h)=>{ const c = document.createElement("canvas"); c.width = Math.max(1,Math.round(w)); c.height = Math.max(1,Math.round(h)); return c; };
const clamp = (v,a,b)=> v<a ? a : v>b ? b : v;
function rngFrom(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

// ink as "how much paper light gets through", so new writing picks up the photo's shadows
const INKS = {match:{name:"Match the photo"}, blue:{name:"Blue", t:[.15,.26,.66]}, black:{name:"Black", t:[.15,.15,.18]}, red:{name:"Red", t:[.76,.17,.15]}, pencil:{name:"Pencil", t:[.46,.46,.48]}};
let CUSTOM = null, original = null, clean = null, edits = [], history = [], current = null, mode = "box", zoom = 1, seq = 0, saved = true, fileName = "page", lastInk = null;
const last = {font:"caveat", ink:"match", size:100, gap:0, weight:0, slant:0, soft:2};

function setStatus(t, bad){ statusEl.textContent = t || ""; statusEl.style.color = bad ? "var(--bad)" : ""; }
const fontOf = id=> id==="custom" && CUSTOM ? CUSTOM : FONTS.find(f=>f.id===id) || FONTS[0];

/* ---------- Fonts ---------- */
async function loadCustom(){
  try{
    const s = JSON.parse(localStorage.getItem(FONT_KEY) || "null"); if(!s || !s.data) return;
    const b = atob(s.data), u = new Uint8Array(b.length); for(let i=0;i<b.length;i++) u[i] = b.charCodeAt(i);
    const face = new FontFace("QalamUserPhoto", u.buffer.slice(0)); await face.load(); document.fonts.add(face);
    const m = mk(1,1).getContext("2d"); m.font = '1000px "QalamUserPhoto"';
    const x = (m.measureText("x").actualBoundingBoxAscent||0)/1000;
    CUSTOM = {id:"custom", family:"QalamUserPhoto", name:s.name || "Your font", x: x>.1 && x<1.5 ? x : .45, alts: readAlts(u.buffer).alts};
    last.font = "custom";
  }catch(e){}
}
function buildFonts(){
  const box = $("fonts"); box.textContent = "";
  for(const f of (CUSTOM ? [CUSTOM] : []).concat(FONTS)){
    const b = document.createElement("button"); b.type = "button"; b.className = "font-tile"; b.dataset.k = f.id; b.setAttribute("aria-label", f.name);
    const s = document.createElement("span"); s.className = "s"; s.style.fontFamily = '"'+f.family+'", cursive'; s.textContent = "Hello";
    const n = document.createElement("span"); n.className = "n"; n.textContent = f.name;
    b.append(s,n); b.addEventListener("click", ()=>set("font", f.id)); box.append(b);
  }
  const ib = $("inks");
  for(const k of Object.keys(INKS)){
    const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.dataset.k = k;
    if(INKS[k].t){ const d = document.createElement("span"); d.className = "dot"; d.style.background = "rgb("+INKS[k].t.map(v=>Math.round(v*240)).join(",")+")"; b.append(d); }
    b.append(INKS[k].name); b.addEventListener("click", ()=>set("ink", k)); ib.append(b);
  }
}

/* ---------- Writing ---------- */
const stems = {};
function fontStem(f){           // pen thickness of a font, as a fraction of its size
  if(stems[f.id]) return stems[f.id];
  const c = mk(700,200), g = c.getContext("2d", {willReadFrequently:true}); g.font = '100px "'+f.family+'"'; g.fillText("handwriting", 20, 130);
  const p = g.getImageData(0,0,700,200).data, m = new Uint8Array(140000); for(let i=0;i<m.length;i++) m[i] = p[i*4+3] > 110 ? 1 : 0;
  return stems[f.id] = strokeWidth(m,700,200)/100 || .06;
}
function inkOf(e){ return e.ink === "match" ? (e.found.colour || lastInk || INKS.blue.t) : INKS[e.ink].t; }
function drawWords(e){
  // -> {canvas, x, y}: the new words on their own layer, plus their outline for clicking
  const f = fontOf(e.font), size = e.xHeight/f.x*e.size/100, r = rngFrom(e.seed), cf = f.cursive ? .35 : 1;
  const m = mk(1,1).getContext("2d"); m.font = size+'px "'+f.family+'"';
  const gap = e.gap/100*size; let text = "";
  for(const ch of e.text){ const a = f.alts && f.alts[ch]; text += a ? a[Math.floor(r()*a.length)] : ch; }
  const chars = [...text], pos = []; let x = 0;
  chars.forEach((ch,i)=>{ pos.push(x); x = m.measureText(chars.slice(0,i+1).join("")).width + gap*(i+1); });
  // like a person writing in a small space: squeeze a little when the words are wider than the gap
  const q = e.found.colour && e.patch ? clamp(e.box.w*.97/Math.max(1,x), .8, 1) : 1; x *= q; pos.forEach((v,i)=>{ pos[i] = v*q; });
  const w = Math.max(x, size*.3), pad = size*1.1, cv = mk(w+pad*2, size*3), g = cv.getContext("2d"), by = size*1.7;
  const t = inkOf(e), col = "rgb("+t.map(v=>Math.round(clamp(v,0,1)*255)).join(",")+")";
  const want = e.found.stroke || size*fontStem(f), extra = Math.max(0, (want - size*fontStem(f))*.9 + e.weight*size*.006);
  const thin = Math.max(0, -((want - size*fontStem(f))*.9 + e.weight*size*.006));
  g.font = size+'px "'+f.family+'"'; g.fillStyle = g.strokeStyle = col; g.lineJoin = g.lineCap = "round"; g.lineWidth = extra;
  let dy = 0;
  chars.forEach((ch,i)=>{
    if(ch === " ") return;
    dy = dy*.55 + (r()-.5)*size*.045*cf;
    g.save(); g.translate(pad+pos[i], by+dy); g.rotate((r()-.5)*.05*cf); g.transform(1,0,-Math.tan(e.slant*Math.PI/180),1,0,0);
    const s = 1+(r()-.5)*.06*cf; g.scale(s*q,s); g.globalAlpha = 1-r()*.06;
    g.fillText(ch,0,0); if(extra > .15) g.strokeText(ch,0,0);
    if(thin > .15){ g.globalCompositeOperation = "destination-out"; g.globalAlpha = .55; g.lineWidth = thin; g.strokeText(ch,0,0); }
    g.restore(); g.lineWidth = extra;
  });
  // uneven ink, then a touch of blur so it isn't sharper than the photo
  g.globalCompositeOperation = "destination-out";
  for(let i=0, n=w*size/90; i<n; i++){ g.globalAlpha = r()*.1; const q = 1+r()*size*.05; g.fillRect(r()*cv.width, r()*cv.height, q, q); }
  let out = cv; const blur = e.soft*.3*Math.max(1, original.width/1600);
  if(blur > .1){ out = mk(cv.width, cv.height); const o = out.getContext("2d"); o.filter = "blur("+blur.toFixed(2)+"px)"; o.drawImage(cv,0,0); }
  return {canvas:out, pad, by, w, size};
}
const angle = e=> Math.atan(e.slope) + e.tilt*Math.PI/180;
function layer(e){ if(!e.text.trim()) return null; const key = [e.text,e.font,e.ink,e.size,e.gap,e.weight,e.slant,e.soft,e.seed,inkOf(e)].join("|"); if(e.key !== key){ e.key = key; e.layer = drawWords(e); } return e.layer; }
function corners(e, grow){      // outline of the new words on the photo
  const l = layer(e); if(!l) return null;
  const a = angle(e), c = Math.cos(a), s = Math.sin(a), g = grow||0, x0 = -g, x1 = l.w+g, y0 = -l.size*.72-g, y1 = l.size*.25+g;
  return [[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>[e.x+x*c-y*s, e.y+x*s+y*c]);
}

/* ---------- Drawing the photo ---------- */
function rebuildClean(){
  const g = clean.getContext("2d", {willReadFrequently:true}); g.globalCompositeOperation = "copy"; g.drawImage(original,0,0); g.globalCompositeOperation = "source-over";
  for(const e of edits) if(e.patch && e.wipe) g.drawImage(e.patch, e.px, e.py);
}
function paint(){
  const g = photo.getContext("2d"); g.setTransform(1,0,0,1,0,0); g.globalCompositeOperation = "source-over"; g.drawImage(clean,0,0);
  g.globalCompositeOperation = "multiply";
  for(const e of edits){ const l = layer(e); if(!l) continue; g.save(); g.translate(e.x,e.y); g.rotate(angle(e)); g.drawImage(l.canvas, -l.pad, -l.by); g.restore(); }
  g.globalCompositeOperation = "source-over";
  outline();
}
let queued = false;
function repaint(){ if(queued) return; queued = true; requestAnimationFrame(()=>{ queued = false; if(original) paint(); }); }
let drag = null;
function outline(){
  const g = over.getContext("2d"), k = over.width/Math.max(1, over.clientWidth || over.width);
  g.clearRect(0,0,over.width,over.height); g.lineWidth = 1.6*k; g.strokeStyle = "#2f55e6"; g.setLineDash([6*k,4*k]);
  if(drag && drag.kind === "box"){ const b = rect(drag); g.fillStyle = "rgba(47,85,230,.12)"; g.fillRect(b.x,b.y,b.w,b.h); g.strokeRect(b.x,b.y,b.w,b.h); }
  else if(drag && drag.kind === "brush"){ g.setLineDash([]); g.strokeStyle = "rgba(47,85,230,.35)"; g.lineCap = g.lineJoin = "round"; g.lineWidth = drag.size; g.beginPath(); drag.pts.forEach((p,i)=> i ? g.lineTo(...p) : g.moveTo(...p)); if(drag.pts.length===1) g.lineTo(drag.pts[0][0]+.1, drag.pts[0][1]); g.stroke(); }
  else if(current){
    const c = corners(current, 4*k);
    if(c){ g.beginPath(); c.forEach((p,i)=> i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.stroke(); }
    else if(current.box) g.strokeRect(current.box.x, current.box.y, current.box.w, current.box.h);
  }
}
const rect = d=>({x:Math.min(d.x0,d.x1), y:Math.min(d.y0,d.y1), w:Math.abs(d.x1-d.x0), h:Math.abs(d.y1-d.y0)});

/* ---------- Edits ---------- */
function remember(){ history.push(edits.map(e=>Object.assign({}, e))); if(history.length > 60) history.shift(); $("undo").disabled = false; saved = false; }
function area(b, mx, my){      // the part of the photo the eraser looks at: the box and its surroundings
  const x = Math.max(0, Math.floor(b.x-mx)), y = Math.max(0, Math.floor(b.y-my));
  return {x, y, w:Math.min(original.width, Math.ceil(b.x+b.w+mx))-x, h:Math.min(original.height, Math.ceil(b.y+b.h+my))-y};
}
function patchCanvas(res, a){ const c = mk(a.w,a.h); c.getContext("2d").putImageData(new ImageData(res.patch, a.w, a.h),0,0); return c; }
function addBox(b){
  // text already added here? then edit that instead of stacking another copy
  const again = edits.find(e=>{ const c = corners(e); if(!c) return false; const cx = (c[0][0]+c[2][0])/2, cy = (c[0][1]+c[2][1])/2; return cx>b.x && cx<b.x+b.w && cy>b.y && cy<b.y+b.h; });
  if(again){ choose(again); setStatus("You’ve already written here. Change the words on the left, or drag them to move them."); return; }
  const a = area(b, Math.max(b.w*.5, 260), Math.max(b.h*.7, 70));
  const res = erase(clean.getContext("2d").getImageData(a.x,a.y,a.w,a.h).data, a.w, a.h, {x:Math.round(b.x-a.x), y:Math.round(b.y-a.y), w:Math.round(b.w), h:Math.round(b.h)});
  remember();
  const ink = res.ink, prev = edits.filter(e=>e.xHeight).pop();
  const xh = ink.found ? clamp(ink.xHeight, b.h*.14, b.h*.9) : Math.min(prev ? prev.xHeight : 1e9, b.h*.36);
  // rows are measured down the middle of the box; move to its left edge along the slope
  const base = ink.found ? ink.baseline : res.rule !== null ? res.rule - xh*.08 : b.y-a.y+b.h*.72;
  if(ink.colour) lastInk = ink.colour;
  const e = Object.assign({}, last, {id:++seq, box:b, patch: res.count && ink.found ? patchCanvas(res,a) : null, px:a.x, py:a.y, wipe:true, text:"", found:{colour:ink.colour, stroke:ink.found ? ink.stroke : prev ? prev.found.stroke : 0},
    xHeight:xh, slope:res.slope, tilt:0, x:b.x+Math.min(6,b.w*.03), y:a.y+base-res.slope*b.w/2, seed:Math.floor(Math.random()*1e9)});
  edits.push(e); rebuildClean(); choose(e);
  setStatus(ink.found ? "Erased. Type the new words, or leave it empty to keep the space blank." : "No writing found there, so this adds words to the empty space.");
  if(narrow()) $("panel").scrollIntoView({block:"start"});       // on phones the tools sit above the photo
  $("words").focus({preventScroll:true});
}
const narrow = ()=> matchMedia("(max-width: 900px)").matches;
function done(){ choose(null); setStatus(""); if(narrow()) $("bar").scrollIntoView({block:"start"}); }
$("done").addEventListener("click", done);
function addBrush(d){
  const r = d.size/2, xs = d.pts.map(p=>p[0]), ys = d.pts.map(p=>p[1]);
  const b = {x:Math.min(...xs)-r, y:Math.min(...ys)-r}; b.w = Math.max(...xs)+r-b.x; b.h = Math.max(...ys)+r-b.y;
  const a = area(b, 260, 70), m = mk(a.w,a.h), g = m.getContext("2d"); g.lineCap = g.lineJoin = "round"; g.lineWidth = d.size; g.translate(-a.x,-a.y); g.beginPath();
  d.pts.forEach((p,i)=> i ? g.lineTo(...p) : g.moveTo(...p)); if(d.pts.length===1) g.lineTo(d.pts[0][0]+.1, d.pts[0][1]); g.stroke();
  const p = g.getImageData(0,0,a.w,a.h).data, mask = new Uint8Array(a.w*a.h); for(let i=0;i<mask.length;i++) mask[i] = p[i*4+3] > 100 ? 1 : 0;
  const res = erase(clean.getContext("2d").getImageData(a.x,a.y,a.w,a.h).data, a.w, a.h, {x:Math.round(b.x-a.x), y:Math.round(b.y-a.y), w:Math.round(b.w), h:Math.round(b.h)}, mask);
  remember(); edits.push({id:++seq, brush:true, patch:patchCanvas(res,a), px:a.x, py:a.y, wipe:true, text:""}); rebuildClean(); setStatus(""); repaint();
}
const SLIDERS = {size:v=>v+"%", gap:v=>(v>0?"+":"")+v, weight:v=> v<0 ? "Thinner" : v>0 ? "Thicker" : "Matched", slant:v=>v+"°", tilt:v=>v+"°", soft:v=> v ? String(v) : "Sharp"};
function choose(e){ current = e; $("panel").hidden = !e; if(e) sync(); repaint(); }
function sync(){
  const e = current; if($("words").value !== e.text) $("words").value = e.text;
  for(const k in SLIDERS){ $(k).value = e[k]; $(k+"Out").textContent = SLIDERS[k](e[k]); }
  $("wipe").checked = e.wipe; $("wipe").disabled = !e.patch;
  document.querySelectorAll("#fonts .font-tile").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===e.font)));
  document.querySelectorAll("#inks .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.k===e.ink)));
}
async function set(k, v){
  if(!current) return; remember(); const e = current; e[k] = v; if(k in last) last[k] = v; sync();
  if(k === "font") await loadFont(e);
  if(k === "wipe") rebuildClean();
  repaint();
}
async function loadFont(e){ try{ await document.fonts.load('40px "'+fontOf(e.font).family+'"', e.text+"handwriting"); }catch(x){} e.key = null; }

let touched = null;                       // one undo step per slider drag or stretch of typing
for(const k in SLIDERS){
  $(k).addEventListener("input", ()=>{ if(!current) return; if(touched !== k+current.id){ remember(); touched = k+current.id; } current[k] = +$(k).value; if(k in last) last[k] = current[k]; $(k+"Out").textContent = SLIDERS[k](current[k]); repaint(); });
  $(k).addEventListener("change", ()=>{ touched = null; });
}
$("words").addEventListener("input", async ()=>{ const e = current; if(!e) return; if(touched !== "words"+e.id){ remember(); touched = "words"+e.id; } e.text = $("words").value; await loadFont(e); repaint();
  const l = layer(e); if(l && e.found.colour && e.patch) setStatus(l.w > e.box.w*1.02 ? "These words are wider than the gap. Make them smaller, or move them." : ""); });
$("words").addEventListener("change", ()=>{ touched = null; });
$("words").addEventListener("keydown", e=>{ if(e.key === "Enter"){ e.preventDefault(); done(); } });
$("wipe").addEventListener("change", ()=>set("wipe", $("wipe").checked));
$("vary").addEventListener("click", ()=>set("seed", Math.floor(Math.random()*1e9)));
$("remove").addEventListener("click", ()=>{ if(!current) return; remember(); edits = edits.filter(e=>e !== current); choose(null); rebuildClean(); setStatus(""); repaint(); });
$("undo").addEventListener("click", undo);
function undo(){ if(!history.length) return; edits = history.pop(); $("undo").disabled = !history.length; touched = null; const id = current && current.id; choose(edits.find(e=>e.id===id) || null); rebuildClean(); setStatus(""); repaint(); }
document.addEventListener("keydown", e=>{ if((e.ctrlKey||e.metaKey) && !e.shiftKey && e.key.toLowerCase()==="z" && original && e.target.id !== "words"){ e.preventDefault(); undo(); } });

/* ---------- Pointer ---------- */
function point(ev){ const b = over.getBoundingClientRect(); return [clamp((ev.clientX-b.left)/b.width,0,1)*over.width, clamp((ev.clientY-b.top)/b.height,0,1)*over.height]; }
function hit(p){
  return edits.slice().reverse().find(e=>{ const c = corners(e); if(!c) return false; return c.every((a,i)=>{ const b = c[(i+1)%4]; return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]) >= 0; }); });
}
over.addEventListener("pointerdown", ev=>{
  if(ev.button || (drag && ev.pointerId !== drag.id)){ drag = null; outline(); return; }      // a second finger means zooming
  const p = point(ev); over.setPointerCapture(ev.pointerId);
  if(mode === "brush"){ drag = {kind:"brush", id:ev.pointerId, pts:[p], size:+$("brush").value*original.width/1000}; choose(null); outline(); return; }
  const e = hit(p);
  // only the selected words can be dragged, so a box can still start on top of others
  if(e && e === current) drag = {kind:"move", id:ev.pointerId, e, p, x:e.x, y:e.y, moved:false};
  else drag = {kind:"box", id:ev.pointerId, x0:p[0], y0:p[1], x1:p[0], y1:p[1]};
});
over.addEventListener("pointermove", ev=>{
  const p = point(ev);
  if(!drag){ if(mode === "box" && original) over.style.cursor = (e=>!e ? "crosshair" : e===current ? "move" : "pointer")(hit(p)); return; }
  if(ev.pointerId !== drag.id) return;
  if(drag.kind === "brush"){ drag.pts.push(p); outline(); }
  else if(drag.kind === "box"){ drag.x1 = p[0]; drag.y1 = p[1]; outline(); }
  else { const dx = p[0]-drag.p[0], dy = p[1]-drag.p[1]; if(!drag.moved && Math.hypot(dx,dy) < 4*over.width/over.clientWidth) return; if(!drag.moved){ remember(); drag.moved = true; } drag.e.x = drag.x+dx; drag.e.y = drag.y+dy; repaint(); }
});
over.addEventListener("pointercancel", ()=>{ drag = null; outline(); });
over.addEventListener("pointerup", ev=>{
  const d = drag; if(!d || ev.pointerId !== d.id) return; drag = null;
  if(d.kind === "move"){ if(!d.moved) $("words").focus({preventScroll:true}); return; }
  if(d.kind === "brush"){ setStatus("Erasing…"); setTimeout(()=>addBrush(d), 20); return; }
  const b = rect(d), min = 10*over.width/over.clientWidth;
  if(b.w < min || b.h < min){ const e = hit([d.x0,d.y0]); choose(e || null); setStatus(e ? "Change the words on the left, or drag them to move them." : ""); return; }
  setStatus("Erasing…"); setTimeout(()=>{ try{ addBox(b); }catch(e){ setStatus("That part couldn’t be erased. Try a slightly different box.", true); outline(); } }, 20);
});

/* ---------- Photo in and out ---------- */
function setMode(m){
  mode = m; document.querySelectorAll("#modes .chip").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.mode===m))); $("brushRow").hidden = m !== "brush";
  $("modeHint").textContent = m === "brush" ? "Paint over leftover marks to clean them up." : "Drag a box around a word or one line. Click words you’ve added to change them, then drag to move them.";
  over.style.cursor = "crosshair";
}
document.querySelectorAll("#modes .chip").forEach(b=>b.addEventListener("click", ()=>setMode(b.dataset.mode)));
$("brush").addEventListener("input", ()=>{ $("brushOut").textContent = $("brush").value; }); $("brushOut").textContent = $("brush").value;

function fit(){ if(!original) return; const w = Math.max(200, $("scroll").clientWidth)*zoom; stage.style.width = w+"px"; stage.style.height = w*original.height/original.width+"px"; outline(); }
function zoomBy(f){ const s = $("scroll"), cx = (s.scrollLeft+s.clientWidth/2)/zoom, cy = (s.scrollTop+s.clientHeight/2)/zoom; zoom = clamp(zoom*f, .5, 5); fit(); s.scrollLeft = cx*zoom-s.clientWidth/2; s.scrollTop = cy*zoom-s.clientHeight/2; }
$("zoomIn").addEventListener("click", ()=>zoomBy(1.4)); $("zoomOut").addEventListener("click", ()=>zoomBy(1/1.4));
window.addEventListener("resize", fit);

async function open(file){
  if(!file) return;
  if(!saved && edits.length && !window.confirm("Open a new photo? Your edits to this one will be lost.")) return;
  setStatus("Opening your photo…");
  let bmp;
  try{ bmp = await createImageBitmap(file, {imageOrientation:"from-image"}); }
  catch(e){ setStatus(/hei[cf]/i.test(file.type+file.name) ? "This browser can’t open HEIC photos. Save it as a JPG first, or open this page in Safari." : "That file isn’t a photo this browser can open. Use a JPG or PNG.", true); return; }
  const s = Math.min(1, MAX_SIDE/Math.max(bmp.width,bmp.height)), w = Math.round(bmp.width*s), h = Math.round(bmp.height*s);
  original = mk(w,h); const g = original.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0,0,w,h); g.imageSmoothingQuality = "high"; g.drawImage(bmp,0,0,w,h);
  clean = mk(w,h); photo.width = over.width = w; photo.height = over.height = h;
  edits = []; history = []; current = null; zoom = 1; saved = true; lastInk = null; $("undo").disabled = true;
  fileName = (file.name || "page").replace(/\.[^.]+$/,"").replace(/[^\w -]+/g,"") || "page";
  $("drop").hidden = true; $("scroll").hidden = $("bar").hidden = $("tools").hidden = false; $("panel").hidden = true; $("choose").textContent = "Choose another photo";
  setMode("box"); fit(); rebuildClean(); paint(); setStatus("Drag a box around the words you want to change.");
}
$("choose").addEventListener("click", ()=>$("file").click()); $("drop").addEventListener("click", ()=>$("file").click());
$("file").addEventListener("change", ()=>{ const f = $("file").files[0]; $("file").value = ""; open(f); });
const desk = document.querySelector(".desk");
["dragover","dragenter"].forEach(n=>desk.addEventListener(n, e=>{ e.preventDefault(); $("drop").classList.add("over"); }));
["dragleave","drop"].forEach(n=>desk.addEventListener(n, ()=>$("drop").classList.remove("over")));
desk.addEventListener("drop", e=>{ e.preventDefault(); open(e.dataTransfer.files[0]); });

const cmp = $("compare"), show = on=>{ if(!original) return; if(on){ photo.getContext("2d").drawImage(original,0,0); over.style.visibility = "hidden"; } else { over.style.visibility = ""; paint(); } };
cmp.addEventListener("pointerdown", ()=>show(true)); ["pointerup","pointerleave","pointercancel"].forEach(n=>cmp.addEventListener(n, ()=>show(false)));
cmp.addEventListener("keydown", e=>{ if(e.key===" "||e.key==="Enter"){ e.preventDefault(); show(true); } }); cmp.addEventListener("keyup", ()=>show(false));

function save(blob, name){ const u = URL.createObjectURL(blob), a = document.createElement("a"); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u), 4000); saved = true; }
$("saveImg").addEventListener("click", ()=>{ paint(); photo.toBlob(b=> b ? save(b, fileName+"-edited.jpg") : setStatus("The photo couldn’t be saved. Try again.", true), "image/jpeg", .94); });
$("savePdf").addEventListener("click", ()=>{
  if(!window.jspdf){ setStatus("The PDF tool didn’t load. Reload the page and try again.", true); return; }
  paint(); const wide = photo.width > photo.height, W = wide ? 297 : 210, H = wide ? 210 : 297, k = Math.min(W/photo.width, H/photo.height), w = photo.width*k, h = photo.height*k;
  const doc = new window.jspdf.jsPDF({unit:"mm", format:"a4", orientation:wide ? "landscape" : "portrait", compress:true});
  doc.addImage(photo.toDataURL("image/jpeg",.92), "JPEG", (W-w)/2, (H-h)/2, w, h); save(doc.output("blob"), fileName+"-edited.pdf");
});
window.addEventListener("beforeunload", e=>{ if(!saved && edits.length) e.preventDefault(); });

loadCustom().then(buildFonts);
})();
