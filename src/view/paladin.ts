// Edric: the light in the head of his hammer, the words that rise from his book, the star he throws, the holy waves, the crown and the wings that lose their feathers.
import * as THREE from 'three';
import { cutOut } from './brawler';
import { flare, glaze, tiles, type Glaze } from './glaze';
import { HEAVEN, Motes, hallowed } from './seraph';
import { Swarm, hues, pick, sendFirst } from './swarm';

const { lerp, smoothstep } = THREE.MathUtils;
const light = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const HOLY = hues(0xffffff, 0xfff6d8, 0xffe9a0, 0xffd766);
const off = (n: number) => (Math.random() - 0.5) * 2 * n;
const at = new THREE.Vector3();
const more = new THREE.Vector3();
const scale = new THREE.Vector3();
const turned = new THREE.Quaternion();
const swung = new THREE.Quaternion();
const pose = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);
const AHEAD = new THREE.Vector3(0, 0, 1);

/** Several shapes made into one, each in its own place. */
function joined(...parts: THREE.BufferGeometry[]) {
  const [spots, ways]: number[][] = [[], []];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    spots.push(...g.attributes.position.array);
    ways.push(...g.attributes.normal.array);
    g.dispose();
    p.dispose();
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(ways, 3));
}

// ---------------------------------------------------------------- holy particles

/** Specks of light with little crosses among them. Everything holy on the board is drawn with these two. */
export class Holy {
  readonly root = new THREE.Group();
  private specks = new Swarm(1400);
  private crosses = new Swarm(260, false, joined(new THREE.BoxGeometry(0.34, 2, 0.34), new THREE.BoxGeometry(1.24, 0.34, 0.34).translate(0, 0.36, 0)));

  constructor() { this.root.add(this.specks.mesh, this.crosses.mesh); }

  /** How many are due now, at so many a second. */
  take(what: string, rate: number, dt: number) { return this.specks.take(what, rate, dt); }

  /** One particle, a cross one time in `rare`. */
  send(way: (k: number, out: THREE.Vector3) => void, life: number, size: number, rare = 7) {
    if (Math.random() * rare < 1) this.crosses.send(way, life, size * 1.7, HOLY[2]);
    else this.specks.send(way, life, size, pick(HOLY));
  }

  /** Floats up from somewhere, turning a little on its way. */
  rise(x: number, y: number, z: number, high: number, life: number, size: number, wide = 0.3, rare = 7) {
    const [turn, spin] = [Math.random() * 6.3, off(4)];
    this.send((k, out) => out.set(x + Math.cos(turn + spin * k) * wide * k, y + high * k, z + Math.sin(turn + spin * k) * wide * k), life, size, rare);
  }

  /** Flies out in every direction, slowing down. */
  burst(p: THREE.Vector3, count: number, far: number, size: number, life = 0.6) {
    const { x, y, z } = p;
    for (let i = 0; i < count; i++) {
      const w = new THREE.Vector3().randomDirection().multiplyScalar(far * (0.35 + 0.65 * Math.random()));
      this.send((k, out) => { const e = 1 - (1 - k) ** 2; out.set(x + w.x * e, Math.max(0.05 * far, y + w.y * e), z + w.z * e); }, life * (0.7 + 0.6 * Math.random()), size * (0.6 + 0.8 * Math.random()));
    }
  }

  /** A ring of particles that flows outwards over the ground, swelling like a wave. */
  wave(x: number, z: number, from: number, to: number, life: number, size: number, count = 84) {
    const starts = Math.random();
    for (let i = 0; i < count; i++) {
      const [a, late, high] = [((i + starts) / count) * Math.PI * 2, 0.16 * Math.random(), 0.1 + 0.16 * Math.random()];
      this.send((k, out) => {
        const e = Math.max(0, k - late) / (1 - late);
        const r = lerp(from, to, 1 - (1 - e) ** 1.7);
        out.set(x + Math.cos(a + 0.35 * e) * r, to * (0.03 + high * Math.sin(Math.PI * Math.min(1, e * 1.05))), z + Math.sin(a + 0.35 * e) * r);
      }, life * (0.92 + 0.16 * Math.random()), size * (0.6 + 0.8 * Math.random()), 9);
    }
  }

  clear() { this.specks.clear(); this.crosses.clear(); }

  move(dt: number) { this.specks.move(dt); this.crosses.move(dt); }

  dispose() { this.specks.dispose(); this.crosses.dispose(); }
}

/** W: how long after the start each wave leaves him, in seconds, and how long it takes to the edge. */
export const WAVES = [0.12, 0.34, 0.56, 0.78];
export const FLOWS = 0.75;

// ---------------------------------------------------------------- his hammer and his book

