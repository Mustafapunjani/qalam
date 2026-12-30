/* Handwriting styles and font helpers shared by the converter and the photo editor. */
(function(){
"use strict";
// x = x-height, H = cap height (fraction of em), measured from the font files
const FONTS = [
  {id:"caveat",  family:"Caveat",                 name:"Caveat",       x:.355, H:.701},
  {id:"kalam",   family:"Kalam",                  name:"Kalam",        x:.511, H:.720},
  {id:"indie",   family:"Indie Flower",           name:"Indie Flower", x:.395, H:.676},
  {id:"shadows", family:"Shadows Into Light",     name:"Shadows",      x:.604, H:.664},
  {id:"patrick", family:"Patrick Hand",           name:"Patrick",      x:.468, H:.662},
  {id:"gochi",   family:"Gochi Hand",             name:"Gochi",        x:.490, H:.558},
  {id:"grace",   family:"Covered By Your Grace",  name:"Grace",        x:.488, H:.776},
  {id:"reenie",  family:"Reenie Beanie",          name:"Reenie",       x:.410, H:.579},
  {id:"nothing", family:"Nothing You Could Do",   name:"Quick scrawl", x:.407, H:.787},
  {id:"dawning", family:"Dawning of a New Day",   name:"Dawning",      x:.313, H:.795, cursive:true},
  {id:"aurore",  family:"La Belle Aurore",        name:"Aurore",       x:.444, H:.661, cursive:true},
  {id:"cedar",   family:"Cedarville Cursive",     name:"Cedarville",   x:.415, H:.848, cursive:true},
  {id:"apple",   family:"Homemade Apple",         name:"Homemade",     x:.586, H:.982, cursive:true}
];
// Same character order as the Qalam font maker; its alternates live at U+E000 + index*4 + variant
const MAKER_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,;:!?'\"-()/&@#%+=*_";

function privateCodepoints(buf){
  // Reads the font's character map (TTF/OTF only) and returns its codepoints in U+E000-U+E3FF
  try{
    const dv = new DataView(buf), sig = dv.getUint32(0);
    if(sig !== 0x00010000 && sig !== 0x4F54544F && sig !== 0x74727565) return null;
    let cmap = 0;
    for(let i=0, n=dv.getUint16(4); i<n; i++){ const r = 12+i*16; if(dv.getUint32(r) === 0x636D6170){ cmap = dv.getUint32(r+8); break; } }
    if(!cmap) return null;
    let sub = 0, fmt = 0;
    for(let i=0, n=dv.getUint16(cmap+2); i<n; i++){
      const r = cmap+4+i*8, pid = dv.getUint16(r), off = cmap + dv.getUint32(r+4), f = dv.getUint16(off);
      if(pid===0 || pid===3){ if(f===12){ sub=off; fmt=12; } else if(f===4 && fmt!==12){ sub=off; fmt=4; } }
    }
    const out = new Set(), LO = 0xE000, HI = 0xE3FF;
    if(fmt === 4){
      const seg2 = dv.getUint16(sub+6), ends = sub+14, starts = ends+seg2+2, deltas = starts+seg2, ros = deltas+seg2;
      for(let s=0; s<seg2/2; s++){
        const end = dv.getUint16(ends+s*2), start = dv.getUint16(starts+s*2), delta = dv.getInt16(deltas+s*2), ro = dv.getUint16(ros+s*2);
        for(let c=Math.max(start,LO); c<=Math.min(end,HI); c++){
          let g = ro === 0 ? (c+delta)&0xFFFF : dv.getUint16(ros+s*2+ro+(c-start)*2);
          if(ro !== 0 && g) g = (g+delta)&0xFFFF;
          if(g) out.add(c);
        }
      }
    } else if(fmt === 12){
      for(let i=0, n=dv.getUint32(sub+12); i<n; i++){
        const r = sub+16+i*12, s = dv.getUint32(r), e = dv.getUint32(r+4);
        for(let c=Math.max(s,LO); c<=Math.min(e,HI); c++) out.add(c);
      }
    }
    return out;
  }catch(e){ return null; }
}

/* Extra versions of each letter in a font from the Qalam font maker: {a: ["a", alt1, alt2]} */
function readAlts(buf){
  let alts = null, altCount = 0;
  const pua = privateCodepoints(buf);
  if(pua && pua.size){
    alts = {};
    [...MAKER_CHARS].forEach((ch,i)=>{
      const list = [ch];
      for(let v=1; v<4; v++){ const cp = 0xE000 + i*4 + v; if(pua.has(cp)){ list.push(String.fromCharCode(cp)); altCount++; } }
      if(list.length > 1) alts[ch] = list;
    });
    if(!altCount) alts = null;
  }
  return {alts, altCount};
}
window.QalamFonts = {FONTS, readAlts};
})();
