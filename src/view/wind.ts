// Kiru: the blade of wind that leaves an overhead slash, the orb of wind around him, the mirror image that runs after him and the whirlwind that lifts people.
import * as THREE from 'three';
import { slash } from './brawler';
import type { Act } from './captain';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** Seconds into W at which the guard meets the scabbard, and into Q at which the slash comes down. They fit the moves in kiru.py. */
export const [CLICKS, CUTS] = [0.42, 0.3];

const WIND = hues(0xffffff, 0xf2ecff, 0xdccbff, 0xc9b0ff, 0xb48cff);
const PHANTOM = hues(0xf0dcff, 0xd9a8ff, 0xb46bff, 0x9340f0, 0x6d35c4);

const spot = new THREE.Vector3();
const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;
/** A thin flake that lies along its path, for anything that rushes by. */
const flake = () => new THREE.OctahedronGeometry(1, 0).scale(0.42, 3.2, 0.42);
const streaks = (most: number) => { const s = new Swarm(most, true, flake()); s.carried = true; return s; };
const flakes = (most: number) => { const s = new Swarm(most); s.carried = true; return s; };

/** Q: the phantom of a blade, standing on its point as wide as the slash was high. It flies wherever `at` says, and falls to pieces once that is null. */
export function phantomBlade(at: () => THREE.Vector3 | null, facing: number, big = 1): Act {
  const root = new THREE.Group();
  const [body, wake] = [flakes(520), streaks(420)];
  const moon = new THREE.Group();
  // Two sickles tip to tip make one crescent that bulges ahead.
  const halves = [1, -1].map((s) => {
    const m = slash(3.5 * big, 1.5 * big, 1.25, s > 0 ? 0xd9b4ff : 0xb980ff);
    m.rotation.set(s > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0);
    moon.add(m);
    return m;
  });
  moon.rotation.y = facing - Math.PI / 2;
  root.add(moon, body.mesh, wake.mesh);
  const [dx, dz] = [Math.sin(facing), Math.cos(facing)];
  const last = new THREE.Vector3();
  let [gone, seen] = [0, false];
  const place = (a: number, r: number, side: number, out: THREE.Vector3) => out.set(last.x + dx * Math.cos(a) * r + dz * side, last.y + Math.sin(a) * r, last.z + dz * Math.cos(a) * r - dx * side);
  return { root, life: 2.2, move: (age, dt) => {
    const now = at();
    if (now) { last.copy(now).addScaledVector(spot.set(dx, 0, dz), -2.2 * big); seen = true; }
    else gone += dt;
    const open = Math.min(1, 0.45 + age * 6);
    moon.position.copy(last);
    moon.scale.set(1, open, 1);
    moon.visible = seen;
    for (const m of halves) m.material.opacity = 0.85 * Math.max(0, 1 - gone * 6);
    if (seen && dt > 0 && now) {
      for (let n = body.take('blade', 900, dt); n > 0; n--) {
        const [a, w] = [near(1.2) * open, Math.random()];
        const thick = 1.35 * big * (1 - (a / 1.3) ** 2);
        const [r, side, back] = [3.5 * big - w * w * thick, near(0.16), 0.6 * Math.random()];
        body.send((k, out) => place(a * (1 + 0.1 * k), r - back * k, side, out), 0.16 + 0.12 * Math.random(), (0.09 + 0.12 * Math.random()) * big, pick(PHANTOM));
      }
      for (let n = wake.take('wake', 300, dt); n > 0; n--) {
        const a = near(1.3);
        const [x, y, z] = place(a, 3.1 * big, near(0.5), spot).toArray();
        const [drift, up, far] = [near(1.4), near(0.8), 1 + 3 * Math.random()];
        wake.send((k, out) => out.set(x + dx * far * k + dz * drift * k * k, y + up * k, z + dz * far * k - dx * drift * k * k), 0.25 + 0.3 * Math.random(), 0.07 * big, pick(WIND));
      }
    }
    if (gone > 0 && gone <= dt + 1e-6) for (let i = 0; i < 170; i++) {
      const [x, y, z] = place(near(1.25), 3.3 * big, near(0.2), spot).toArray();
      const [far, side, up] = [1 + 5 * Math.random(), near(2.2), near(1.6)];
      body.send((k, out) => { const o = 1 - (1 - k) ** 2; out.set(x + dx * far * o + dz * side * o, Math.max(0.2, y + up * o), z + dz * far * o - dx * side * o); }, 0.3 + 0.35 * Math.random(), (0.1 + 0.13 * Math.random()) * big, pick(PHANTOM));
    }
    body.move(dt);
    wake.move(dt);
  } };
}