/** The moves in which his eyes are on the page. */
const READING = /^(Read|Recite|Litany)/;
/** Seconds into the fall in which the book closes, as in Lapse in edric.py. */
const CLOSES = [0.27, 0.44];
/** And in which he turns to light, from his knees up to his helmet. */
const PARTS = [0.72, 1.6];
/** The highest point of him once he kneels, in the model's own size. */
const KNEELS = 1.35;
/** Numbers on the color chart: the ink, the pages, and the gold and the ruby on the shield. */
const [INK, PAGES, GOLD, DARK_GOLD, RUBY] = [21, 54, 16, 17, 97];

/** Seconds into Q: when the light leaves the hammer. The same as `windup` in wardens.ts. */
export const DAWNS = 0.4;
/** For how long he reads aloud in E and in R. */
const READS: Partial<Record<string, [number, number]>> = { e: [0.15, 1.05], r: [0.1, 1.1] };

export class Paladin {
  private holy = new Holy();
  private glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private aura: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private maul: THREE.Object3D;
  private page: THREE.Object3D;
  /** The middle of the hammer's head, seen from its own bone. */
  private middle = new THREE.Vector3();
  private spell: string | null = null;
  private since = 0;
  private words: { ink: Glaze; page: Glaze; shine: ReturnType<typeof flare> };
  private motes = new Motes();
  private flesh: ReturnType<typeof hallowed>;
  private sun: { gold: Glaze; haze: Glaze; shine: ReturnType<typeof flare> };
  /** How much the words and the sun shine, and for how much longer the shield holds. */
  private read = 0;
  private shone = 0;
  private shields = 0;
  private fallen = 0;
  private age = 0;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private base: THREE.Material) {
    this.maul = body.getObjectByName('maul')!;
    this.page = body.getObjectByName('page') ?? body.getObjectByName('book')!;
    const { shape } = cutOut(skin, 'maul');
    shape.computeBoundingBox();
    shape.boundingBox!.getCenter(this.middle);
    const wide = shape.boundingBox!.getSize(at).length();
    this.glow = new THREE.Mesh(shape, light(0xffe9a0, 0));
    // A little larger than the head itself, around its middle.
    this.glow.scale.setScalar(1.06);
    this.glow.position.copy(this.middle).multiplyScalar(-0.06);
    this.aura = new THREE.Mesh(joined(...[0.36, 0.44, 0.52, 0.6].map((r) => new THREE.SphereGeometry(wide * r, 20, 14))), light(0xffdf80, 0));
    this.aura.position.copy(this.middle);
    this.maul.add(this.glow, this.aura);
    for (const m of [this.glow, this.aura]) { m.raycast = () => {}; m.userData.own = true; m.visible = false; m.frustumCulled = false; }
    body.add(this.holy.root, this.motes.mesh);
    this.flesh = hallowed(base);
    this.words = this.book();
    this.sun = this.shield();
  }

  /** `seconds` is how long the shield of his E lasts. */
  cast(slot: string, seconds = 4) { this.spell = slot; this.since = 0; if (slot === 'e') this.shields = seconds; }

  /** The shield of his E has been used up. */
  spent() { this.shields = 0; }

  calm() {
    this.spell = null;
    this.shields = this.fallen = this.read = this.shone = 0;
    this.whole();
  }

  /** Where the head of the hammer is on the board right now. */
  head(out = new THREE.Vector3()) { this.maul.updateWorldMatrix(true, false); return this.maul.localToWorld(out.copy(this.middle)); }

  /** Call each frame after the moves. */
  move(dt: number, down: boolean, clip = '') {
    const before = this.since;
    this.since += dt;
    if (down) this.spell = null;
    const t = this.since;
    const unit = this.body.getWorldScale(scale).x;
    const hot = this.spell === 'q' ? smoothstep(t, 0, DAWNS * 0.75) * (1 - smoothstep(t, DAWNS + 0.05, DAWNS + 0.45)) : 0;
    this.glow.visible = this.aura.visible = hot > 0.01;
    this.glow.material.opacity = 0.85 * hot;
    this.aura.material.opacity = (0.075 + 0.015 * Math.sin(t * 38)) * hot;
    this.aura.scale.setScalar(0.75 + 0.35 * hot);
    if (this.spell === 'q' && t < DAWNS) for (let n = this.holy.take('dawn', 190, dt); n > 0; n--) {
      // Drawn in from all around, and following the hammer as it swings.
      const w = new THREE.Vector3().randomDirection().multiplyScalar(unit * (0.35 + 0.25 * Math.random()));
      this.holy.send((k, out) => { this.head(out).addScaledVector(w, (1 - k) ** 1.5); }, 0.22 + 0.12 * Math.random(), 0.02 * unit, 14);
    }
    if (this.spell === 'q' && before < DAWNS && t >= DAWNS) this.holy.burst(this.head(at), 34, 0.6 * unit, 0.02 * unit, 0.45);
    const reads = this.spell && READS[this.spell];
    if (reads && t > reads[0] && t < reads[1]) for (let n = this.holy.take('words', 70, dt); n > 0; n--) {
      this.page.getWorldPosition(at);
      this.holy.rise(at.x + off(0.13 * unit), at.y, at.z + off(0.09 * unit), unit * (0.45 + 0.45 * Math.random()), 0.7 + 0.5 * Math.random(), 0.013 * unit, 0.12 * unit, 6);
    }
    this.shine(dt, down, clip, unit);
    this.holy.move(dt);
  }

  /** The words in the book and the sun on the shield. */
  private shine(dt: number, down: boolean, clip: string, unit: number) {
    this.age += dt;
    const was = this.fallen;
    this.fallen = down ? was + dt : 0;
    this.shields = down ? 0 : Math.max(0, this.shields - dt);
    const ease = (from: number, to: number, seconds: number) => from + Math.max(-dt / seconds, Math.min(dt / seconds, to - from));

    const dying = down ? 1.4 * smoothstep(this.fallen, 0, 0.08) * (1 - smoothstep(this.fallen, CLOSES[0], CLOSES[1])) : 0;
    this.read = down ? 0 : ease(this.read, READING.test(clip) ? 1 : 0, 0.35);
    const lit = Math.max(this.read, dying);
    for (const g of [this.words.ink, this.words.page]) { g.lit.value = Math.min(1, lit); g.age.value = this.age; g.mesh.visible = lit > 0.004; }
    this.words.shine.show(this.read * (0.2 + 0.04 * Math.sin(this.age * 3)) + 1.05 * dying);
    this.page.getWorldPosition(at);
    if (this.read > 0.5) for (let n = this.holy.take('letters', 9, dt); n > 0; n--) this.holy.rise(at.x + off(0.12 * unit), at.y, at.z + off(0.08 * unit), unit * (0.16 + 0.16 * Math.random()), 0.9 + 0.5 * Math.random(), 0.008 * unit, 0.05 * unit, 9);
    // The last of the light slips out between the covers and is gone before it gets far.
    if (down && this.fallen > CLOSES[0] && this.fallen < CLOSES[1] + 0.12) for (let n = this.holy.take('last', 110, dt); n > 0; n--) this.holy.rise(at.x + off(0.13 * unit), at.y, at.z + off(0.1 * unit), unit * (0.25 + 0.5 * Math.random()), 0.5 + 0.6 * Math.random(), 0.012 * unit, 0.1 * unit, 6);

    this.shone = down ? 0 : ease(this.shone, this.shields > 0 ? 1 : 0, 0.4);
    for (const g of [this.sun.gold, this.sun.haze]) { g.lit.value = this.shone; g.age.value = this.age; g.mesh.visible = this.shone > 0.004; }
    this.sun.shine.turn.value = this.age * 0.5;
    this.sun.shine.show(this.shone * (0.4 + 0.08 * Math.sin(this.age * 5)));
    this.part(dt, unit);
  }

  /** He has his own paint again. */
  private whole() { if (this.skin.material === this.flesh.paint) this.skin.material = this.base; this.skin.castShadow = true; }

  /** Kneeling, he turns to light from the ground up, and it rises to the heavens, as with Caelia. */
  private part(dt: number, unit: number) {
    const share = smoothstep(this.fallen, PARTS[0], PARTS[1]);
    if (this.fallen > 0) {
      this.skin.material = this.flesh.paint;
      const { dawn, gone, melt } = this.flesh.glow;
      this.body.getWorldPosition(at);
      dawn.value = 0.36 * smoothstep(this.fallen, 0.46, PARTS[0] + 0.1);
      melt.value = 0.35 * unit;
      const front = at.y + lerp(-0.4, KNEELS, share) * unit;
      gone.value = share > 0 ? front : -1e6;
      this.skin.castShadow = share < 0.5;
      if (share > 0 && share < 1) for (let n = this.motes.take('parting', 380, dt); n > 0; n--) {
        // The hammer in front of him and the end of his cape go first, so it is widest near the ground.
        const wide = lerp(0.6, 0.28, share);
        more.set(at.x + off(wide * unit), Math.max(at.y, front) + 0.25 * unit * Math.random(), at.z + off(wide * unit));
        this.motes.toss(more, scale.randomDirection().multiplyScalar(0.16 * unit).setY((0.7 + 1.1 * Math.random()) * unit), 0.6 + 0.7 * Math.random(), (0.012 + 0.02 * Math.random()) * unit, HEAVEN, 0.04 * unit);
      }
    } else this.whole();
    this.motes.move(dt);
  }

  /** The layers of light on the open book. */
  private book() {
    const onPage = (b: string) => b === 'bookl' || b === 'bookr' || b === 'page';
    // The words light up line by line, and the line he is on is the brightest.
    const ink = glaze(this.skin, (t) => t.color === INK && onPage(t.bone), `
      float line = sin(home.z * 46.0 + age * 2.6 + home.x * 7.0) * 0.5 + 0.5;
      tint = mix(vec3(0.93, 0.3, 0.0), vec3(1.0, 0.72, 0.12), line * line);
      shown = lit * (0.8 + 0.2 * line);`, 0.0035);
    const page = glaze(this.skin, (t) => t.color === PAGES && onPage(t.bone), 'tint = vec3(1.0, 0.8, 0.36); shown = lit * (0.2 + 0.05 * sin(age * 2.6));', 0.0015);
    const shine = flare(0xffb040, 0.8);
    this.page.add(shine.mesh);
    return { ink, page, shine };
  }

  /** And those on the sun of his shield. */
  private shield() {
    const mids = tiles(this.skin, (t) => t.bone === 'shield' && t.color === RUBY).map((t) => t.mid);
    const middle = mids.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(mids.length || 1);
    // The rim of the shield stays as it is: only the sun, out to the tips of its rays.
    const rays = (t: { bone: string; color: number; mid: THREE.Vector3 }) => t.bone === 'shield' && (t.color === GOLD || t.color === DARK_GOLD || t.color === RUBY) && Math.hypot(t.mid.x - middle.x, t.mid.z - middle.z) < 0.178;
    const code = (much: string) => `
      float far = length(home.xz - vec2(${middle.x.toFixed(4)}, ${middle.z.toFixed(4)})) / 0.18;
      float beat = 0.5 + 0.5 * sin(age * 5.0 - far * 7.0);
      tint = mix(vec3(1.0, 0.72, 0.18), vec3(1.0, 0.97, 0.78), clamp(1.15 - far + 0.3 * beat, 0.0, 1.0));
      shown = clamp(lit * 2.2 - far * 1.2, 0.0, 1.0) * ${much};`;
    const [gold, haze] = [glaze(this.skin, rays, code('(0.86 + 0.14 * beat)'), 0.002), glaze(this.skin, rays, code('0.35 * (0.6 + 0.4 * beat)'), 0.013, true)];
    const shine = flare(0xffb83a, 1.15, 16);
    const bone = this.body.getObjectByName('shield')!;
    const gems = cutOut(this.skin, 'shield').shape;
    gems.computeBoundingSphere();
    // Where the ruby is, seen from the shield's own bone: straight out from its middle.
    const [p, uv] = [gems.attributes.position, gems.attributes.uv];
    let count = 0;
    for (let i = 0; i < p.count; i++) if (Math.floor(uv.getX(i) * 32) + 32 * Math.floor(uv.getY(i) * 4) === RUBY) { shine.mesh.position.add(more.fromBufferAttribute(p, i)); count++; }
    shine.mesh.position.divideScalar(count || 1);
    bone.add(shine.mesh);
    return { gold, haze, shine };
  }

  dispose() {
    this.holy.dispose();
    this.motes.dispose();
    this.flesh.paint.dispose();
    for (const all of [this.words, this.sun]) for (const part of Object.values(all)) part.dispose();
    this.glow.material.dispose();
    this.aura.geometry.dispose();
    this.aura.material.dispose();
  }
}

