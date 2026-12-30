/*
 * Removes handwriting from part of a photo and rebuilds the paper behind it, ruled lines included.
 * Works on plain pixel arrays, so there is no drawing or page code here.
 *
 * How: divide out the lighting, find how much the page is tilted, read the printed lines (they run
 * the whole width, ink doesn't), treat whatever is still dark as ink, then fill each gap with paper
 * from the same ruled row on either side of it.
 */
(function(){
"use strict";
const clamp = (v,a,b)=> v<a ? a : v>b ? b : v;
function pick(arr, n, q){ const a = arr.subarray(0, n).slice().sort(); return n ? a[Math.min(n-1, Math.floor(n*q))] : 0; }

// Brightness of the bare paper across the area: bright pixels of each block, blended between blocks
function paperLight(img, w, h, block){
  const bw = Math.max(2, Math.ceil(w/block)), bh = Math.max(2, Math.ceil(h/block)), g = [0,1,2].map(()=>new Float32Array(bw*bh));
  const lum = new Float32Array(4096);
  for(let by=0; by<bh; by++) for(let bx=0; bx<bw; bx++){
    const x0 = Math.floor(bx*w/bw), x1 = Math.floor((bx+1)*w/bw), y0 = Math.floor(by*h/bh), y1 = Math.floor((by+1)*h/bh);
    const step = Math.max(1, Math.ceil(Math.sqrt((x1-x0)*(y1-y0)/3600)));
    let n = 0;
    for(let y=y0; y<y1; y+=step) for(let x=x0; x<x1 && n<4096; x+=step){ const i = (y*w+x)*4; lum[n++] = img[i]*.3+img[i+1]*.59+img[i+2]*.11; }
    const lo = pick(lum, n, .6), hi = pick(lum, n, .95), s = [0,0,0]; let c = 0;
    for(let y=y0; y<y1; y+=step) for(let x=x0; x<x1; x+=step){ const i = (y*w+x)*4, l = img[i]*.3+img[i+1]*.59+img[i+2]*.11; if(l>=lo && l<=hi){ s[0]+=img[i]; s[1]+=img[i+1]; s[2]+=img[i+2]; c++; } }
    for(let k=0;k<3;k++) g[k][by*bw+bx] = Math.max(8, c ? s[k]/c : 200);
  }
  return (x,y,k)=>{
    const fx = clamp((x+.5)*bw/w-.5, 0, bw-1), fy = clamp((y+.5)*bh/h-.5, 0, bh-1), ix = Math.min(bw-2, fx|0), iy = Math.min(bh-2, fy|0), u = fx-ix, v = fy-iy, a = g[k], i = iy*bw+ix;
    return (a[i]*(1-u)+a[i+1]*u)*(1-v) + (a[i+bw]*(1-u)+a[i+bw+1]*u)*v;
  };
}

// Slope of the writing / ruled lines (dy per dx), from whichever tilt makes the rows most distinct
function findSlope(d, w, h){
  const sx = Math.max(1, Math.round(w/260)), row = new Float32Array(h), cnt = new Float32Array(h);
  const score = t=>{
    row.fill(0); cnt.fill(0);
    for(let x=0; x<w; x+=sx){ const o = Math.round((x-w/2)*t); for(let y=Math.max(0,-o); y<h && y+o<h; y++){ row[y] += Math.min(.35, d[(y+o)*w+x]); cnt[y]++; } }
    let s = 0, n = 0;
    for(let y=2; y<h; y++) if(cnt[y] > w/sx*.6 && cnt[y-2] > w/sx*.6){ const q = row[y]/cnt[y]-row[y-2]/cnt[y-2]; s += q*q; n++; }
    return n ? s/n : 0;
  };
  let best = 0, bs = score(0); const flat = bs;
  for(let a=-7; a<=7; a+=.5){ const t = Math.tan(a*Math.PI/180), s = score(t); if(s > bs){ bs = s; best = t; } }
  const mid = best;
  for(let a=-.4; a<=.4; a+=.1){ const t = mid+Math.tan(a*Math.PI/180), s = score(t); if(s > bs){ bs = s; best = t; } }
  return bs > flat*1.12 ? best : 0;
}

function components(mask, w, h, visit){
  const seen = new Uint8Array(w*h), stack = [];
  for(let i=0; i<w*h; i++){
    if(!mask[i] || seen[i]) continue;
    const list = []; stack.push(i); seen[i] = 1;
    while(stack.length){
      const p = stack.pop(), x = p%w, y = (p/w)|0; list.push(p);
      for(let dy=-1; dy<=1; dy++) for(let dx=-1; dx<=1; dx++){
        const nx = x+dx, ny = y+dy; if(nx<0||ny<0||nx>=w||ny>=h) continue;
        const q = ny*w+nx; if(mask[q] && !seen[q]){ seen[q] = 1; stack.push(q); }
      }
    }
    visit(list);
  }
}
function grow(mask, w, h, r){
  const a = new Uint8Array(w*h), b = new Uint8Array(w*h);
  for(let y=0; y<h; y++) for(let x=0, last=-1e9; x<w; x++){ if(mask[y*w+x]) last = x; if(x-last <= r) a[y*w+x] = 1; }
  for(let y=0; y<h; y++) for(let x=w-1, last=1e9; x>=0; x--){ if(mask[y*w+x]) last = x; if(last-x <= r) a[y*w+x] = 1; }
  for(let x=0; x<w; x++) for(let y=0, last=-1e9; y<h; y++){ if(a[y*w+x]) last = y; if(y-last <= r) b[y*w+x] = 1; }
  for(let x=0; x<w; x++) for(let y=h-1, last=1e9; y>=0; y--){ if(a[y*w+x]) last = y; if(last-y <= r) b[y*w+x] = 1; }
  return b;
}
function strokeWidth(mask, w, h){            // 2 x area / outline, good enough for pen strokes
  let area = 0, edge = 0;
  for(let y=1; y<h-1; y++) for(let x=1; x<w-1; x++){ const i = y*w+x; if(!mask[i]) continue; area++; edge += !mask[i-1]; edge += !mask[i+1]; edge += !mask[i-w]; edge += !mask[i+w]; }
  return edge ? 2*area/(edge*.785) : 0;
}

/* data: pixels of an area (w x h). box: {x,y,w,h} inside it. brush: optional mask of pixels to clear.
   -> {patch: pixels to lay over the area, slope, ink: {found, colour, stroke, baseline, xHeight}, rule} */
function erase(img, w, h, box, brush){
  const light = paperLight(img, w, h, clamp(Math.min(w,h)/4, 40, 90));
  const d = new Float32Array(w*h), rat = new Float32Array(w*h*3);
  for(let y=0; y<h; y++) for(let x=0; x<w; x++){
    const i = y*w+x; let l = 0, b = 0;
    for(let k=0; k<3; k++){ const p = light(x,y,k), v = img[i*4+k], q = k===1 ? .59 : k ? .11 : .3; rat[i*3+k] = v/p; l += v*q; b += p*q; }
    d[i] = 1 - l/b;
  }
  const t = findSlope(d, w, h), off = new Int32Array(w);
  for(let x=0; x<w; x++) off[x] = Math.round((x - box.x - box.w/2)*t);
  const at = (x,v)=>{ const y = v+off[x]; return y<0||y>=h ? -1 : y*w+x; };

  // printed rows and columns: dark along most of their length
  const rows = new Float32Array(h), cols = new Float32Array(w), buf = new Float32Array(Math.max(w,h));
  for(let v=0; v<h; v++){ let n = 0; for(let x=0; x<w; x+=2){ const i = at(x,v); if(i>=0) buf[n++] = d[i]; } rows[v] = Math.max(0, pick(buf, n, .45)); }
  const colOf = (x,y)=> clamp(Math.round(x + (y-box.y-box.h/2)*t), 0, w-1);
  for(let x=0; x<w; x++){ let n = 0; for(let y=0; y<h; y+=2){ const xx = Math.round(x - (y-box.y-box.h/2)*t); if(xx>=0 && xx<w) buf[n++] = d[y*w+xx]; } cols[x] = Math.max(0, pick(buf, n, .3)); }

  // what's darker than paper and printed lines is ink
  const res = new Float32Array(w*h), sample = new Float32Array(60000); let n = 0;
  const every = Math.max(1, Math.ceil(box.w*box.h/60000));
  for(let y=0, c=0; y<h; y++) for(let x=0; x<w; x++){
    const i = y*w+x, v = clamp(y-off[x], 0, h-1), line = Math.max(rows[v], v ? rows[v-1]*.9 : 0, v<h-1 ? rows[v+1]*.9 : 0, cols[colOf(x,y)]);
    res[i] = d[i] - line;
    if(x>=box.x && x<box.x+box.w && y>=box.y && y<box.y+box.h && c++ % every === 0 && n<60000) sample[n++] = res[i];
  }
  let noise = pick(sample, n, .5); noise = Math.max(.012, pick(sample, n, .7)-noise);
  const dark = pick(sample, n, .985), cut = clamp(dark*.42, Math.max(.07, noise*4), .3);
  const raw = new Uint8Array(w*h);
  for(let i=0; i<w*h; i++) raw[i] = res[i] > cut ? 1 : 0;

  const inBox = i=>{ const x = i%w, y = (i/w)|0; return x>=box.x && x<box.x+box.w && y>=box.y && y<box.y+box.h; };
  const mask = new Uint8Array(w*h); let count = 0;
  if(brush) for(let i=0; i<w*h; i++) mask[i] = brush[i];
  else components(raw, w, h, list=>{
    if(list.length < 4) return;
    let inside = 0; for(const i of list) if(inBox(i)) inside++;
    const f = inside/list.length;
    if(!inside) return;
    // a printed line that isn't quite straight leaves thin, pale slivers: those aren't writing
    let lo = 1e9, hi = -1e9, sum = 0, line = 0;
    for(const i of list){ const v = ((i/w)|0)-off[i%w]; if(v<lo) lo = v; if(v>hi) hi = v; sum += d[i]; }
    if(hi-lo < 10){ for(let v=Math.max(0,lo-12); v<=Math.min(h-1,hi+12); v++) line = Math.max(line, rows[v]); if(line > .03 && sum/list.length < line*1.7+.04) return; }
    if(f > .6 && list.length < 60000) for(const i of list) mask[i] = 1;            // a letter poking out of the box goes too
    else if(f > .15 || inside > box.w*box.h*.12) for(const i of list) if(inBox(i)) mask[i] = 1;
  });
  for(let i=0; i<w*h; i++) count += mask[i];
  const found = !brush && dark > .1 && count > Math.max(25, box.w*box.h*.002);

  // measure the old writing so new words can match it
  const ink = {found, colour:null, stroke:0, baseline:null, xHeight:0};
  if(found){
    ink.stroke = strokeWidth(mask, w, h);
    const s = [0,0,0]; let c = 0; const lim = cut + (dark-cut)*.8;
    for(let i=0; i<w*h; i++) if(mask[i] && res[i] > lim){ for(let k=0;k<3;k++) s[k] += rat[i*3+k]; c++; }
    if(c) ink.colour = s.map(v=>clamp(v/c, .02, 1));
    const prof = new Float32Array(h), sm = new Float32Array(h);
    for(let i=0; i<w*h; i++) if(mask[i]){ const v = ((i/w)|0) - off[i%w]; if(v>=0 && v<h) prof[v]++; }
    const q = Math.max(1, Math.round(ink.stroke*.4)); let top = 0;
    for(let v=0; v<h; v++){ let a = 0, m = 0; for(let j=-q; j<=q; j++) if(v+j>=0 && v+j<h){ a += prof[v+j]; m++; } sm[v] = a/m; top = Math.max(top, sm[v]); }
    const runs = []; for(let v=0; v<h; v++) if(sm[v] > top*.4){ let e = v; while(e+1<h && sm[e+1] > top*.4) e++; runs.push([v,e]); v = e; }
    const long = Math.max(...runs.map(r=>r[1]-r[0])), run = runs.find(r=>r[1]-r[0] >= long*.6);
    ink.baseline = run[1]+1; ink.xHeight = Math.max(4, run[1]-run[0]+1 - ink.stroke*.15);
  }
  // nearest printed line inside the box, for writing in blank space
  let rule = null, rb = .03;
  for(let v=Math.max(1,Math.round(box.y+box.h*.3)); v<Math.min(h-1, box.y+box.h); v++) if(rows[v] > rb && rows[v] >= rows[v-1] && rows[v] >= rows[v+1]){ rb = rows[v]; rule = v; }

  // rebuild the paper
  const patch = new Uint8ClampedArray(w*h*4);
  if(count){
    const r = brush ? 1 : Math.max(2, Math.round(ink.stroke*.45)), hole = grow(mask, w, h, r), avoid = grow(raw, w, h, Math.max(2, r-1));
    const NEAR = 26, FAR = 260, sumL = [0,0,0], sumR = [0,0,0];
    const good = (x,v)=>{ const i = at(x,v); return i>=0 && !hole[i] && !avoid[i] && cols[colOf(x,(i/w)|0)] < .06 ? i : -1; };
    let seed = 12345; const rnd = ()=> (seed = (seed*1103515245+12345)&0x7fffffff)/0x7fffffff;
    for(let v=-Math.max(...off)-1; v<h-Math.min(...off)+1; v++) for(let x=0; x<w; x++){
      let i = at(x,v); if(i<0 || !hole[i]) continue;
      let e = x; while(e+1<w){ const j = at(e+1,v); if(j<0 || !hole[j]) break; e++; }
      const L = [], R = []; let dl = 0, dr = 0;
      for(let k=1; k<FAR && L.length<NEAR && x-k>=0; k++){ const j = good(x-k,v); if(j>=0){ L.push(j); dl += k; } }
      for(let k=1; k<FAR && R.length<NEAR && e+k<w; k++){ const j = good(e+k,v); if(j>=0){ R.push(j); dr += k; } }
      const all = L.concat(R);
      const mean = (list,out)=>{ for(let k=0;k<3;k++){ let s = 0; for(const j of list) s += rat[j*3+k]; out[k] = list.length ? s/list.length : 1-rows[clamp(v,0,h-1)]; } };
      mean(L.length ? L : R, sumL); mean(R.length ? R : L, sumR);
      for(let xx=x; xx<=e; xx++){
        i = at(xx,v); const u = L.length && R.length ? (xx-x+1)/(e-x+2) : .5, y = (i/w)|0, cl = cols[colOf(xx,y)], up = 1-(cl > .025 ? cl : 0);   // redraw upright grid lines
        const src = all.length ? all[(rnd()*all.length)|0] : -1, side = src>=0 && L.length && src === L[L.indexOf(src)] ? sumL : sumR;
        for(let k=0;k<3;k++){ const grain = src>=0 ? (rat[src*3+k]-side[k])*.8 : 0; patch[i*4+k] = (sumL[k]*(1-u)+sumR[k]*u + grain)*up*light(xx,y,k); }
        patch[i*4+3] = 255;
      }
      x = e;
    }
    // soften the seam by one pixel
    for(let y=1; y<h-1; y++) for(let x=1; x<w-1; x++){ const i = y*w+x; if(hole[i] && !(hole[i-1] && hole[i+1] && hole[i-w] && hole[i+w])) patch[i*4+3] = 150; }
  }
  return {patch, slope:t, ink, rule, count};
}
window.QalamErase = {erase, strokeWidth};
})();