/** W: a ball of wind that turns round someone for as long as `holds` says so. It bursts out of the scabbard after `wait`. */
export function windOrb(at: () => THREE.Vector3 | null, holds: () => boolean, seconds: number, wait = CLICKS, big = 1): Act {
  const root = new THREE.Group();
  const [air, motes] = [streaks(760), flakes(420)];
  const [R, HIGH] = [3.9 * big, 3.7 * big];
  const ribbons = [0, 1, 2, 3, 4].map((i) => {
    const m = slash(R * (1.02 + 0.03 * i), 0.6 * big, 2.7, i % 2 ? 0xe9deff : 0xb98cff);
    m.userData = { tilt: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35 + i * 0.63, i * 1.9, 0)), pace: (i % 2 ? 1 : -1) * (5.2 + i * 0.7) };
    return m;
  });
  root.add(air.mesh, motes.mesh, ...ribbons);
  const axis = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  let faded = 0;
  return { root, life: seconds + wait + 0.6, move: (age, dt) => {
    const p = at();
    root.visible = !!p;
    if (p) root.position.copy(p);
    if (!holds() || age > seconds + wait) faded += dt;
    const show = smoothstep(age, wait, wait + 0.18) * Math.max(0, 1 - faded * 3);
    const grow = lerp(0.35, 1, smoothstep(age, wait, wait + 0.25)) * (1 + faded * 0.6);
    if (show > 0 && dt > 0 && !faded) {
      for (let n = air.take('air', 950, dt); n > 0; n--) {
        // Each follows a circle of its own round the middle.
        axis.randomDirection();
        axis.y = Math.sign(axis.y || 1) * (0.55 + Math.abs(axis.y));
        axis.normalize();
        const u = new THREE.Vector3(-axis.z, 0, axis.x).normalize();
        const v = new THREE.Vector3().crossVectors(axis, u);
        const [start, turn, r] = [round(), 1.8 + 1.5 * Math.random(), R * (0.93 + 0.14 * Math.random())];
        air.send((k, out) => {
          const [c, s] = [Math.cos(start + turn * k) * r * grow, Math.sin(start + turn * k) * r * grow];
          out.set(u.x * c + v.x * s, Math.max(0.15, HIGH + u.y * c + v.y * s), u.z * c + v.z * s);
        }, 0.45 + 0.4 * Math.random(), (0.075 + 0.085 * Math.random()) * big, pick(Math.random() < 0.6 ? WIND : PHANTOM));
      }
      // Dust that it draws up from the ground.
      for (let n = motes.take('dust', 210, dt); n > 0; n--) {
        const [a, up, r] = [round(), (1.5 + 5 * Math.random()) * big, R * (0.9 + 0.3 * Math.random())];
        motes.send((k, out) => { const w = r * Math.sqrt(Math.max(0.1, 1 - (k * up / HIGH - 0.75) ** 2 * 0.7)); out.set(Math.cos(a + 3.4 * k) * w, 0.2 + up * k, Math.sin(a + 3.4 * k) * w); }, 0.6 + 0.5 * Math.random(), (0.07 + 0.09 * Math.random()) * big, pick(PHANTOM));
      }
    }
    for (const m of ribbons) {
      m.visible = show > 0;
      m.position.y = HIGH;
      m.quaternion.copy(m.userData.tilt).multiply(spin.setFromAxisAngle(axis.set(0, 1, 0), age * m.userData.pace));
      m.scale.setScalar(grow);
      m.material.opacity = 0.75 * show;
    }
    air.move(dt);
    motes.move(dt);
  } };
}

/** How long the mirror image needs to get where Kiru is. */
const LAGS = 0.15;
/** E: a likeness made of flakes that does everything `skin` did a moment ago, and comes apart when it has caught up. */
export function mirrorImage(skin: THREE.SkinnedMesh, wide = 1, lasts = 0.42): Act {
  const root = new THREE.Group();
  const [likeness, air] = [flakes(2300), streaks(260)];
  root.add(likeness.mesh, air.mesh);
  const N = 2300;
  const past: Array<{ age: number; at: Float32Array }> = [];
  let shown: Float32Array = new Float32Array(N * 3);
  const life = lasts + 0.5;
  const pose = (age: number) => {
    const at = new Float32Array(N * 3);
    const all = skin.geometry.getAttribute('position').count;
    skin.updateWorldMatrix(true, false);
    for (let i = 0; i < N; i++) skin.getVertexPosition(Math.floor(((i * 0.6180339887) % 1) * all), spot).applyMatrix4(skin.matrixWorld).toArray(at, i * 3);
    past.push({ age, at });
  };
  for (let i = 0; i < N; i++) {
    const [dx, dy, dz, starts] = [near(1.7), 0.4 + 2.2 * Math.random(), near(1.7), 0.35 * Math.random()];
    likeness.send((k, out) => {
      // Past the end of the dash every flake goes its own way.
      const loose = Math.max(0, k * life - lasts - starts * 0.5);
      out.fromArray(shown, i * 3);
      out.x += dx * loose * 2; out.y += dy * loose * 2; out.z += dz * loose * 2;
    }, life * (0.72 + 0.28 * Math.random()), (0.05 + 0.065 * Math.random()) * wide, pick(i % 5 ? PHANTOM : WIND));
  }
  let last: THREE.Vector3 | null = null;
  return { root, life, move: (age, dt) => {
    if (age <= lasts + LAGS || !past.length) pose(age);
    while (past.length > 1 && past[1].age <= age - LAGS) past.shift();
    shown = past[0].at;
    likeness.mesh.visible = age > 0;
    const p = skin.getWorldPosition(spot).clone();
    skin.parent!.getWorldPosition(p);
    if (last && dt > 0 && p.distanceTo(last) > 0.05) for (let n = air.take('air', 420, dt); n > 0; n--) {
      const way = p.clone().sub(last).normalize();
      const [x, y, z, far] = [p.x + near(1.1) * wide, (0.4 + 5.6 * Math.random()) * wide, p.z + near(1.1) * wide, (2 + 4 * Math.random()) * wide];
      air.send((k, out) => out.set(x - way.x * far * k, y, z - way.z * far * k), 0.2 + 0.25 * Math.random(), 0.07 * wide, pick(WIND));
    }
    last = p;
    likeness.move(dt);
    air.move(dt);
  } };
}