// ---------------------------------------------------------------- Q: the star

/** A star of light with four long points, which turns as it flies along +z. */
export function star(wide: number) {
  const ray = (long: number, thin: number) => new THREE.OctahedronGeometry(1, 0).scale(thin, long, thin);
  const root = new THREE.Group();
  const rays = new THREE.Group();
  const add = (to: THREE.Object3D, g: THREE.BufferGeometry, color: number, opacity: number) => { const m = new THREE.Mesh(g, light(color, opacity)); to.add(m); return m; };
  add(rays, joined(ray(wide * 0.95, wide * 0.13), ray(wide * 0.95, wide * 0.13).rotateZ(Math.PI / 2), ray(wide * 0.5, wide * 0.1).rotateZ(Math.PI / 4), ray(wide * 0.5, wide * 0.1).rotateZ(-Math.PI / 4)), 0xfff6d8, 1);
  add(root, new THREE.IcosahedronGeometry(wide * 0.27, 2), 0xffffff, 1);
  add(root, new THREE.IcosahedronGeometry(wide * 0.42, 2), 0xffd766, 0.4);
  const tail = add(root, new THREE.ConeGeometry(wide * 0.38, wide * 2.2, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -wide * 1.1), 0xffdf80, 0.3);
  root.add(rays);
  return { root, show(age: number) { rays.rotation.z = age * 7; tail.scale.z = Math.min(1, 0.05 + age * 4); root.scale.setScalar(Math.min(1, 0.35 + age * 6)); } };
}

