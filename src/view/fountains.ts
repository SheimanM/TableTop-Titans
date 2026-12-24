// The fountains: a round floor behind each base, ringed by high ground. Good's is an
// angelic circle in marble and gold, Evil's a summoning circle burned into black stone.

import * as THREE from 'three';
import { FOUNTAIN } from '../sim/balance';
import type { Team } from '../sim/map';
import { bake, mat, part } from './models';
import { fogged } from './sight';

const TAU = Math.PI * 2;
const PIXELS = 1024;
/** The outermost line. The stone reaches a little under the slope around it. */
const RING = FOUNTAIN.reach - 0.8;
const EDGE = FOUNTAIN.reach + 0.3;

/** A picture painted in board units, with 0, 0 in the middle. */
function picture(reach: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const c = canvas.getContext('2d')!;
  c.scale(PIXELS / (reach * 2), PIXELS / (reach * 2));
  c.translate(reach, reach);
  c.lineCap = c.lineJoin = 'round';
  draw(c);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const plane = (reach: number, y: number, material: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(reach * 2, reach * 2).rotateX(-Math.PI / 2), material);
  m.position.y = y;
  return m;
};
/** A layer of light on the floor. */
const light = (reach: number, y: number, draw: (c: CanvasRenderingContext2D) => void) =>
  plane(reach, y, fogged(new THREE.MeshBasicMaterial({ map: picture(reach, draw), transparent: true, depthWrite: false, toneMapped: false })));

const circle = (c: CanvasRenderingContext2D, r: number, x = 0, y = 0) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
const line = (c: CanvasRenderingContext2D, points: number[][], close = false) => {
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  if (close) c.closePath();
  c.stroke();
};
const around = (n: number, turn: number, f: (a: number, i: number) => void) => { for (let i = 0; i < n; i++) f(turn + (i / n) * TAU, i); };
const at = (a: number, r: number) => [Math.cos(a) * r, Math.sin(a) * r];
/** The same numbers every time, so both browsers of a match see the same signs. */
const dice = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

/** Draw with a soft glow around every line. */
function glowing(c: CanvasRenderingContext2D, color: string, glow: string, draw: () => void) {
  c.strokeStyle = c.fillStyle = color;
  c.shadowColor = glow;
  c.shadowBlur = 26;
  draw();
  c.shadowBlur = 8;
  draw();
  c.shadowBlur = 0;
}

/** One made-up letter: a stem with a few strokes off it. */
function rune(c: CanvasRenderingContext2D, a: number, r: number, size: number, roll: () => number) {
  c.save();
  c.translate(...(at(a, r) as [number, number]));
  c.rotate(a + Math.PI / 2);
  const [w, h] = [size * 0.36, size * 0.5];
  line(c, [[0, -h], [0, h]]);
  for (let i = 0; i < 2; i++) {
    const y = (roll() - 0.5) * h * 1.4;
    const side = roll() < 0.5 ? -1 : 1;
    if (roll() < 0.6) line(c, [[0, y], [side * w, y + (roll() - 0.5) * h]]);
    else line(c, [[-w, y - w * 0.6], [0, y], [w, y - w * 0.6]]);
  }
  if (roll() < 0.4) circle(c, w * 0.5, 0, roll() < 0.5 ? -h : h);
  c.restore();
}

