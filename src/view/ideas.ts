// What the abilities from sim/ideas.ts leave on the board.

import * as THREE from 'three';
import { isAlive, radiusOf, unitById, type GameState, type Unit } from '../sim/game';
import type { Point, Team } from '../sim/map';
import { abilityOf, has } from '../sim/spells';
import { Drip, jitter, type Fire } from './fire';
import { PLUME } from './seraph';

const paint = (color: number, glow = 0) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, emissive: color, emissiveIntensity: glow });
const [ROCK, DARK, SEED, SPROUT] = [paint(0x8a7460), paint(0x5c4a3c), paint(0xff8cc4, 0.5), paint(0x5ad05a, 0.35)];
const glow = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const RING = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
const STONE = new THREE.DodecahedronGeometry(1);
const BALL = new THREE.IcosahedronGeometry(1, 2);

const put = (g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy = sx, sz = sx) => {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.scale.set(sx, sy, sz);
  o.castShadow = !(m instanceof THREE.MeshBasicMaterial);
  g.add(o);
  return o;
};

/** One of Caelia's own feathers, in gold. */
let feather: THREE.BufferGeometry | null = null;
const GOLD = new THREE.MeshStandardMaterial({ color: 0xffc53a, roughness: 0.35, metalness: 0.35, emissive: 0xffa010, emissiveIntensity: 0.75, side: THREE.DoubleSide, flatShading: true });

interface Thing { root: THREE.Object3D; age: number; move(age: number, dt: number): void }

export class IdeaView {
  private things = new Map<number | string, Thing>();
  private bangs: Array<{ root: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; radius: number }> = [];

  constructor(private scene: THREE.Scene, private fire: Fire, private hands: (id: number) => [THREE.Vector3, THREE.Vector3] | null) {}

  clear() {
    for (const t of this.things.values()) this.scene.remove(t.root);
    for (const b of this.bangs) this.scene.remove(b.root);
    this.things.clear();
    this.bangs = [];
  }

  /** Whether a zone is drawn here, or not at all, instead of the usual way. */
  static owns(state: GameState, z: GameState['zones'][number], team: Team): boolean {
    const a = abilityOf(state.players[z.player], z.slot);
    return !!a.wall || !!a.drops || (!!a.trap && (!z.lands || state.players[z.player].team !== team));
  }

  sync(state: GameState, team: Team, sees: (p: Point) => boolean, position: (id: number) => Point | null) {
    const alive = new Set<number | string>();
    const keep = (key: number | string, shown: boolean, make: () => Omit<Thing, 'age'>) => {
      alive.add(key);
      let t = this.things.get(key);
      if (!t) { this.things.set(key, (t = { ...make(), age: 0 })); this.scene.add(t.root); }
      t.root.visible = shown;
    };
    for (const z of state.zones) {
      if (!IdeaView.owns(state, z, team)) continue;
      const p = state.players[z.player];
      const a = abilityOf(p, z.slot);
      if (a.trap) keep(z.id, p.team === team, () => this.seed(z, a.trap!.radius));
      else if (a.drops) keep(z.id, sees(z), () => this.pickup(z, a.drops!.radius, a.color));
      else if (a.shape?.kind === 'line') { const length = a.shape.range - a.wall!.from; keep(z.id, sees(z), () => this.wall(z, z.turn, length, a.wall!.seconds)); }
    }
    for (const u of state.units) {
      const other = u.fx.tie && isAlive(u) ? unitById(state, u.fx.tie.by) : undefined;
      if (other && isAlive(other) && has(other, 'tie') && u.id < other.id) keep(`tie ${u.id}`, sees(u) || sees(other), () => this.chain(() => [position(u.id), position(other.id)]));
      if (!isAlive(u)) continue;
      if (u.fx.ember) { const n = u.fx.ember.power; keep(`ember ${u.id} ${n}`, sees(u), () => this.dots(u, n, 0xff7a1a, position)); }
      if (u.fx.marked) keep(`mark ${u.id}`, sees(u), () => this.dots(u, 1, 0xb48aff, position));
      const kept = state.players.find((p) => p.heroId === u.id)?.kept;
      if (kept && u.warden === 'caelia') keep(`feathers ${u.id} ${kept}`, sees(u), () => this.feathers(u, kept * 2, position));
      else if (kept) keep(`kept ${u.id}`, sees(u), () => this.charge(u, position));
      if (u.fx.honed) keep(`honed ${u.id}`, sees(u), () => this.honed(u));
      if (u.fx.blight) keep(`blight ${u.id}`, sees(u), () => this.dots(u, 1, 0x9adf3a, position));
      // His wind reaches further than the orb around him.
      if (u.fx.gale) { const reach = u.fx.gale.power; keep(`gale ${u.id}`, sees(u), () => this.follow(u, reach, 0xdccbff, position)); }
      if (u.fx.rime) keep(`rime ${u.id}`, sees(u), () => this.follow(u, 4 + radiusOf(u), 0xa0e4ff, position));
    }
    for (const [key, t] of this.things) if (!alive.has(key)) { this.scene.remove(t.root); this.things.delete(key); }
  }

