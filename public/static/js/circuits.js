/*
 * Qalam circuits: reads [circuit] blocks into a description of a loop of components.
 * Pure text handling, no drawing. The converter draws the result in handwriting style.
 *
 *   [circuit]
 *   left: battery V1 = 3 V
 *   top: resistor R1 = 1 kΩ +-, battery V2 = 0.8 V
 *   right: battery V3 = 2 V
 *   current: I clockwise
 *   [/circuit]
 *
 * Sides: left, right, top, bottom, and middle (a branch down the centre, making two loops).
 * Parts read left to right, or top to bottom. "+-" shows signs in that order and "-+" swaps them
 * (this also turns a battery or diode round). "voltmeter V across R1" connects in parallel.
 *
 * Several loops: name the junctions with "node", then say which ones each branch joins.
 *
 *   top: resistor R1 = 200 Ω, node A, battery V1 = 8 V, node B, resistor R5 = 440 Ω
 *   middle 1 (A to bottom): resistor R3 = 330 Ω        a branch from the top wire to the bottom wire
 *   branch (C to D): source 2 V, resistor 2 Ω          a branch across, between nodes on left/middle/right
 *   polarity: V1 + on right
 *   current: I1 clockwise in left loop, I left to right through R3
 *
 * These become c.mesh (see buildMesh), which the converter draws with drawMesh.
 */