/** The stone under it all. */
function floor(c: CanvasRenderingContext2D, evil: boolean) {
  const size = EDGE;
  const roll = dice(evil ? 666 : 777);
  c.fillStyle = evil ? '#2a2026' : '#e9e2d0';
  c.fillRect(-size, -size, size * 2, size * 2);
  // Flagstones, each a little lighter or darker.
  const step = size / 6;
  for (let x = -size; x < size; x += step) {
    for (let y = -size; y < size; y += step) {
      c.fillStyle = `rgba(${evil ? '90,60,72' : '176,158,118'},${roll() * (evil ? 0.3 : 0.2)})`;
      c.fillRect(x + 0.06, y + 0.06, step - 0.12, step - 0.12);
    }
  }
  if (evil) {
    // Cracks with embers in them.
    for (let i = 0; i < 26; i++) {
      let [x, y, a] = [(roll() - 0.5) * size * 2, (roll() - 0.5) * size * 2, roll() * TAU];
      const crack = [[x, y]];
      for (let k = 0; k < 5; k++) { a += (roll() - 0.5) * 1.6; x += Math.cos(a) * 1.1; y += Math.sin(a) * 1.1; crack.push([x, y]); }
      c.strokeStyle = '#0d080b'; c.lineWidth = 0.24; line(c, crack);
      c.strokeStyle = '#a02a1c'; c.lineWidth = 0.07; line(c, crack);
    }
  } else {
    // Marble veins.
    c.lineWidth = 0.07;
    for (let i = 0; i < 40; i++) {
      const [x, y] = [(roll() - 0.5) * size * 2, (roll() - 0.5) * size * 2];
      c.strokeStyle = 'rgba(150,138,112,0.35)';
      line(c, [[x, y], [x + roll() * 3, y + roll() * 2], [x + 2 + roll() * 3, y + 1 + roll() * 3]]);
    }
  }
  // A trim along the edge, and a disc of darker or brighter stone for the circle itself.
  c.strokeStyle = evil ? '#5e1f22' : '#c99a35';
  c.lineWidth = 0.35;
  circle(c, EDGE - 0.2);
  const disc = c.createRadialGradient(0, 0, 0, 0, 0, RING);
  for (const [stop, color] of evil ? [[0, '#5a1518e0'], [0.5, '#210d12d0'], [1, '#130b0fd0']] as const : [[0, '#ffffffff'], [0.6, '#fbf3dcd0'], [1, '#f1dfaad0']] as const) disc.addColorStop(stop, color);
  c.fillStyle = disc;
  c.beginPath(); c.arc(0, 0, RING, 0, TAU); c.fill();
}

/** Where the tall ornaments stand, on the high ground around the circle. None block the way to the base. */
const RIM = [0.33, 0.75, 1.17].map((turn) => [Math.cos(turn * Math.PI), Math.sin(turn * Math.PI)]);
const RIM_AT = FOUNTAIN.reach + 2.6;
const RIM_HEIGHT = 3.7;

