// Run with: node tests/test_circuits.js   (pytest runs it too)
const assert = require("assert"), {parseBlock} = require("../public/static/js/circuits.js");
const read = t=>parseBlock(t.trim().split("\n"));
const q2 = `left: resistor R2 = 1 kΩ
top: resistor R1 = 200 Ω, node A, battery V1 = 8 V, node B, resistor R5 = 440 Ω
middle 1 (A to bottom): resistor R3 = 330 Ω
middle 2 (B to bottom): resistor R4 = 1.2 kΩ
right: resistor R6 = 600 Ω
bottom: wire, ground
polarity: V1 + on right
current: I1 clockwise in left loop, I2 clockwise in centre loop, I3 clockwise in right loop`;
const q4 = `left: source 3 V
top: resistor 1 Ω, node A, resistor 1 Ω
middle (A to bottom): resistor 1 Ω, node B, resistor 1 Ω
branch (B to C): source 2 V, resistor 2 Ω
right: wire, node C, resistor 1 Ω
polarity: 3 V + at top, 2 V + on right
current: I1 clockwise in left loop, I2 clockwise in upper right loop, I3 anticlockwise in lower right loop, I left to right through 2 Ω`;

let c = read(q2);
assert.deepStrictEqual(c.errors, []);
assert.deepStrictEqual(c.mesh.top.map(b=>b.map(p=>p.name)), [["R1"],["V1"],["R5"]]);
assert.deepStrictEqual(c.mesh.lines.map(l=>l.segs[0][0].name), ["R2","R3","R4","R6"]);
assert.strictEqual(c.mesh.top[1][0].signs, "-+");
assert.ok(c.mesh.ground);
assert.deepStrictEqual(c.currents.map(x=>x.loop.bay), [0,1,2]);

c = read(q4);
assert.deepStrictEqual(c.errors, []);
assert.strictEqual(c.size, "large");
assert.strictEqual(c.mesh.loops.length, 3);
assert.deepStrictEqual(c.currents.slice(0,3).map(x=>[x.loop.bay, x.loop.i, x.ccw]), [[0,0,false],[1,0,false],[1,1,true]]);
assert.strictEqual(c.currents[3].part.label, "2 Ω");
assert.strictEqual(c.mesh.across[0].items[0].flip, true);
assert.strictEqual(c.mesh.lines[0].segs[0][0].flip, false);

// one loop, or one plain middle branch, keeps the original layout
c = read("left: battery V1 = 3 V (+ at top)\ntop: resistor R1 = 1 kΩ +-, battery V2 = 0.8 V (+ on right)\nmiddle: bulb L1\ncurrent: I clockwise");
assert.strictEqual(c.mesh, null); assert.strictEqual(c.sides.top[1].signs, "-+"); assert.strictEqual(c.sides.left[0].label, "V1 = 3 V");

// mistakes are explained, and nothing wrong is drawn
for(const [from, to, want] of [
  ["(A to bottom)","(Z to bottom)",/no node Z/], ["node B","node A",/two nodes called A/], ["V1 + on right","V1 + at top",/left or right/],
  ["V1 + on right","V9 + on right",/no part called “V9”/], ["in centre loop","in loop 7",/can’t find/], ["resistor R3","widget R3",/don’t know/]
]){ c = read(q2.replace(from, to)); assert.ok(c.errors.some(e=>want.test(e)), from+" -> "+JSON.stringify(c.errors)); }
for(const [from, to, want] of [["(B to C)","(B to D)",/no node D/], ["wire, node C, ","",/no node C/], ["branch (B to C): source 2 V, resistor 2 Ω\n","",/isn’t joined/]]){
  c = read((to ? q4 : q4.replace(/, 2 V \+ on right|, I left.*$/g, "")).replace(from, to)); assert.ok(c.empty && c.errors.some(e=>want.test(e)), from+" -> "+JSON.stringify(c.errors)); }
console.log("circuits ok");