/** Seconds that someone needs to rise into a whirlwind. */
const RISES = 0.28;
/** How high it lifts them `age` seconds after it caught them, with `left` to go. */
export const lifted = (age: number, left: number) => (1.7 + 0.22 * Math.sin(age * 5)) * smoothstep(age, 0, RISES) * smoothstep(left, 0, 0.22);

/** R: a whirlwind on a place `radius` wide. It gathers for `wait` seconds and then stands there for `seconds`. */
export function whirlwind(radius: number, wait: number, seconds: number): Act {
  const root = new THREE.Group();
  const [air, motes] = [streaks(1100), flakes(700)];
  const HIGH = 9.5;
  /** Narrow at the foot and wide on top. */
  const wide = (h: number) => radius * (0.34 + 0.58 * (h / HIGH) ** 0.8);
  const bands = Array.from({ length: 9 }, (_, i) => {
    const h = 0.3 + (i / 8) * HIGH * 0.9;
    const m = slash(1, 0.24, 3.6, i % 2 ? 0xe9deff : 0xa678ff);
    m.position.y = h;
    m.rotation.set(near(0.1), round(), near(0.1), 'XYZ');
    m.userData = { h, pace: -(9.5 - i * 0.45), turn: round() };
    return m;
  });
  root.add(air.mesh, motes.mesh, ...bands);
  const end = wait + seconds;
  return { root, life: end + 0.6, move: (age, dt) => {
    const show = smoothstep(age, wait * 0.25, wait) * (1 - smoothstep(age, end, end + 0.35));
    const [gathers, wobble] = [age < wait, (h: number) => 0.35 * Math.sin(age * 5 + h * 0.6)];
    if (dt > 0 && age < end) {
      for (let n = air.take('air', gathers ? 1100 : 1700, dt); n > 0; n--) {
        const [a, h0, turn, up] = [round(), HIGH * Math.random() ** 1.3 * 0.75, 2.6 + 2 * Math.random(), 1.2 + 2.6 * Math.random()];
        const from = gathers ? radius * (0.7 + 0.5 * Math.random()) : 0;
        const off = 0.88 + 0.24 * Math.random();
        air.send((k, out) => {
          const h = gathers ? 0.3 + k * h0 * 0.8 : h0 + up * k;
          const r = gathers ? lerp(from, wide(h) * off, k) : wide(h) * off;
          out.set(Math.cos(a - turn * k) * r + wobble(h) * (h / HIGH), h, Math.sin(a - turn * k) * r);
        }, 0.35 + 0.3 * Math.random(), 0.11 + 0.12 * Math.random(), pick(Math.random() < 0.55 ? WIND : PHANTOM));
      }
      for (let n = motes.take('dust', 420, dt); n > 0; n--) {
        const [a, r, up, turn] = [round(), radius * (0.5 + 0.5 * Math.random()), 1 + 8 * Math.random(), 3 + 2 * Math.random()];
        motes.send((k, out) => { const h = 0.2 + up * k * k; const w = lerp(r, wide(h), Math.min(1, k * 1.6)); out.set(Math.cos(a - turn * k) * w, h, Math.sin(a - turn * k) * w); }, 0.5 + 0.5 * Math.random(), 0.09 + 0.12 * Math.random(), pick(PHANTOM));
      }
    }
    for (const m of bands) {
      const { h, pace, turn } = m.userData;
      m.visible = show > 0;
      m.position.x = wobble(h) * (h / HIGH);
      m.rotation.y = -(turn + age * pace);
      m.scale.setScalar(wide(h) * (gathers ? lerp(1.5, 1, age / wait) : 1 + 0.5 * clamp((age - end) / 0.4, 0, 1)));
      m.material.opacity = 0.62 * show;
    }
    air.move(dt);
    motes.move(dt);
  } };
}