  bang(at: Point, radius: number) {
    const root = new THREE.Mesh(BALL, glow(0xff8a2a, 0.7));
    root.position.set(at.x, 0.5, at.z);
    this.scene.add(root);
    this.bangs.push({ root, age: 0, radius });
  }

  update(dt: number) {
    for (const t of this.things.values()) { t.age += dt; t.move(t.age, dt); }
    this.bangs = this.bangs.filter((b) => {
      b.age += dt / 0.4;
      b.root.scale.setScalar(b.radius * Math.min(1, 0.3 + b.age));
      b.root.material.opacity = 0.7 * Math.max(0, 1 - b.age);
      if (b.age < 1) return true;
      this.scene.remove(b.root);
      b.root.material.dispose();
      return false;
    });
  }

  private seed(at: Point, radius: number) {
    const root = new THREE.Group();
    root.position.set(at.x, 0, at.z);
    put(root, BALL, SEED, 0, 0.5, 0, 0.55, 0.75, 0.55);
    for (const s of [-1, 1]) put(root, BALL, SPROUT, s * 0.6, 1.25, 0, 0.6, 0.12, 0.28).rotation.z = s * 0.5;
    const ring = put(root, RING, glow(0x6ad05a, 0.6), 0, 0.12, 0, radius);
    return { root, move: (t: number) => { root.scale.setScalar(Math.min(1, 0.2 + t * 3)); ring.scale.setScalar(radius * (1 + 0.06 * Math.sin(t * 3))); } };
  }

  /** Where an axe can be picked up. The axe itself is his own, see stick() in magic.ts. */
  private pickup(at: Point, radius: number, color: number) {
    const root = new THREE.Group();
    root.position.set(at.x, 0, at.z);
    const ring = put(root, RING, glow(color, 0.8), 0, 0.12, 0, radius);
    return { root, move: (t: number) => { ring.scale.setScalar(radius * (0.92 + 0.08 * Math.sin(t * 5))); } };
  }

  private wall(at: Point, turn: number, length: number, seconds: number) {
    const root = new THREE.Group();
    root.position.set(at.x, 0, at.z);
    root.rotation.y = turn;
    const n = Math.round(length / 1.5);
    for (let i = 0; i < n; i++) {
      const wild = (k: number) => Math.abs(Math.sin((i + 1) * k * 12.9898) * 43758.5453) % 1;
      const o = put(root, STONE, i % 3 ? ROCK : DARK, (wild(1) - 0.5) * 0.7, 0.9, (i / (n - 1) - 0.5) * (length - 1.4), 1.1 + wild(2) * 0.4, 2 + wild(3) * 1.5, 1.1 + wild(4) * 0.4);
      o.rotation.set((wild(5) - 0.5) * 0.5, wild(6) * 3, (wild(7) - 0.5) * 0.5);
    }
    return { root, move: (t: number) => { root.position.y = -4 * Math.max(0, 1 - t / 0.18, (t - seconds + 0.3) / 0.3); } };
  }