// ---------------------------------------------------------------- E: the crown

/** Seconds it takes to come down onto someone, and to fade. */
const SETTLES = 0.55;
/** A golden crown that comes down out of the light and stays above someone's head. `high` is where its lower edge ends up. */
export function crown(seconds: number, high: number, unit = 1) {
  const [R, H] = [1.08 * unit, 0.46 * unit];
  const gold = new THREE.MeshLambertMaterial({ color: 0xffc83a, emissive: 0x9a6a10, transparent: true, side: THREE.DoubleSide, flatShading: true });
  const pale = new THREE.MeshLambertMaterial({ color: 0xfff0b8, emissive: 0xa88a40, transparent: true, flatShading: true });
  const gems = new THREE.MeshLambertMaterial({ color: 0x5ab4ff, emissive: 0x2468c0, transparent: true, flatShading: true });
  const soft = light(0xffe58a, 0.4);
  const beam = light(0xfff0b8, 0);
  const root = new THREE.Group();
  const all = new THREE.Group();
  const [golden, balls, stones]: THREE.BufferGeometry[][] = [[], [], []];
  const band = (r: number, h: number, y: number) => new THREE.CylinderGeometry(r * 1.03, r, h, 32, 1, true).translate(0, y, 0);
  golden.push(band(R, H, H / 2), band(R * 0.93, H, H / 2), ...[0, H].map((y) => new THREE.TorusGeometry(y ? R * 1.0 : R * 0.97, 0.07 * unit, 6, 32).rotateX(Math.PI / 2).translate(0, y, 0)));
  for (let i = 0; i < 8; i++) {
    const [a, tall] = [(i / 8) * Math.PI * 2, i % 2 ? 0.55 : 1];
    const point = new THREE.ConeGeometry(0.36 * unit, 1.0 * tall * unit, 4).scale(1, 1, 0.32).translate(0, H + 0.48 * tall * unit, R);
    // Every other point ends in a cross, those between in a pearl.
    if (i % 2) balls.push(new THREE.IcosahedronGeometry(0.14 * unit, 1).translate(0, H + 1.02 * tall * unit, R).rotateY(a));
    else golden.push(...[[0.15, 0.66, 1.22], [0.46, 0.15, 1.3]].map(([w, h, y]) => new THREE.BoxGeometry(w * unit, h * unit, 0.13 * unit).translate(0, H + y * unit, R).rotateY(a)));
    golden.push(point.rotateY(a));
    stones.push(new THREE.OctahedronGeometry(0.17 * unit, 0).scale(1, 1, 0.5).translate(0, H / 2, R * 1.03).rotateY(a));
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.26 * unit, 8, 32).rotateX(Math.PI / 2).translate(0, H / 2, 0), soft);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.9, R * 1.25, 1, 24, 1, true).translate(0, 0.5, 0), beam);
  all.add(new THREE.Mesh(joined(...golden), gold), new THREE.Mesh(joined(...balls), pale), new THREE.Mesh(joined(...stones), gems), halo);
  root.add(all, shaft);
  const whole = all.children.slice();
  // What it breaks into: pieces of the band, the points and the stones, each where it was.
  const bits = Array.from({ length: BITS }, (_, i) => {
    const a = i * 2.39996;
    const at = new THREE.Vector3(Math.sin(a) * R, (i % 3 ? 0.1 + 0.9 * Math.random() : 1.1 + 0.6 * Math.random()) * H * 1.2, Math.cos(a) * R);
    return { at, go: new THREE.Vector3(Math.sin(a) * (0.5 + Math.random()), 0.3 + 0.9 * Math.random(), Math.cos(a) * (0.5 + Math.random())).multiplyScalar(unit), spin: off(9), turn: off(3), wait: 0.28 * Math.random(), size: (0.13 + 0.13 * Math.random()) * unit, axis: new THREE.Vector3().randomDirection() };
  });
  const rubble = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1).scale(1, 1.3, 0.45), new THREE.MeshLambertMaterial({ color: RUST, emissive: 0x1c140a, transparent: true, flatShading: true }), BITS);
  rubble.frustumCulled = false;
  rubble.raycast = () => {};
  rubble.visible = false;
  all.add(rubble);
  const [metal, dim] = [[gold, pale, gems].map((m) => m.color.clone()), [gold, pale, gems].map((m) => m.emissive.clone())];
  const [NONE, dull] = [new THREE.Color(0), [RUST, new THREE.Color(0x7d7763), new THREE.Color(0x2c3a4c)]];
  return {
    root, life: seconds + CRUMBLES,
    /** It tarnishes for as long as the shield holds, or sooner by how much of that is used up, and then falls to pieces. */
    show(age: number, worn = 0) {
      const down = smoothstep(age, 0, SETTLES);
      const broken = age - seconds;
      const old = Math.max(smoothstep(age, SETTLES, seconds * 0.96), worn);
      all.position.y = lerp(high + 5 * unit, high, down) + 0.1 * Math.sin(Math.min(age, seconds) * 2.2) * unit;
      all.rotation.y = 0.7 * Math.min(age, seconds) + 3 * (1 - down);
      // It shivers just before it gives way.
      all.position.x = broken < 0 && broken > -0.35 ? 0.06 * unit * Math.sin(age * 70) : 0;
      all.scale.setScalar(lerp(1.5, 1, down));
      [gold, pale, gems].forEach((m, i) => { m.opacity = Math.min(1, age * 5); m.color.copy(metal[i]).lerp(dull[i], old); m.emissive.copy(dim[i]).lerp(NONE, old); });
      for (const m of whole) m.visible = broken < 0;
      rubble.visible = broken >= 0;
      if (rubble.visible) bits.forEach((b, i) => {
        const t = Math.max(0, broken - b.wait);
        const fades = 1 - smoothstep(broken, CRUMBLES * 0.7, CRUMBLES);
        shard.compose(at.copy(b.at).addScaledVector(b.go, t).setY(b.at.y + b.go.y * t - 9 * unit * t * t), chip.setFromAxisAngle(b.axis, b.turn + b.spin * t), scale.setScalar(b.size * fades));
        rubble.setMatrixAt(i, shard);
      });
      rubble.instanceMatrix.needsUpdate = true;
      soft.opacity = (0.26 + 0.1 * Math.sin(age * 5) + 0.4 * (1 - down)) * (1 - old) * (broken < 0 ? 1 : 0);
      beam.opacity = 0.42 * Math.min(1, age * 8) * (1 - smoothstep(age, SETTLES * 0.7, SETTLES + 0.35));
      shaft.scale.y = high + 5 * unit;
    },
  };
}
const [BITS, CRUMBLES, RUST] = [44, 0.95, new THREE.Color(0x6b5a34)];
const shard = new THREE.Matrix4();
const chip = new THREE.Quaternion();

