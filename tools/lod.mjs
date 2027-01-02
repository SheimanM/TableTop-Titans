// lod.mjs <game folder>: makes simpler versions of every skinned model in src/assets and writes them to src/assets/simpler.bin.gz.
// Run it again whenever a model has changed.
// The bosses are not in it: there is only ever one of them, and it is large on screen.
// They are only lists of triangles between points the model already has, so colors and moves fit by themselves.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { PNG } from 'pngjs';
import { MeshoptSimplifier as S } from 'meshoptimizer';
await S.ready;
const root = process.argv[2];
const soldiers = ['footman', 'dreadsworn', 'spearman', 'spearorc', 'archer', 'archorc', 'cavalry', 'cavalorc', 'ram', 'raider', 'wolfrider', 'axethrower', 'mauler', 'bogwitch', 'frostmage', 'sapper', 'hurler', 'golem', 'stalker', 'drummer', 'shieldbearer', 'drake', 'goblin', 'brute', 'worker', 'peon'];
const names = [...soldiers, 'bram', 'brannoc', 'caelia', 'edric', 'ellewyn', 'fenra', 'grusk', 'hookmaw', 'ignara', 'isolde', 'kiru', 'lyris', 'marrow', 'morwen', 'pim', 'sythar', 'torrgar', 'vesper', 'vorgath', 'zephon'];
if (process.argv[3]) names.splice(0, names.length, ...process.argv[3].split(','));
const WINGED = ['caelia', 'sythar'];
const png = (f) => PNG.sync.read(readFileSync(`${root}/src/assets/${f}.png`));
const charts = { wardens: png('wardens'), soldiers: png('soldiers-blue') };
const TYPES = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
const WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** What nobody ever sees is left out, or it pokes through where the shape gets simpler. hidden.py finds it. */
function shown(name, idx) {
  let hid; try { hid = new Set(JSON.parse(readFileSync(`${process.env.HIDDEN}/${name}.json`))); } catch { return idx; }
  return idx.filter((_, i) => !hid.has(Math.floor(i / 3)));
}
function read(name) {
  const b = gunzipSync(readFileSync(`${root}/src/assets/${name}.glb.gz`));
  const l = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + l));
  const bin = b.subarray(28 + l);
  const get = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], [T, top] = TYPES[a.componentType], w = WIDE[a.type];
    const step = v.byteStride ?? w * T.BYTES_PER_ELEMENT, out = new Float64Array(a.count * w);
    const d = new DataView(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0));
    const f = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < w; k++) out[i * w + k] = d[f](i * step + k * T.BYTES_PER_ELEMENT, true) / (a.normalized ? top : 1);
    return out;
  };
  const p = j.meshes[0].primitives[0];
  return { pos: get(p.attributes.POSITION), nor: get(p.attributes.NORMAL), uv: get(p.attributes.TEXCOORD_0), uv1: p.attributes.TEXCOORD_1 === undefined ? (['footman', 'spearman'].includes(name) ? get(p.attributes.TEXCOORD_0) : null) : get(p.attributes.TEXCOORD_1), idx: shown(name, Uint32Array.from(get(p.indices))) };
}

const tri = (pos, a, b, c) => {
  const u = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]), v = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
  return n.map((x) => x / l);
};

function islands(pos, uv1, idx) {
  const n = pos.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), at = new Map();
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) {
    const k = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]].map((x) => Math.round(x * 20000)).join() + '|' + Math.round(uv1[i * 2] * 8000) + ',' + Math.round(uv1[i * 2 + 1] * 8000);
    if (at.has(k)) up[top(i)] = top(at.get(k)); else at.set(k, i);
  }
  for (let t = 0; t < idx.length; t += 3) { up[top(idx[t + 1])] = top(idx[t]); up[top(idx[t + 2])] = top(idx[t]); }
  const of = Int32Array.from({ length: n }, (_, i) => top(i));
  return (i) => of[i];
}