(function(){
"use strict";

const KINDS = {                         // every name people may type -> symbol
  "battery":"battery", "cell":"cell", "voltage source":"battery", "dc source":"battery",
  "source":"source", "round source":"source", "ac source":"ac", "ac supply":"ac", "ac":"ac",
  "variable resistor":"rheostat", "rheostat":"rheostat", "potentiometer":"rheostat", "resistor":"resistor", "resistance":"resistor",
  "capacitor":"capacitor", "inductor":"inductor", "coil":"inductor",
  "bulb":"bulb", "lamp":"bulb", "light bulb":"bulb",
  "closed switch":"closed", "switch closed":"closed", "open switch":"switch", "switch open":"switch", "switch":"switch", "key":"switch",
  "ammeter":"ammeter", "voltmeter":"voltmeter", "galvanometer":"galvanometer", "motor":"motor",
  "led":"led", "diode":"diode", "fuse":"fuse"
};
const NAMES = Object.keys(KINDS).sort((a,b)=>b.length-a.length);
const GUESS = {V:"battery", E:"battery", R:"resistor", C:"capacitor", L:"inductor"};   // "R1 = 5 ohm" with no part name
const SIDES = ["left","top","right","bottom","middle"];
const COLOUR = /^(.*?)[\s,]+(blue|black|red|pencil|green|orange|purple)$/i;
const MAX = 4;

function clean(s){
  return String(s).replace(/[−–—]/g,"-").replace(/\u2126/g,"Ω")
    .replace(/(^|\d)(\s?)([kKmM]?)\s?ohms?\b/gi, (m,d,sp,k)=>d+sp+(k==="K" ? "k" : k)+"Ω").replace(/\s+/g," ").trim();
}
function parsePart(raw){
  let s = clean(raw), m;
  const part = {kind:null, label:"", name:"", signs:null, across:null, ink:null}; let plus = null;
  if((m = COLOUR.exec(s))){ part.ink = m[2].toLowerCase(); s = m[1].trim(); }
  if((m = /^(.*?)\s+across\s+(.+)$/i.exec(s))){ s = m[1].trim(); part.across = m[2].trim(); }
  if((m = /^(.*?)\s*(\+\s?-|-\s?\+|no signs)$/i.exec(s))){ s = m[1].trim(); part.signs = /^n/i.test(m[2]) ? "none" : m[2].replace(/\s/g,""); }
  if((m = /^(.*?)\s*\(\s*\+\s*(?:on|at)?\s*(?:the\s+)?(left|right|top|bottom)\s*\)$/i.exec(s))){ s = m[1].trim(); plus = m[2].toLowerCase(); }
  const low = s.toLowerCase(), name = NAMES.find(n=>low === n || low.startsWith(n+" "));
  if(name){ part.kind = KINDS[name]; part.label = s.slice(name.length).trim(); }
  else if((m = /^([VERCL])(_?\w{0,3})?\s*(=|$)/.exec(s))){ part.kind = GUESS[m[1]]; part.label = s; }
  else throw new Error("I don’t know the part “"+s+"”. Try battery, resistor, capacitor, bulb, switch, ammeter or voltmeter");
  part.name = part.label.split("=")[0].trim();
  // "ammeter A" already has its letter inside the circle
  if({ammeter:"A", voltmeter:"V", galvanometer:"G", motor:"M"}[part.kind] === part.label) part.label = "";
  if(!part.signs && (part.kind === "battery" || part.kind === "cell")) part.signs = "+-";
  // a round source carries its + and - inside the circle
  if(part.kind === "source"){ part.flip = part.signs === "-+"; part.signs = null; }
  part.plus = plus;
  return part;
}
/* Put the + on a named end of a part. Returns an error message, or nothing */
function setPlus(part, end, vertical){
  const ok = vertical ? ["top","bottom"] : ["left","right"];
  if(!ok.includes(end)) return "The + of "+(part.name||"that part")+" can be on its "+ok.join(" or ")+", because of the side it’s on.";
  const first = end === ok[0];
  if(part.kind === "source") part.flip = !first; else part.signs = first ? "+-" : "-+";
}
const keyOf = s=>String(s).toLowerCase().replace(/[_\s]/g,"");
function findPart(all, name){
  const k = keyOf(name);
  return all.find(p=>p.name && keyOf(p.name) === k) || all.find(p=>p.label && keyOf(p.label) === k) || all.find(p=>p.kind === KINDS[String(name).toLowerCase().trim()]);
}

/*
 * Several loops -> c.mesh:
 *   lines  the vertical wires from left to right; each is {segs:[[parts],…], nodes:[names]} (a node sits between two segs)
 *   top, bottom  parts in each bay (the gap between two neighbouring vertical wires)
 *   across {bay, items, row}   horizontal branches;  rows = how many heights they use;  rowOf: node -> row
 * Anything that can't be placed is an error and nothing is drawn, so a wrong circuit never looks right.
 */
function buildMesh(c){
  const fail = t=>{ throw new Error(t); };
  const mids = c.middles, k = mids.length, ends = {};
  const names = side=>c.seq[side].filter(x=>x.node).map(x=>x.node);
  const seen = {};
  for(const list of [c.seq.top, c.seq.bottom, c.seq.left, c.seq.right, ...mids.map(m=>m.items), ...c.across.map(b=>b.items)])
    for(const x of list) if(x.node){ if(seen[x.node]) fail("There are two nodes called "+x.node+". Give each one its own letter."); seen[x.node] = true; }
  if(c.across.some(b=>b.items.some(x=>x.node))) fail("A branch can’t have a node on it. Put nodes on left, middle or right.");
  // which top and bottom junction each middle branch uses
  const tops = names("top"), bots = names("bottom");
  for(const m of mids) for(const e of [m.from, m.to]){
    if(!e || e === "TOP" || e === "BOTTOM") continue;
    if(!seen[e]) fail("There’s no node "+e+". Write “node "+e+"” where the branch meets the wire.");
    if(tops.includes(e)) m.top = e; else if(bots.includes(e)) m.bot = e;
    else fail("A middle branch runs from the top wire to the bottom wire, so node "+e+" must be on top or bottom.");
    if(ends[e]) fail("Two middle branches use node "+e+". Give each its own node.");
    ends[e] = true;
  }
  for(const [side, list, key] of [["top",tops,"top"],["bottom",bots,"bot"]]){
    const free = list.filter(n=>!ends[n]);
    for(const m of mids) if(!m[key] && free.length && list.length === k) m[key] = free.shift();
    if(free.length) fail("Node "+free[0]+" on the "+side+" isn’t joined to a middle branch.");
  }
  const rank = m=> m.top ? tops.indexOf(m.top) : m.bot ? bots.indexOf(m.bot) : mids.indexOf(m);
  const order = mids.map(m=>({m, r:rank(m)})).sort((a,b)=>a.r-b.r).map(o=>o.m);
  for(const [list, key] of [[tops,"top"],[bots,"bot"]]){
    const used = order.filter(m=>m[key]).map(m=>list.indexOf(m[key]));
    if(used.some((v,i)=>i && v < used[i-1])) fail("The middle branches cross. List the top and bottom nodes in the same left-to-right order.");
  }
  // parts along the top or bottom wire, bay by bay
  const bays = (side, key)=>{
    const seq = c.seq[side], out = Array.from({length:k+1}, ()=>[]), list = seq.filter(x=>!x.node);
    if(!seq.some(x=>x.node)){ const n = Math.max(1, Math.ceil(list.length/(k+1))); list.forEach((p,i)=>out[Math.min(k, Math.floor(i/n))].push(p)); return out; }
    if(order.some(m=>!m[key]) && list.length) fail("Say where each middle branch meets the "+side+" wire, like “middle (A to bottom): …”.");
    let b = 0;
    for(const x of seq) if(x.node) b = order.findIndex(m=>m[key] === x.node) + 1; else out[b].push(x);
    return out;
  };
  const split = seq=>{ const v = {segs:[[]], nodes:[]}; for(const x of seq) if(x.node){ v.nodes.push(x.node); v.segs.push([]); } else v.segs[v.segs.length-1].push(x); return v; };
  const lines = [split(c.seq.left), ...order.map(m=>split(m.items)), split(c.seq.right)];
  const where = {}; lines.forEach((v,i)=>v.nodes.forEach(n=>{ where[n] = i; }));
  // horizontal branches: nodes joined by one share a height
  const group = {}, root = n=> group[n] === undefined || group[n] === n ? n : root(group[n]), joined = {};
  const across = c.across.map(b=>{
    for(const n of [b.from, b.to]) if(where[n] === undefined)
      fail(seen[n] ? "Node "+n+" is on the top or bottom wire. A branch across joins nodes on left, middle or right." : "There’s no node "+n+" on left, middle or right for the branch to join.");
    let i = where[b.from], j = where[b.to], items = b.items;
    if(i > j){ [i,j] = [j,i]; items = items.slice().reverse(); }
    if(j - i !== 1) fail("The branch from "+b.from+" to "+b.to+" must join two neighbouring upright wires.");
    group[root(b.from)] = root(b.to); joined[b.from] = joined[b.to] = true;
    return {bay:i, items, node:b.from};
  });
  for(const n in where) if(!joined[n]) fail("Node "+n+" isn’t joined to anything. Add a line like “branch ("+n+" to …): resistor R1 = 1 Ω”.");
  const level = {}; for(const n in where) level[root(n)] = 0;
  const count = Object.keys(level).length;
  for(let pass=0; pass<=count; pass++) for(const v of lines) for(let i=1;i<v.nodes.length;i++){
    const a = root(v.nodes[i-1]), b = root(v.nodes[i]);
    if(level[b] <= level[a]) level[b] = level[a] + 1;
    if(level[b] > count) fail("The branches across cross each other.");
  }
  const rowOf = {}; for(const n in where) rowOf[n] = level[root(n)];
  across.forEach(b=>{ b.row = rowOf[b.node]; });
  for(const b of across) if(across.some(o=>o !== b && o.bay === b.bay && o.row === b.row)) fail("Two branches join the same two nodes.");
  const mesh = {lines, across, rowOf, rows:count ? Math.max(...Object.values(rowOf)) + 1 : 0, top:bays("top","top"), bottom:bays("bottom","bot"), ground:c.ground};
  // the loops, left to right and top to bottom
  mesh.loops = [];
  for(let b=0;b<=k;b++){ const rows = across.filter(h=>h.bay===b).map(h=>h.row).sort((x,y)=>x-y), n = rows.length + 1;
    for(let i=0;i<n;i++) mesh.loops.push({bay:b, i, n, above:i ? rows[i-1] : null, below:i<n-1 ? rows[i] : null}); }
  return mesh;
}
/* "left loop", "upper right loop", "loop 2" -> one of mesh.loops */
function findLoop(mesh, where){
  const w = where.toLowerCase(), m = /\d+/.exec(w), last = mesh.lines.length - 2;
  if(m) return mesh.loops[m[0]-1];
  const left = /left/.test(w), right = /right/.test(w), up = /upper|top/.test(w), low = /lower|bottom/.test(w), mid = /middle|cent/.test(w);
  const ok = mesh.loops.filter(l=> (!left || l.bay === 0) && (!right || l.bay === last) && (!up || l.i === 0) && (!low || l.i === l.n-1)
    && (!mid || (left || right || last < 2 ? l.i > 0 && l.i < l.n-1 : l.bay > 0 && l.bay < last)));
  return left || right || up || low || mid ? ok[0] : null;
}
function finishMesh(c, all){
  const mesh = c.mesh = buildMesh(c);
  if(c.branches.length) c.errors.push("A part “across” another isn’t available in circuits with several loops yet.");
  const free = mesh.loops.slice();
  for(const cur of c.currents){
    if(cur.through){ cur.part = findPart(all, cur.through); if(!cur.part) c.errors.push("There’s no part called “"+cur.through+"” for the current "+cur.label+"."); continue; }
    if(cur.where){ cur.loop = findLoop(mesh, cur.where); if(!cur.loop) c.errors.push("I can’t find the “"+cur.where+"” for the current "+cur.label+"."); }
    if(cur.loop) free.splice(free.indexOf(cur.loop), free.includes(cur.loop) ? 1 : 0);
  }
  for(const cur of c.currents) if(!cur.through && !cur.where) cur.loop = free.shift();
}

/* A [circuit] block's lines -> circuit description */
function parseBlock(lines){
  const c = {sides:{left:[],top:[],right:[],bottom:[],middle:[]}, branches:[], currents:[], size:"medium", signInk:"red", errors:[],
    seq:{left:[],top:[],right:[],bottom:[]}, middles:[], across:[], ground:false, mesh:null};
  let several = false, sized = false; const plusses = [], plain = [];
  // one line of parts, with "node A" kept in its place
  const readParts = (text, each)=>{
    for(const p of text.split(",").map(t=>t.trim()).filter(Boolean)){
      let n;
      if(/^(wire|nothing|none)$/i.test(p)) continue;
      if(/^(ground|earth)$/i.test(p)){ c.ground = several = true; continue; }
      if((n = /^(?:node|junction)\s+(\w+)$/i.exec(p))){ several = true; each({node:n[1].toUpperCase()}); continue; }
      try{ each(parsePart(p)); }catch(e){ c.errors.push(e.message+"."); }
    }
  };
  for(const raw of lines){
    const line = clean(raw);
    if(!line) continue;
    let m;
    if((m = /^size\s*[:=]?\s*(small|medium|large)$/i.exec(line))){ c.size = m[1].toLowerCase(); sized = true; continue; }
    if((m = /^signs?\s*[:=]?\s*(blue|black|red|pencil|green|orange|purple|off)$/i.exec(line))){ c.signInk = m[1].toLowerCase(); continue; }
    if((m = /^current\s*[:=]?\s*(.*)$/i.exec(line))){
      for(const one of m[1].split(",")){
        let s = one.trim(), k; const cur = {label:"I", ccw:false, ink:null, where:null, through:null};
        if(!s && c.currents.length) continue;
        if((k = COLOUR.exec(" "+s))){ cur.ink = k[2].toLowerCase(); s = k[1].trim(); }
        if((k = /^(.*?)\s+(left to right|right to left|up|upwards?|down|downwards?)?\s*through\s+(?:the\s+)?(.+)$/i.exec(s))){
          cur.through = k[3].trim(); cur.back = /^(right|up)/i.test(k[2]||""); cur.way = k[2] ? (/left|right/i.test(k[2]) ? "flat" : "upright") : null; s = k[1].trim(); several = true;
        }
        if((k = /^(.*?)\s*(?:\(|\bin\s+)(?:the\s+)?([^()]*\bloop\b[^()]*)\)?$/i.exec(s))){ cur.where = k[2].trim(); s = k[1].trim(); }
        if((k = /^(.*?)\s*(anti-?\s?clockwise|counter-?\s?clockwise|clockwise|acw|ccw|cw)$/i.exec(s))){ cur.ccw = !/^c(lock|w$)/i.test(k[2]); s = k[1].trim(); }
        if(s) cur.label = s;
        if(c.currents.length < 12) c.currents.push(cur);
      }
      continue;
    }
    if((m = /^polarity\s*[:=]?\s*(.*)$/i.exec(line))){
      for(const t of m[1].split(",").map(t=>t.trim()).filter(Boolean)){
        const k = /^(.+?)\s*\+\s*(?:on|at)?\s*(?:the\s+)?(left|right|top|bottom)$/i.exec(t);
        if(k) plusses.push([k[1].trim(), k[2].toLowerCase()]); else c.errors.push("Couldn’t read “"+t+"”. Write it like “V1 + on right”.");
      }
      continue;
    }
    if((m = /^(?:(?:centre|center|middle|cross|side)\s+)?branch\s*\d*\s*\(?\s*(?:from\s+)?(?:node\s+)?(\w+)\s+to\s+(?:node\s+)?(\w+)\s*\)?\s*[:=]\s*(.*)$/i.exec(line))){
      const b = {from:m[1].toUpperCase(), to:m[2].toUpperCase(), items:[]}; c.across.push(b); several = true;
      readParts(m[3], x=>b.items.push(x)); continue;
    }
    if((m = /^(?:middle|centre|center)\s*(\d*)\s*(?:\(?\s*(?:from\s+)?(?:node\s+)?(\w+)\s+to\s+(?:node\s+)?(\w+)\s*\)?)?\s*[:=]\s*(.*)$/i.exec(line)) && (m[1] || m[2])){
      const b = {from:m[2] ? m[2].toUpperCase() : null, to:m[3] ? m[3].toUpperCase() : null, items:[]}; c.middles.push(b); several = true;
      readParts(m[4], x=>b.items.push(x)); continue;
    }
    if((m = /^(left|right|top|bottom|middle|centre|center)\s*[:=]\s*(.*)$/i.exec(line))){
      const side = /^cent/i.test(m[1]) ? "middle" : m[1].toLowerCase();
      readParts(m[2], x=>{
        if(x.across){ c.branches.push(x); return; }
        if(side === "middle") plain.push(x); else c.seq[side].push(x);
        if(x.node) return;
        if(c.sides[side].length >= MAX) c.errors.push("Only "+MAX+" parts fit on the "+side+" side."); else c.sides[side].push(x);
      });
      continue;
    }
    if(/\sacross\s/i.test(line)){
      try{ c.branches.push(parsePart(line)); }catch(e){ c.errors.push(e.message+"."); }
      continue;
    }
    c.errors.push("Couldn’t read “"+String(raw).trim()+"”. Start the line with left, top, right, bottom, middle, branch, polarity or current.");
  }
  if(c.currents.some(x=>x.where) || c.currents.length > 2 || c.middles.length) several = true;
  if(several && plain.length) c.middles.push({from:null, to:null, items:plain});
  const upright = [].concat(c.sides.left, c.sides.right, several ? [] : c.sides.middle, ...c.middles.map(m=>m.items)).filter(p=>!p.node);
  const flat = [].concat(c.sides.top, c.sides.bottom, ...c.across.map(b=>b.items)).filter(p=>!p.node);
  const all = upright.concat(flat);
  for(const p of all) if(p.plus) plusses.push([p, p.plus]);
  for(const [who, end] of plusses){
    const p = typeof who === "string" ? findPart(all, who) : who;
    const bad = p ? setPlus(p, end, upright.includes(p)) : "There’s no part called “"+who+"” to set the + on.";
    if(bad) c.errors.push(bad);
  }
  const key = s=>s.toLowerCase().replace(/[_\s]/g,"");
  c.branches = c.branches.filter(b=>{
    const t = all.find(p=>p.name && key(p.name) === key(b.across)) || all.find(p=>p.kind === KINDS[b.across.toLowerCase()]);
    if(!t){ c.errors.push("There’s no part called “"+b.across+"” to connect across."); return false; }
    if(t.branch){ c.errors.push("Only one part can go across "+b.across+"."); return false; }
    t.branch = b; return true;
  });
  if(!all.length && !c.errors.length) c.errors.push("Add at least one part, like “left: battery V1 = 3 V”.");
  c.empty = !all.length;
  if(several && all.length){
    if(c.errors.length) c.empty = true;                    // never draw a many-loop circuit with pieces missing
    else try{ finishMesh(c, all); for(const x of c.currents) if(x.part){
        const up = upright.includes(x.part);
        if(x.way && (x.way === "upright") !== up) c.errors.push("The current "+x.label+" goes "+(up ? "up or down" : "left to right or right to left")+" through "+x.through+".");
      } }
      catch(e){ c.errors.push(e.message); c.empty = true; }
    if(c.mesh && c.mesh.rows && !sized) c.size = "large";   // stacked loops need the height
  }
  return c;
}

/* "V1 = 3 V" -> pieces: normal, lowered (subscript) and raised (superscript) */
function labelRuns(text){
  const runs = [], add = (t,p)=>{ if(t) runs.push({t, p}); };
  let s = text, m;
  if((m = /^([A-Za-z])(\d+)(?=\s|=|$)/.exec(s) || /^([VIRCLE])([a-z]|[A-Z]\d+)(?=\s|=|$)/.exec(s))){ add(m[1], 0); add(m[2], -1); s = s.slice(m[0].length); }
  const re = /([_^])(\{[^}]*\}|-?[A-Za-z0-9]+)/g; let last = 0;
  while((m = re.exec(s))){ add(s.slice(last, m.index), 0); add(m[2].replace(/[{}]/g,""), m[1]==="_" ? -1 : 1); last = re.lastIndex; }
  add(s.slice(last), 0);
  return runs;
}

const api = {parseBlock, labelRuns, SIDES};
if(typeof window !== "undefined") window.QalamCircuit = api;
if(typeof module !== "undefined") module.exports = api;
})();