// ---------------------------------------------------------------- R: the wings

/** A feather one unit long that hangs down from its quill, bent like a boat. */
function feather() {
  const rows = [[0, 0.02], [0.14, 0.09], [0.45, 0.125], [0.8, 0.095], [1, 0.012]];
  const [spots, tints]: number[][] = [[], []];
  /** A shade darker at the quill, and gold at the tip. */
  const tint = (y: number) => (y > 0.9 ? [1, 0.74, 0.3] : y > 0.75 ? [1, 0.93, 0.76] : [lerp(0.66, 1, y), lerp(0.66, 1, y), lerp(0.72, 1, y)]);
  const bend = (y: number) => 0.16 * (y - 0.4) ** 2;
  rows.slice(1).forEach(([y1, w1], i) => {
    const [y0, w0] = rows[i];
    for (const side of [-1, 1]) {
      const [a, b, c, d] = [[0, -y0, bend(y0)], [side * w0, -y0, bend(y0) - w0 * 0.55], [side * w1, -y1, bend(y1) - w1 * 0.55], [0, -y1, bend(y1)]];
      spots.push(...a, ...b, ...c, ...a, ...c, ...d);
      tints.push(...tint(y0), ...tint(y0), ...tint(y1), ...tint(y0), ...tint(y1), ...tint(y1));
    }
  });
  const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(spots, 3)).setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
  shape.computeVertexNormals();
  return shape;
}

