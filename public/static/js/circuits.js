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
 */
(function(){
"use strict";

const KINDS = {                         // every name people may type -> symbol
  "battery":"battery", "cell":"cell", "voltage source":"battery", "dc source":"battery",
  "ac source":"ac", "ac supply":"ac", "ac":"ac",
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
  const part = {kind:null, label:"", name:"", signs:null, across:null, ink:null};
  if((m = COLOUR.exec(s))){ part.ink = m[2].toLowerCase(); s = m[1].trim(); }
  if((m = /^(.*?)\s+across\s+(.+)$/i.exec(s))){ s = m[1].trim(); part.across = m[2].trim(); }
  if((m = /^(.*?)\s*(\+\s?-|-\s?\+|no signs)$/i.exec(s))){ s = m[1].trim(); part.signs = /^n/i.test(m[2]) ? "none" : m[2].replace(/\s/g,""); }
  const low = s.toLowerCase(), name = NAMES.find(n=>low === n || low.startsWith(n+" "));
  if(name){ part.kind = KINDS[name]; part.label = s.slice(name.length).trim(); }
  else if((m = /^([VERCL])(_?\w{0,3})?\s*(=|$)/.exec(s))){ part.kind = GUESS[m[1]]; part.label = s; }
  else throw new Error("I don’t know the part “"+s+"”. Try battery, resistor, capacitor, bulb, switch, ammeter or voltmeter");
  part.name = part.label.split("=")[0].trim();
  // "ammeter A" already has its letter inside the circle
  if({ammeter:"A", voltmeter:"V", galvanometer:"G", motor:"M"}[part.kind] === part.label) part.label = "";
  if(!part.signs && (part.kind === "battery" || part.kind === "cell")) part.signs = "+-";
  return part;
}

/* A [circuit] block's lines -> circuit description */
function parseBlock(lines){
  const c = {sides:{left:[],top:[],right:[],bottom:[],middle:[]}, branches:[], currents:[], size:"medium", signInk:"red", errors:[]};
  for(const raw of lines){
    const line = clean(raw);
    if(!line) continue;
    let m;
    if((m = /^size\s*[:=]?\s*(small|medium|large)$/i.exec(line))){ c.size = m[1].toLowerCase(); continue; }
    if((m = /^signs?\s*[:=]?\s*(blue|black|red|pencil|green|orange|purple|off)$/i.exec(line))){ c.signInk = m[1].toLowerCase(); continue; }
    if((m = /^current\s*[:=]?\s*(.*)$/i.exec(line))){
      let s = m[1]; const cur = {label:"I", ccw:false, ink:null}; let k;
      if((k = COLOUR.exec(" "+s))){ cur.ink = k[2].toLowerCase(); s = k[1].trim(); }
      if((k = /^(.*?)\s*(anti-?\s?clockwise|counter-?\s?clockwise|clockwise|acw|ccw|cw)$/i.exec(s))){ cur.ccw = !/^c(lock|w$)/i.test(k[2]); s = k[1].trim(); }
      if(s) cur.label = s;
      if(c.currents.length < 2) c.currents.push(cur);
      continue;
    }
    if((m = /^(left|right|top|bottom|middle|centre|center)\s*[:=]\s*(.*)$/i.exec(line))){
      const side = /^cent/i.test(m[1]) ? "middle" : m[1].toLowerCase();
      for(const p of m[2].split(",").map(t=>t.trim()).filter(Boolean)){
        if(/^(wire|nothing|none)$/i.test(p)) continue;
        try{
          const part = parsePart(p);
          if(part.across) c.branches.push(part);
          else if(c.sides[side].length >= MAX) c.errors.push("Only "+MAX+" parts fit on the "+side+" side.");
          else c.sides[side].push(part);
        }catch(e){ c.errors.push(e.message+"."); }
      }
      continue;
    }
    if(/\sacross\s/i.test(line)){
      try{ c.branches.push(parsePart(line)); }catch(e){ c.errors.push(e.message+"."); }
      continue;
    }
    c.errors.push("Couldn’t read “"+String(raw).trim()+"”. Start the line with left, top, right, bottom, middle or current.");
  }
  const all = [].concat(...SIDES.map(s=>c.sides[s])), key = s=>s.toLowerCase().replace(/[_\s]/g,"");
  c.branches = c.branches.filter(b=>{
    const t = all.find(p=>p.name && key(p.name) === key(b.across)) || all.find(p=>p.kind === KINDS[b.across.toLowerCase()]);
    if(!t){ c.errors.push("There’s no part called “"+b.across+"” to connect across."); return false; }
    if(t.branch){ c.errors.push("Only one part can go across "+b.across+"."); return false; }
    t.branch = b; return true;
  });
  if(!all.length && !c.errors.length) c.errors.push("Add at least one part, like “left: battery V1 = 3 V”.");
  c.empty = !all.length;
  return c;
}

/* "V1 = 3 V" -> pieces: normal, lowered (subscript) and raised (superscript) */
function labelRuns(text){
  const runs = [], add = (t,p)=>{ if(t) runs.push({t, p}); };
  let s = text, m;
  if((m = /^([A-Za-z])(\d+)(?=\s|=|$)/.exec(s))){ add(m[1], 0); add(m[2], -1); s = s.slice(m[0].length); }
  const re = /([_^])(\{[^}]*\}|-?[A-Za-z0-9]+)/g; let last = 0;
  while((m = re.exec(s))){ add(s.slice(last, m.index), 0); add(m[2].replace(/[{}]/g,""), m[1]==="_" ? -1 : 1); last = re.lastIndex; }
  add(s.slice(last), 0);
  return runs;
}

const api = {parseBlock, labelRuns, SIDES};
if(typeof window !== "undefined") window.QalamCircuit = api;
if(typeof module !== "undefined") module.exports = api;
})();