  /** What ties two enemies together: Morwen's own darkness, streaming from one to the other and back. */
  private chain(ends: () => [Point | null, Point | null]) {
    const root = new THREE.Group();
    const drip = new Drip();
    const bright = new Drip();
    return { root, move: (t: number, dt: number) => {
      const [a, b] = ends();
      if (!a || !b || !root.visible) return;
      const far = Math.hypot(b.x - a.x, b.z - a.z);
      const [sx, sz] = [-(b.z - a.z) / (far || 1), (b.x - a.x) / (far || 1)];
      // Two strands that wind round each other.
      const on = (k: number, strand: number) => {
        const [turn, wide] = [k * far * 0.9 - t * 7 + strand * Math.PI, 0.42 * Math.sin(Math.PI * Math.min(1, Math.max(0, k)))];
        return { x: a.x + (b.x - a.x) * k + sx * Math.cos(turn) * wide, y: 3.5 - Math.sin(k * Math.PI) * 0.9 + Math.sin(turn) * wide, z: a.z + (b.z - a.z) * k + sz * Math.cos(turn) * wide };
      };
      for (let n = drip.take(90 + 42 * far, dt); n > 0; n--) {
        const p = on(Math.random(), n % 2);
        this.fire.toss(p.x + jitter(0.1), p.y + jitter(0.1), p.z + jitter(0.1), jitter(0.5), jitter(0.5), jitter(0.5), { size: 0.46, life: 0.34, ramp: 'void', lift: 0 });
      }
      for (let n = bright.take(26, dt); n > 0; n--) {
        const [k, way] = [Math.random() * 0.7, n % 2 ? 1 : -1];
        const p = on(way > 0 ? k : 1 - k, 0);
        this.fire.toss(p.x, p.y, p.z, ((b.x - a.x) / (far || 1)) * 14 * way, jitter(0.6), ((b.z - a.z) / (far || 1)) * 14 * way, { size: 0.55, life: 0.4, ramp: 'void', lift: 0 });
      }
    } };
  }

  /** Small lights over someone's head, one for each time they were hit. */
  private dots(u: Unit, n: number, color: number, position: (id: number) => Point | null) {
    const root = new THREE.Group();
    for (let i = 0; i < n; i++) put(root, BALL, glow(color, 0.95), (i - (n - 1) / 2) * 1.1, 0, 0, 0.42);
    return { root, move: (t: number) => { const p = position(u.id); if (p) root.position.set(p.x, (u.kind === 'hero' ? 8 : 4) + 0.15 * Math.sin(t * 6), p.z); } };
  }

  /** Sparks of light that circle whoever has saved something up for their next Q. */
  private charge(u: Unit, position: (id: number) => Point | null) {
    const root = new THREE.Group();
    for (let i = 0; i < 6; i++) put(root, BALL, glow(0xffd24a, 0.95), Math.cos((i / 6) * Math.PI * 2) * 2.3, 0.5 * Math.sin(i * 2), Math.sin((i / 6) * Math.PI * 2) * 2.3, 0.26);
    return { root, move: (t: number) => { const p = position(u.id); if (p) root.position.set(p.x, 3.4, p.z); root.rotation.y = t * 4; } };
  }

  /** Two golden feathers circle Caelia for each time Grace has charged her lance. */
  private feathers(u: Unit, n: number, position: (id: number) => Point | null) {
    const root = new THREE.Group();
    feather ??= PLUME().center();
    feather.computeBoundingSphere();
    const size = 1.55 / feather.boundingSphere!.radius;
    const all = Array.from({ length: n }, (_, i) => {
      const m = new THREE.Mesh(feather!, GOLD);
      m.castShadow = true;
      m.scale.setScalar(size);
      root.add(m);
      return { m, turn: (i / n) * Math.PI * 2 };
    });
    return { root, move: (t: number) => {
      const p = position(u.id);
      if (p) root.position.set(p.x, 3.9, p.z);
      for (const { m, turn } of all) {
        const a = turn + t * 1.7;
        m.position.set(Math.cos(a) * 3, 0.35 * Math.sin(t * 2.2 + turn * 2), Math.sin(a) * 3);
        m.rotation.set(0.35 + 0.15 * Math.sin(t * 2 + turn), -a, 0.3, 'YXZ');
        m.scale.setScalar(size * Math.min(1, t * 3));
      }
    } };
  }

  /** Grusk's hands are hot from the axe he has picked up, until he throws again. */
  private honed(u: Unit) {
    const root = new THREE.Group();
    const drip = new Drip();
    return { root, move: (_: number, dt: number) => {
      const hands = root.visible ? this.hands(u.id) : null;
      if (hands) for (let n = drip.take(95, dt); n > 0; n--) {
        const h = hands[n % 2];
        this.fire.toss(h.x + jitter(0.45), h.y + jitter(0.45), h.z + jitter(0.45), jitter(0.8), 1.6, jitter(0.8), { size: 0.42, life: 0.4, ramp: 'sun', lift: 3 });
      }
    } };
  }

  private follow(u: Unit, radius: number, color: number, position: (id: number) => Point | null) {
    const root = new THREE.Group();
    put(root, RING, glow(color, 0.7), 0, 0.14, 0, radius);
    return { root, move: () => { const p = position(u.id); if (p) root.position.set(p.x, 0, p.z); } };
  }
}