/** Where someone's back is: the place between the shoulders, which way they face, and how large they are next to a warden. */
export interface Back { x: number; y: number; z: number; facing: number; size: number }
/** One feather's place in a wing that faces +z: how far along the arm, how it points, and how long it is. */
interface Quill { along: number; lean: number; long: number; front: number; /** From 0 to 1: how much of the time is over when it comes loose. */ falls: number; color: THREE.Color; side: number }
interface Loose { from: THREE.Vector3; turn: THREE.Quaternion; age: number; life: number; size: number; color: THREE.Color; phase: number; drift: THREE.Vector3 }
interface Winged { id: number; quills: Quill[]; age: number; back: Back; phase: number; next: number; /** Whether they still heal. */ inside: boolean }

/** The arm of a wing: shoulder, elbow, wrist and tip, outwards and up, for someone as large as a warden. */
const ARM = [[0.2, -0.25], [1.25, 0.85], [2.75, 1.5], [3.8, 1.05]];
function arm(k: number, out: { x: number; y: number }) {
  const f = Math.min(2.999, k * 3);
  const [i, r] = [Math.floor(f), f % 1];
  out.x = lerp(ARM[i][0], ARM[i + 1][0], r);
  out.y = lerp(ARM[i][1], ARM[i + 1][1], r);
}
const WHITES = hues(0xffffff, 0xfbf7ec, 0xfff0c8);
/** How long the wings take to open, a feather to come down, and the very last one, which touches the ground just as the healing ends. */
const [OPENS, FALLS, LAST] = [0.45, 1.8, 1.15];
/** How much of its time a feather is in the air. After that it lies there and fades. */
const ALOFT = 0.8;