function summoning(root: THREE.Group): (t: number) => void {
  const [hot, glow] = ['#ff5a3c', '#ff1a10'];
  const roll = dice(1313);
  const still = light(FOUNTAIN.reach, 0.1, (c) => glowing(c, hot, glow, () => {
    c.lineWidth = 0.32;
    circle(c, RING);
    c.lineWidth = 0.16;
    circle(c, RING - 0.6);
    circle(c, RING - 3.6);
  }));
  const letters = light(RING, 0.12, (c) => glowing(c, hot, glow, () => {
    c.lineWidth = 0.17;
    const again = dice(99);
    around(30, 0, (a) => rune(c, a, RING - 2.1, 2, again));
  }));
  const star = light(RING, 0.14, (c) => glowing(c, '#ff7a4a', glow, () => {
    const r = RING - 4.2;
    const tip = (i: number) => at(Math.PI / 2 + (i * TAU * 2) / 5, r);
    c.lineWidth = 0.42;
    line(c, [0, 1, 2, 3, 4].map(tip), true);
    c.lineWidth = 0.16;
    around(5, Math.PI / 2, (a) => { const [x, y] = at(a, r); circle(c, 1.3, x, y); circle(c, 0.5, x, y); });
    circle(c, r * 0.382);
    circle(c, r * 0.3);
    // An eye watches from the middle.
    c.beginPath(); c.moveTo(-2.4, 0); c.quadraticCurveTo(0, -2.3, 2.4, 0); c.quadraticCurveTo(0, 2.3, -2.4, 0); c.stroke();
    c.beginPath(); c.ellipse(0, 0, 0.35, 1.05, 0, 0, TAU); c.fill();
  }));
  root.add(still, letters, star);

  const props = new THREE.Group();
  const stone = mat(0x2b2228);
  const ember = mat(0xff4a2a, { emissive: 0xff2a12, emissiveIntensity: 1.1 });
  const bone = mat(0xcabfa6);
  // Crooked fangs of stone lean in over the circle from the high ground.
  for (const [x, z] of RIM) {
    const [px, pz] = [x * RIM_AT, z * RIM_AT];
    part(props, 'cone', stone, [1, 6.5, 1], [px, RIM_HEIGHT + 3, pz], [-z * 0.4, 0, x * 0.4]);
    part(props, 'cone', stone, [0.6, 3.6, 0.6], [px - z * 1.7, RIM_HEIGHT + 1.5, pz + x * 1.7], [-z * 0.5, 0, x * 0.5]);
    part(props, 'rock', ember, [0.4, 0.55, 0.4], [px - x * 1.3, RIM_HEIGHT + 6.4, pz - z * 1.3]);
  }
  // Candles on skulls, at the points of the star when it comes to rest.
  around(10, Math.PI / 10, (a, i) => {
    const [x, z] = at(a, RING - 0.3);
    if (x > 5 && z < -5) return;
    const tall = 0.8 + roll() * 0.8;
    if (i % 2) part(props, 'ball', bone, [0.55, 0.5, 0.6], [x, 0.4, z]);
    part(props, 'tube', bone, [0.22, tall, 0.22], [x, tall / 2 + 0.6 * (i % 2), z]);
    part(props, 'cone', ember, [0.17, 0.6, 0.17], [x, tall + 0.3 + 0.6 * (i % 2), z]);
  });
  bake(props);
  root.add(props);
  const smoulder = [still, letters, star].map((m) => m.material as THREE.MeshBasicMaterial);
  return (t) => {
    letters.rotation.y = t * 0.12;
    star.rotation.y = -t * 0.05;
    smoulder.forEach((m, i) => { m.opacity = 0.82 + 0.18 * Math.sin(t * 2.1 + i * 1.7); });
  };
}