/** For painted models. Where the picture is cut, both sides of the cut stay together and the cut keeps its course, so each triangle still shows its own part of the picture. */
function whole({ pos, nor, uv1, idx }, goal, most, loose) {
  const n = pos.length / 3, known = new Map(), to = new Uint32Array(n), kin = [], spots = [], extra = [];
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 20000)).join() + '|' + Math.round(uv1[i * 2] * 16000) + ',' + Math.round(uv1[i * 2 + 1] * 16000);
    let at = known.get(key);
    if (at === undefined) { known.set(key, (at = kin.length)); kin.push([]); spots.push(...pos.subarray(i * 3, i * 3 + 3)); extra.push(uv1[i * 2], uv1[i * 2 + 1]); }
    kin[at].push(i); to[i] = at;
  }
  const [out, error] = S.simplifyWithAttributes(idx.map((i) => to[i]), Float32Array.from(spots), 3, Float32Array.from(extra), 2, [loose, loose], null, goal, most, ['Prune']);
  const full = new Uint32Array(out.length);
  for (let t = 0; t < out.length; t += 3) {
    const f = tri(pos, ...[0, 1, 2].map((k) => kin[out[t + k]][0]));
    for (let k = 0; k < 3; k++) { let top = -2; for (const i of kin[out[t + k]]) { const d = nor[i * 3] * f[0] + nor[i * 3 + 1] * f[1] + nor[i * 3 + 2] * f[2]; if (d > top) [full[t + k], top] = [i, d]; } }
  }
  return [full, error];
}

function simpler({ pos, nor, uv, uv1, idx }, chart, share, colored, most) {
  if (uv1) {
    const goal = Math.floor((idx.length / 3) * share) * 3, kept = whole({ pos, nor, uv1, idx }, goal, Math.min(most, share < 0.25 && colored ? 0.035 : most), 0.5);
    console.log('   whole', kept[0].length / 3, 'of', goal / 3);
    if (kept[0].length < goal * (process.env.SLACK ?? 2.5)) return kept;
  }
  const n = pos.length / 3;
  const color = (i) => {
    const wrap = (x) => x - Math.floor(x);
    const x = Math.min(chart.width - 1, Math.floor(wrap(uv[i * 2]) * chart.width)), y = Math.min(chart.height - 1, Math.floor(wrap(uv[i * 2 + 1]) * chart.height));
    return [0, 1, 2].map((k) => chart.data[(y * chart.width + x) * 4 + k] / 255);
  };
  // One point for every place, or for every place and color.
  const known = new Map(), kin = [], to = new Uint32Array(n);
  const spots = [], tints = [];
  for (let i = 0; i < n; i++) {
    const c = color(i);
    const key = [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 20000)).join() + (colored ? '|' + Math.floor(uv[i * 2] * 32) + ',' + Math.floor(uv[i * 2 + 1] * 4) : '');
    let at = known.get(key);
    if (at === undefined) { known.set(key, (at = kin.length)); kin.push([]); spots.push(...pos.subarray(i * 3, i * 3 + 3)); tints.push(...c); }
    kin[at].push(i);
    to[i] = at;
  }
  const welded = idx.map((i) => to[i]);
  const goal = Math.floor((idx.length / 3) * share) * 3;
  const args = [Float32Array.from(spots), 3];
  let [out, error] = colored
    ? S.simplifyWithAttributes(welded, ...args, Float32Array.from(tints), 3, [0.6, 0.6, 0.6], null, goal, most, ['Permissive', 'Prune'])
    : S.simplify(welded, ...args, goal, most, ['Permissive', 'Prune']);
  // Of the points in one place, take the one that faces the way the new triangle does. All three have to have the same color:
  // between two colors a triangle would show everything that lies between them on the chart.
  // By hand painted models have many islands in their picture, and a triangle has to stay within one of them.
  const cell = uv1 ? islands(pos, uv1, idx) : (i) => Math.floor(uv[i * 2] * 32) + 32 * Math.floor(uv[i * 2 + 1] * 4);
  const spot = (i) => [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 20000)).join();
  const placed = new Map(), painted = new Map();
  for (let i = 0; i < n; i++) { const [a, c] = [spot(i), cell(i)]; (placed.get(a) ?? placed.set(a, []).get(a)).push(i); (painted.get(c) ?? painted.set(c, []).get(c)).push(i); }
  const full = new Uint32Array(out.length);
  let moved = 0, widest = 0; // corners that had to go far to find their color
  for (let t = 0; t < out.length; t += 3) {
    const at = [0, 1, 2].map((k) => kin[out[t + k]][0]);
    const f = tri(pos, ...at);
    const facing = (list) => { let best = list[0], top = -2; for (const i of list) { const d = nor[i * 3] * f[0] + nor[i * 3 + 1] * f[1] + nor[i * 3 + 2] * f[2]; if (d > top) [best, top] = [i, d]; } return best; };
    const all = at.map((i) => placed.get(spot(i)));
    const own = at.map((_, k) => cell(facing(kin[out[t + k]])));
    const has = (k, c) => all[k].some((i) => cell(i) === c);
    const score = (c) => [0, 1, 2].reduce((sum, k) => sum + (has(k, c) ? 10 : 0) + (own[k] === c ? 1 : 0), 0);
    // Where a corner has no point of a color, the nearest one that has it. Take the color that moves the corners the least.
    const nearest = (k, c) => {
      const same = all[k].filter((i) => cell(i) === c);
      if (same.length) return [facing(same), 0];
      let near = at[k], far = Infinity;
      for (const i of painted.get(c)) { const d = Math.hypot(...[0, 1, 2].map((j) => pos[i * 3 + j] - pos[at[k] * 3 + j])); if (d < far) [near, far] = [i, d]; }
      return [near, far];
    };
    let best = null, far = Infinity;
    for (const c of [...new Set(all.flat().map(cell))].sort((a, b) => score(b) - score(a))) {
      const way = [0, 1, 2].map((k) => nearest(k, c)), worst = Math.max(...way.map(([, d]) => d));
      if (worst < far) [best, far] = [way, worst];
      if (far < 0.12) break;
    }
    for (let k = 0; k < 3; k++) full[t + k] = best[k][0];
    if (far >= 0.12) { moved++; widest = Math.max(widest, far); }
  }
  if (moved) console.log('  moved far', moved, widest.toFixed(2));
  return [full, error];
}