/** `last` is how much of the time is over when the last one lets go. */
function quills(last: number): Quill[] {
  const all: Quill[] = [];
  for (const side of [-1, 1]) {
    const add = (along: number, lean: number, long: number, front: number, color: THREE.Color) => all.push({ along, lean, long, front, falls: 0, color, side });
    // The long ones fan out from the hand, the shorter ones hang from the arm, and small ones cover where both begin.
    for (let i = 0; i < 9; i++) add(lerp(0.7, 1, i / 8), lerp(0.3, 1.5, (i / 8) ** 1.2), lerp(2.9, 2.5, i / 8), 0, WHITES[i % 3 === 2 ? 2 : 0]);
    for (let i = 0; i < 8; i++) add(lerp(0.05, 0.66, i / 7), lerp(0.04, 0.26, i / 7), lerp(1.9, 2.7, i / 7), 0.03, WHITES[i % 2]);
    for (let i = 0; i < 12; i++) add(lerp(0.02, 0.97, i / 11), lerp(0.1, 1.1, (i / 11) ** 1.6), 1.25, 0.1, WHITES[i % 3]);
  }
  // They let go in no order anyone could see, but evenly over the whole time.
  const order = all.map((_, i) => i).sort(() => Math.random() - 0.5);
  order.forEach((n, i) => { all[n].falls = lerp(0.06, last, (i + Math.random()) / all.length); });
  return all;
}

/** Wings for everyone who heals on hallowed ground. They lose one feather after another, and the last touches the ground when the healing ends. */
export class Wings {
  readonly root = new THREE.Group();
  /** How long to keep this around after the spell. */
  static readonly AFTER = 0.6;
  private people = new Map<number, Winged>();
  /** Until when each of them heals, as far as anyone knows. It lasts a moment longer than their stay. */
  private heals = new Map<number, number>();
  private loose: Loose[] = [];
  private feathers: THREE.InstancedMesh;
  private arms: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private age = 0;