function angelic(root: THREE.Group): (t: number) => void {
  const [gold, glow] = ['#d99a1c', '#ffd35a'];
  const still = light(FOUNTAIN.reach, 0.1, (c) => glowing(c, gold, glow, () => {
    c.lineWidth = 0.34;
    circle(c, RING);
    c.lineWidth = 0.15;
    circle(c, RING - 0.6);
    circle(c, RING - 3.2);
    // Six wings open from the middle, feather by feather.
    c.lineWidth = 0.13;
    around(6, Math.PI / 6, (a) => {
      for (const side of [-1, 1]) {
        for (let k = 0; k < 6; k++) {
          const end = at(a + side * (0.05 + k * 0.078), 11.4 - k * 0.75);
          const bend = at(a + side * (0.12 + k * 0.13), 7.4 - k * 0.45);
          const start = at(a, 4 + k * 0.1);
          c.beginPath(); c.moveTo(start[0], start[1]); c.quadraticCurveTo(bend[0], bend[1], end[0], end[1]); c.stroke();
        }
      }
    });
  }));
  const letters = light(RING, 0.12, (c) => glowing(c, gold, glow, () => {
    // Long and short rays with small stars between them.
    c.lineWidth = 0.17;
    around(24, 0, (a, i) => {
      const r = RING - 1.9;
      if (i % 2) {
        line(c, [0, 1, 2, 3, 4, 5, 6, 7].map((k) => { const p = at((k / 8) * TAU + a, k % 2 ? 0.28 : 0.85); const m = at(a, r); return [m[0] + p[0], m[1] + p[1]]; }), true);
      } else {
        line(c, [at(a, r - 0.8), at(a, r + 0.8)]);
        circle(c, 0.3, ...(at(a, r) as [number, number]));
      }
    });
  }));
  const rose = light(RING, 0.14, (c) => {
    const pool = c.createRadialGradient(0, 0, 0, 0, 0, 4.2);
    pool.addColorStop(0, 'rgba(190,240,255,0.95)');
    pool.addColorStop(1, 'rgba(120,205,255,0.35)');
    c.fillStyle = pool;
    c.beginPath(); c.arc(0, 0, 4, 0, TAU); c.fill();
    glowing(c, gold, glow, () => {
      c.lineWidth = 0.15;
      circle(c, 4);
      around(8, 0, (a) => circle(c, 1.7, ...(at(a, 1.75) as [number, number])));
      c.lineWidth = 0.2;
      around(12, 0, (a, i) => line(c, [at(a, 4.3), at(a, i % 2 ? 5 : 6.2)]));
    });
  });
  root.add(still, letters, rose);

  const props = new THREE.Group();
  const marble = mat(0xf2ecdc);
  const trim = mat(0xe2b13c, { emissive: 0x9a6a10, emissiveIntensity: 0.5 });
  const shine = mat(0xbfeeff, { emissive: 0x7fdcff, emissiveIntensity: 0.9 });
  // Pillars with raised wings stand on the high ground around the circle.
  for (const [x, z] of RIM) {
    const [px, pz] = [x * RIM_AT, z * RIM_AT];
    part(props, 'tube', trim, [1.15, 1, 1.15], [px, RIM_HEIGHT + 0.4, pz]);
    part(props, 'tube', marble, [0.7, 4.6, 0.7], [px, RIM_HEIGHT + 2.6, pz]);
    part(props, 'tube', trim, [1, 0.35, 1], [px, RIM_HEIGHT + 5, pz]);
    part(props, 'rock', shine, [0.6, 0.95, 0.6], [px, RIM_HEIGHT + 6.2, pz]);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const out = 0.9 + k * 0.45;
        part(props, 'box', marble, [0.3, 2.3 - k * 0.45, 0.12], [px + side * out, RIM_HEIGHT + 6.3 - k * 0.35, pz], [0, 0, -side * (0.35 + k * 0.3)]);
      }
    }
  }
  bake(props);
  // Halos hang in the air over the middle, high enough to walk under.
  const halo = (r: number, y: number) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.13, 6, 48).rotateX(Math.PI / 2), trim);
    m.position.y = y;
    return m;
  };
  const halos = [halo(3.4, 7.4), halo(2.3, 8.3)];
  root.add(props, ...halos);
  const shimmer = [still, letters, rose].map((m) => m.material as THREE.MeshBasicMaterial);
  return (t) => {
    letters.rotation.y = -t * 0.08;
    rose.rotation.y = t * 0.1;
    halos.forEach((h, i) => { h.position.y = 7.4 + i * 0.9 + Math.sin(t * 1.2 + i) * 0.25; h.rotation.set(Math.sin(t * 0.7 + i) * 0.1, 0, Math.cos(t * 0.6 + i) * 0.1); });
    shimmer.forEach((m, i) => { m.opacity = 0.88 + 0.12 * Math.sin(t * 1.5 + i * 2); });
  };
}

/** A low curb where the floor meets the high ground. It stops at both sides of the way out. */
function curb(evil: boolean): THREE.Mesh {
  const r = FOUNTAIN.reach;
  const side = [[r - 0.25, 0], [r - 0.25, 0.85], [r - 0.05, 1.05], [r + 0.6, 1.05], [r + 0.6, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(side, 72, -Math.PI, Math.PI * 1.48).toNonIndexed();
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat(evil ? 0x3a2c33 : 0xe6dcc2, { side: THREE.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** A fountain and the function that keeps it moving, given the time in seconds. */
export function fountainModel(team: Team): { root: THREE.Group; move(t: number): void } {
  const root = new THREE.Group();
  const evil = team === 'evil';
  const base = new THREE.Mesh(
    new THREE.CircleGeometry(EDGE, 96).rotateX(-Math.PI / 2),
    fogged(new THREE.MeshStandardMaterial({ map: picture(EDGE, (c) => floor(c, evil)), roughness: 0.8 })),
  );
  base.position.y = 0.07;
  base.receiveShadow = true;
  root.add(base, curb(evil));
  const move = evil ? summoning(root) : angelic(root);
  // Drawn with the way out towards Evil's base, so Evil's own is turned around.
  if (evil) root.rotation.y = Math.PI;
  move(0);
  return { root, move };
}