const bytes = [];
const put = (x) => { x = Math.round(x) >>> 0; while (x > 127) { bytes.push((x & 127) | 128); x >>>= 7; } bytes.push(x); };
put(names.length);
for (const name of names) {
  const m = read(name), warden = !soldiers.includes(name), total = m.idx.length / 3;
  const chart = warden ? charts.wardens : charts.soldiers;
  const share = (n) => Math.min(1, n / total);
  const levels = [
    simpler(m, chart, warden ? (total > 10000 ? 0.36 : 0.7) : 0.42, true, 0.02),
    // Wings are hundreds of thin feathers, which fall apart with too few triangles.
    simpler(m, chart, warden ? share(WINGED.includes(name) ? 8000 : ['bram', 'ellewyn', 'pim'].includes(name) ? 8000 : total > 10000 ? 5000 : 3000) : share(1100), true, 0.06),
    simpler(m, chart, warden ? share(2600) : share(700), false, 0.08),
  ];
  console.log(name, total, levels.map(([l, e]) => `${l.length / 3} (${(e * 100).toFixed(1)}%)`).join('  '));
  put(name.length); for (const c of name) put(c.charCodeAt(0));
  put(m.pos.length / 3); // so that the game can tell when these no longer fit the model
  put(levels.length);
  for (const [l] of levels) {
    put(l.length);
    let was = 0;
    for (const i of l) { const d = i - was; put(d < 0 ? -d * 2 - 1 : d * 2); was = i; }
  }
}
const zipped = gzipSync(Buffer.from(bytes), { level: 9 });
writeFileSync(`${root}/src/assets/simpler.bin.gz`, zipped);
console.log('bytes', zipped.length);