  constructor(private seconds: number, private most = 1500, private unit = 1) {
    this.feathers = new THREE.InstancedMesh(feather(), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true, emissive: 0x827c6a, vertexColors: true }), most);
    this.arms = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0).scale(0.5, 0.5, 0.5), light(0xffe9a0, 0.9), 180);
    this.feathers.setColorAt(0, WHITES[0]);
    for (const m of [this.feathers, this.arms]) { m.count = 0; m.frustumCulled = false; m.raycast = () => {}; m.userData.own = true; this.root.add(m); }
  }

  /** Who has wings from now on. Those who left let go of all they had. */
  give(ids: Iterable<number>, back: (id: number) => Back | null) {
    for (const p of this.people.values()) p.inside = false;
    for (const id of ids) {
      this.heals.set(id, this.age + 0.8);
      const known = this.people.get(id);
      if (known) { known.inside = true; continue; }
      const where = back(id);
      if (where) this.people.set(id, { id, quills: quills(1 - LAST / this.seconds).filter((q) => q.falls > this.age / this.seconds), age: 0, back: { ...where }, phase: Math.random() * 6.3, next: 0, inside: true });
    }
  }

  /** `sees` tells whether they can be seen at all. */
  move(dt: number, back: (id: number) => Back | null, fresh?: (p: THREE.Vector3) => void) {
    this.age += dt;
    const share = this.age / this.seconds;
    let [n, arms] = [0, 0];
    const draw = (color: THREE.Color) => { if (n < this.most) { this.feathers.setMatrixAt(n, pose.compose(at, turned, scale)); this.feathers.setColorAt(n++, color); } };
    const joint = { x: 0, y: 0 };
    for (const p of this.people.values()) {
      const now = back(p.id);
      if (now) Object.assign(p.back, now, { size: p.back.size });
      p.age += dt;
      const { x, y, z, facing, size } = p.back;
      const s = size * this.unit;
      const open = 1 - (1 - Math.min(1, p.age / OPENS)) ** 3;
      const beat = Math.sin(p.phase + p.age * 2.6);
      const [cos, sin] = [Math.cos(facing), Math.sin(facing)];
      /** From a place on a wing to one on the board. The tips are swept back. */
      const put = (side: number, ox: number, oy: number, oz: number) => {
        const lift = (0.09 * beat - 0.55 * (1 - open)) * 1;
        const [rx, ry] = [ox * Math.cos(lift) - oy * Math.sin(lift), ox * Math.sin(lift) + oy * Math.cos(lift)];
        const [lx, lz] = [side * rx * lerp(0.2, 0.93, open), oz - 0.45 - rx * lerp(0.5, 0.2 + 0.05 * beat, open)];
        at.set(x + (lx * cos + lz * sin) * s, y + ry * lerp(0.6, 1, open) * s, z + (-lx * sin + lz * cos) * s);
      };
      const kept = p.quills.filter((q) => p.inside && q.falls > share);
      for (const q of p.quills) {
        arm(q.along, joint);
        put(q.side, joint.x, joint.y, q.front);
        const lean = q.side * (q.lean * lerp(0.25, 1, open) + 0.09 * beat);
        turned.setFromAxisAngle(UP, facing).multiply(swung.setFromAxisAngle(UP, q.side * 0.22)).multiply(swung.setFromAxisAngle(AHEAD, lean)).multiply(swung.setFromAxisAngle(ACROSS, 0.12));
        const long = q.long * s * lerp(0.35, 1, open);
        if (p.inside && q.falls > share) { scale.setScalar(long); draw(q.color); continue; }
        // It lets go.
        this.loose.push({ from: at.clone(), turn: turned.clone(), age: 0, life: Math.max(0.5, Math.min(FALLS * (0.8 + 0.4 * Math.random()), this.seconds - this.age)) / ALOFT, size: long, color: q.color, phase: Math.random() * 6.3, drift: new THREE.Vector3(off(0.8), 0, off(0.8)).multiplyScalar(s) });
        fresh?.(at);
      }
      p.quills = kept;
      // A line of light holds them. It goes with the last feathers.
      const bright = Math.min(1, open * 1.2, kept.length / 14);
      if (kept.length && arms < 174) for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
        put(side, ARM[i][0], ARM[i][1], 0.12);
        more.copy(at);
        put(side, ARM[i + 1][0], ARM[i + 1][1], 0.12);
        const long = more.distanceTo(at);
        turned.setFromUnitVectors(UP, scale.subVectors(at, more).normalize());
        at.lerp(more, 0.5);
        this.arms.setMatrixAt(arms++, pose.compose(at, turned, scale.set(0.3 * s * bright, long * 1.12, 0.3 * s * bright)));
      }
      if (!kept.length) this.people.delete(p.id);
    }
    this.loose = this.loose.filter((f) => {
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) return false;
      // Slow at first, then to and fro all the way down, and flat on the ground at the end.
      const down = Math.min(1, k / ALOFT) ** 1.25;
      const sway = Math.sin(f.phase + f.age * 4.2) * Math.min(1, k * 4) * (1 - smoothstep(down, 0.85, 1));
      at.copy(f.from).addScaledVector(f.drift, down);
      at.x += sway * 0.28 * f.size;
      at.y = lerp(f.from.y, 0.14 * this.unit, down);
      turned.copy(f.turn).premultiply(swung.setFromAxisAngle(AHEAD, sway * 0.7)).slerp(swung.setFromAxisAngle(ACROSS, Math.PI / 2 + sway * 0.4).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, f.phase)), smoothstep(k, 0.05, 0.5));
      scale.setScalar(f.size * Math.min(1, (1 - k) * 6) * lerp(1, 0.72, Math.min(1, k * 3)));
      draw(f.color);
      return true;
    });
    this.feathers.count = n;
    this.arms.count = arms;
    if (n) { sendFirst(this.feathers.instanceMatrix, n * 16); sendFirst(this.feathers.instanceColor!, n * 3); }
    if (arms) sendFirst(this.arms.instanceMatrix, arms * 16);
  }

  /** Whether the wings and the feathers show that someone heals. */
  shows(id: number) { return this.age < (this.heals.get(id) ?? 0); }

  dispose() { for (const m of [this.feathers, this.arms]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
