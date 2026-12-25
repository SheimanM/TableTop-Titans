// Pim: a bomb in each hand until it is thrown, fuses that spit sparks, wings that stir up the air, and everything that blows up.
import * as THREE from 'three';
import { cutOut } from './brawler';
import { Drip, jitter, type Fire } from './fire';
import { flare } from './glaze';
import { hues, pick, Swarm } from './swarm';

const { clamp, smoothstep } = THREE.MathUtils;
/** Seconds into the moves in pim.py when a hand lets go or has got hold of something. */
export const TOSSED = 0.3;
export const DUG = 0.55;
const [GRABS, FILLS_L, FILLS_R] = [0.24, 0.28, 0.6];
/** When the dynamite leaves the right hand and the bottle the left one. */
export const FLUNG = 0.4;
/** In R: when he presses the red button, when he jumps, turns to come down, rams the bag into the ground, and stands again. */
const [PRESSED, JUMPS, FALLS, SLAMMED, SETTLED] = [0.3, 0.42, 1.03, 1.35, 2];
/** Seconds between two blinks of the button once it is pressed. They get shorter on the way down. */
const BLINK = 0.14;
/** Seconds without throwing anything before he fills his hands again. */
const RESTS = 1.1;
/** How many fuses stick out of the bag. */
const BAGGED = 7;
/** Seconds into Clutch in pim.py at which a bomb in his arms goes off. The last one sets off the whole bag, and him with it. */
const GOES = [0.42, 0.74, 0.98, 1.24];
/** Seconds into Stuff in pim.py at which he rams something into the bag, and how full it is after R. */
const STUFFS = [0.32, 0.74, 1.16];
const LEFT = 0.38;
type Side = 'l' | 'r';
export type Thing = 'bomb' | 'stick' | 'mol';

const HOT = hues(0xffffff, 0xfff0a0, 0xffd23a, 0xffa21a, 0xff6a12, 0xf0380c);
const ALARM = hues(0xffffff, 0xff8a7a, 0xff3a2a, 0xf0140c);
const WIND = hues(0xffffff, 0xf2ecda, 0xdcd4c0);
const PAPER = hues(0xf5f1e6, 0xd6cfbd, 0xe8dcb0);
const SOOT = hues(0x2a2622, 0x3a3530, 0x1c1a18, 0x4a443c);
const CANVAS = hues(0x6a6a44, 0x55562f, 0x3a3020, 0x7a744c);
const spot = new THREE.Vector3();
const size = new THREE.Vector3();
const front = new THREE.Vector3();
const round = () => Math.random() * Math.PI * 2;

export class Bomber {
  /** How high he is in the air, in his own size. */
  lift = 0;
  private sparks = new Swarm(640);
  private lines = new Swarm(60, true, new THREE.OctahedronGeometry(1, 0).scale(1, 34, 1), 0.55);
  private smoke = new Swarm(90, false, new THREE.IcosahedronGeometry(1, 1), 0.8);
  private scraps = new Swarm(40, true, new THREE.BoxGeometry(1.7, 2.2, 0.12));
  private held: Record<Side, boolean> = { l: true, r: true };
  private quiet = 0;
  private dug = 0;
  /** What he is doing, and whether the bomb of this throw is on its way. */
  private clip = '';
  private time = 0;
  private gone = false;
  private spell: string | null = null;
  private since = 99;
  private down = 0;
  /** When the button blinks next. */
  private blinks = PRESSED;
  private hips: THREE.Object3D;
  private stands: number;
  /** How full the bag is, and how full it looks right now. */
  private full = 1;
  private looks = 1;
  private bangs: Array<{ shine: ReturnType<typeof flare>; age: number; big: number }> = [];
  /** How hard the last bomb kicked the bag and him, for how long already. */
  private kick = 9;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private paint: THREE.Material) {
    this.hips = this.bone('hips');
    body.updateWorldMatrix(true, true);
    this.stands = this.height();
    body.add(this.sparks.mesh, this.lines.mesh, this.scraps.mesh, this.smoke.mesh);
  }

  private bone(name: string) { return this.body.getObjectByName(name)!; }
  private height() { return this.body.worldToLocal(this.hips.getWorldPosition(spot)).y; }

  /** One hand after the other, and out of the bag when both are empty. */
  next(): string { return this.held.r ? 'Toss_R' : this.held.l ? 'Toss_L' : this.dug % 2 ? 'Dig_R' : 'Dig_L'; }

  /** First the bag, then the hands: what he has to do next, if anything. */
  get needs(): 'Stuff' | 'Refill' | null {
    if (this.full < 1) return this.quiet > 0.35 ? 'Stuff' : null;
    return (!this.held.l || !this.held.r) && this.quiet > RESTS ? 'Refill' : null;
  }

  cast(slot: string) { this.spell = slot; this.since = 0; this.quiet = 0; this.blinks = PRESSED; }

  calm() {
    this.held = { l: true, r: true };
    this.spell = null;
    this.since = 99;
    this.down = this.lift = 0;
    this.full = this.looks = 1;
    this.kick = 9;
    this.bone('duffle').scale.setScalar(1);
    this.hips.scale.setScalar(1);
    for (const b of this.bangs) b.shine.dispose();
    this.bangs = [];
    for (const s of [this.sparks, this.lines, this.scraps, this.smoke]) s.clear();
  }

  /** A bomb leaves the hand that is throwing. */
  release(): { mesh: THREE.Group; from: THREE.Vector3 } {
    const side: Side = this.clip.endsWith('_L') ? 'l' : 'r';
    if (this.clip.startsWith('Dig')) this.dug++;
    this.held[side] = false;
    this.gone = true;
    this.quiet = 0;
    return { mesh: this.loose('bomb', side), from: this.bone(`bomb${side}`).getWorldPosition(new THREE.Vector3()) };
  }

  /** Where the stick or the bottle is right now. */
  where(thing: 'stick' | 'mol', out = new THREE.Vector3()) { return this.bone(thing).getWorldPosition(out); }

  /** A copy to throw, with its fuse as `userData.fuse`. What it is made of is shared, so don't throw that away. */
  loose(thing: Thing, side: Side = 'r'): THREE.Group {
    const name = thing === 'bomb' ? `bomb${side}` : thing;
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(cutOut(this.skin, name).shape, this.paint);
    mesh.castShadow = true;
    mesh.userData.kept = true;
    root.add(mesh);
    root.scale.setScalar(this.body.getWorldScale(size).x);
    root.userData.fuse = this.bone(thing === 'bomb' ? `fuse${side}` : thing === 'mol' ? 'fusemo' : 'fusest').position.clone();
    return root;
  }

  private shows(side: Side): boolean {
    const [clip, t] = [this.clip, this.time];
    const mine = clip.endsWith(side === 'l' ? '_L' : '_R');
    if (mine && clip.startsWith('Toss')) return this.held[side] && !this.gone && t < TOSSED + 0.08;
    // Between two pushes the right hand has fetched the next one.
    if (clip === 'Stuff') return side === 'r' && STUFFS.some((at) => t > at - 0.2 && t < at);
    if (mine && clip.startsWith('Dig')) return !this.gone && t > GRABS && t < DUG + 0.05;
    return this.held[side];
  }

  /** Call each frame after the moves, with the one his arms are in and how far it has come. */
  move(dt: number, down: boolean, clip: string, time: number) {
    if (clip !== this.clip || time < this.time - 0.01) {
      // Whatever he was throwing has left his hand by now, even if nobody was hit.
      if (this.clip.startsWith('Toss') && this.time > TOSSED) this.held[this.clip.endsWith('_L') ? 'l' : 'r'] = false;
      this.gone = false;
    }
    this.clip = clip;
    this.time = time;
    this.since += dt;
    const was = this.down;
    this.quiet = /^(Toss|Dig|Refill|Stuff)/.test(clip) ? 0 : this.quiet + dt;
    this.down = down ? this.down + dt : 0;
    if (clip === 'Refill') { if (time > FILLS_L) this.held.l = true; if (time > FILLS_R) this.held.r = true; }
    if (this.spell === 'r' && this.since >= SLAMMED && this.since - dt < SLAMMED) this.full = LEFT;
    if (clip === 'Stuff') this.full = Math.max(this.full, LEFT + ((1 - LEFT) * STUFFS.filter((at) => time > at).length) / STUFFS.length);
    if (clip === 'Fling' && time > 0.06) this.held.r = false;
    if (clip === 'Lob' && time > 0.06) this.held.l = false;
    if (clip === 'Slam' && time > 0.08) this.held.l = this.held.r = false;
    for (const side of ['l', 'r'] as const) this.bone(`bomb${side}`).scale.setScalar(this.shows(side) ? 1 : 0.0001);
    this.pack(dt);
    this.body.updateWorldMatrix(true, true);
    if (down) GOES.forEach((at, i) => { if (was < at && this.down >= at) this.blow(i); });
    this.dazzle(dt);
    this.lift = this.spell === 'r' && this.since < SETTLED ? Math.max(0, this.height() - this.stands) : 0;
    this.burn(dt);
    if (!down && this.spell === 'w' && this.since < 0.5) this.beat(dt);
    if (!down && this.spell === 'r' && this.since < SLAMMED) { this.alarm(); this.soar(dt); }
    for (const s of [this.sparks, this.lines, this.scraps, this.smoke]) s.move(dt);
  }

  /** Every fuse spits sparks, which stay where they were shed: a run draws them out into trails. */
  private burn(dt: number) {
    if (this.down > GOES[GOES.length - 1]) return; // they go out with him
    const unit = this.body.getWorldScale(size).x;
    const wild = this.spell === 'r' && this.since < SLAMMED ? 2.4 : 1;
    const spit = (name: string, rate: number, big: number) => {
      const n = this.sparks.take(name, rate, dt);
      if (!n) return;
      this.bone(name).getWorldPosition(spot);
      const [x, y, z] = [spot.x, spot.y, spot.z];
      for (let i = 0; i < n; i++) {
        const [a, out, up] = [round(), (0.02 + 0.06 * Math.random()) * unit, (0.03 + 0.12 * Math.random()) * unit];
        this.sparks.send((k, at) => at.set(x + Math.cos(a) * out * k, y + up * k - 0.07 * unit * k * k, z + Math.sin(a) * out * k), 0.25 + 0.3 * Math.random(), (0.0075 + 0.008 * Math.random()) * big * unit, pick(HOT));
      }
    };
    for (const side of ['l', 'r'] as const) if (this.shows(side)) spit(`fuse${side}`, 55, 1.25);
    if (this.bone('stick').scale.x > 0.5) spit('fusest', 90, 1.4);
    if (this.bone('mol').scale.x > 0.5) spit('fusemo', 110, 1.8);
    for (let i = 0; i < BAGGED; i++) spit(`fuse${i}`, 22 * wild, 1);
  }

  /** The bag sags as it empties, and what is in it sinks. A bomb that goes off in it kicks it up. */
  private pack(dt: number) {
    const speed = dt / (this.full < this.looks ? 0.12 : 0.1);
    this.looks += clamp(this.full - this.looks, -speed, speed);
    this.kick += dt;
    const empty = (1 - this.looks) / (1 - LEFT);
    const [bag, load] = [this.bone('duffle'), this.bone('load')];
    const burst = this.down >= GOES[GOES.length - 1];
    bag.scale.set(1 + 0.1 * Math.min(1, empty), 1 - 0.36 * Math.min(1, empty), 1);
    // Nothing is left of him or his bag.
    this.hips.scale.setScalar(burst ? 0.0001 : 1);
    load.scale.setScalar(empty > 1.45 ? 0.0001 : 1 - 0.22 * empty);
    this.rest ??= load.position.clone();
    load.position.copy(this.rest);
    load.position.y -= 0.12 * empty;
    const jolt = this.down > 0 && !burst ? Math.max(0, Math.sin(Math.min(1, this.kick / 0.16) * Math.PI)) : 0;
    this.nudge(bag, 0.09 * jolt);
    this.nudge(this.hips, 0.035 * jolt);
  }
  private rest: THREE.Vector3 | null = null;
  private nudged = new Map<THREE.Object3D, { from: number; to: number }>();
  /** Lifts a bone by this much. A move that stands still doesn't set its bones again, so this one has to know where it began. */
  private nudge(bone: THREE.Object3D, up: number) {
    const last = this.nudged.get(bone);
    const from = last && bone.position.y === last.to ? last.from : bone.position.y;
    bone.position.y = from + up;
    this.nudged.set(bone, { from, to: bone.position.y });
  }

  /** One of the bombs in the bag goes off: sparks, a flash, smoke and, with the last one, the bag itself. */
  private blow(i: number) {
    const unit = this.body.getWorldScale(size).x;
    const last = i === GOES.length - 1;
    (last ? this.hips : this.bone(`fuse${i}`)).getWorldPosition(spot);
    const { x, z } = spot;
    const y = last ? 0.55 * unit : Math.max(0.12 * unit, spot.y);
    const much = last ? 2.6 : 0.85 + 0.3 * Math.random();
    for (let n = 0; n < (last ? 300 : 40); n++) {
      const w = new THREE.Vector3().randomDirection();
      const far = (0.22 + 0.4 * Math.random()) * much * unit;
      const [up, fall] = [Math.abs(w.y) * far + 0.12 * unit, 0.3 * unit * Math.random()];
      this.sparks.send((k, at) => { const e = 1 - (1 - k) ** 2.4; at.set(x + w.x * far * e, Math.max(0.02 * unit, y + up * e - fall * k * k), z + w.z * far * e); }, 0.3 + 0.4 * Math.random(), (0.012 + 0.02 * Math.random()) * unit * (last ? 1.4 : 1), pick(HOT));
    }
    for (let n = 0; n < (last ? 46 : 8); n++) {
      const [a, out, up] = [round(), (0.1 + 0.3 * Math.random()) * much * unit, (0.35 + 0.5 * Math.random()) * unit];
      this.smoke.send((k, at) => at.set(x + Math.cos(a) * out * Math.sqrt(k), y + up * k, z + Math.sin(a) * out * Math.sqrt(k)), 0.7 + 0.6 * Math.random(), (0.035 + 0.05 * Math.random()) * unit * (last ? 1.4 : 1), pick(SOOT));
    }
    if (last) for (let n = 0; n < 40; n++) {
      const [a, out, up, turn] = [round(), (0.3 + 0.7 * Math.random()) * unit, (0.6 + 0.9 * Math.random()) * unit, round()];
      this.scraps.send((k, at) => at.set(x + Math.cos(a) * out * k + Math.sin(turn + k * 9) * 0.05 * unit, Math.max(0.02 * unit, y + up * 4 * k * (1 - k) - y * k * k), z + Math.sin(a) * out * k), 0.8 + 0.5 * Math.random(), (0.02 + 0.016 * Math.random()) * unit, pick(n % 2 ? CANVAS : PAPER));
    }
    const shine = flare(0xff9a30, (last ? 3 : 1), 0);
    (shine.mesh.material as THREE.Material).depthTest = false; // or the ground would cut it off
    shine.mesh.position.copy(this.body.worldToLocal(spot.set(x, y, z)));
    this.body.add(shine.mesh);
    this.bangs.push({ shine, age: 0, big: last ? 0.34 : 0.16 });
    this.kick = 0;
    this.full = 1 - 0.14 * (i + 1);
  }

  /** The light of each bang. */
  private dazzle(dt: number) {
    this.bangs = this.bangs.filter((b) => {
      b.age += dt;
      b.shine.show(1.3 * (1 - b.age / b.big));
      if (b.age < b.big) return true;
      b.shine.dispose();
      return false;
    });
  }

  /** The wings throw the air back, and lose a few scraps of paper. */
  private beat(dt: number) {
    const unit = this.body.getWorldScale(size).x;
    this.body.getWorldDirection(front).setY(0).normalize();
    this.body.getWorldPosition(spot);
    const [ox, oy, oz, fx, fz] = [spot.x, spot.y, spot.z, front.x, front.z];
    for (let n = this.lines.take('wind', 110, dt); n > 0; n--) {
      const [side, high, back, far] = [jitter(0.75) * unit, (0.35 + 0.9 * Math.random()) * unit, (0.1 + 0.4 * Math.random()) * unit, (0.35 + 0.4 * Math.random()) * unit];
      const [x, z] = [ox - fx * back + fz * side, oz - fz * back - fx * side];
      this.lines.send((k, at) => at.set(x - fx * far * k, oy + high - 0.1 * unit * k, z - fz * far * k), 0.25 + 0.15 * Math.random(), (0.008 + 0.006 * Math.random()) * unit, pick(WIND));
    }
    for (let n = this.scraps.take('paper', 26, dt); n > 0; n--) {
      const [side, high, back, turn] = [jitter(0.6) * unit, (0.7 + 0.5 * Math.random()) * unit, (0.2 + 0.3 * Math.random()) * unit, round()];
      const [x, z] = [ox - fx * back + fz * side, oz - fz * back - fx * side];
      this.scraps.send((k, at) => at.set(x + Math.sin(turn + k * 9) * 0.1 * unit, oy + high * (1 - k * 0.9), z + Math.cos(turn + k * 7) * 0.1 * unit), 0.8 + 0.5 * Math.random(), (0.014 + 0.012 * Math.random()) * unit, pick(PAPER));
    }
  }

  /** The pressed button flashes red: a ring of sparks when he hits it, and a blink over and over until the bag goes off. */
  private alarm() {
    if (this.since < this.blinks) return;
    const unit = this.body.getWorldScale(size).x;
    const first = this.blinks === PRESSED;
    this.blinks = this.since + BLINK * (this.since > FALLS ? 0.5 : 1);
    const [button, bag] = [this.bone('button'), this.bone('duffle')];
    button.getWorldPosition(spot);
    // Which way the button sticks out of the bag, and two ways across.
    bag.getWorldPosition(front).negate().add(spot).normalize();
    const { x, y, z } = spot;
    const [ux, uy, uz] = [front.x, front.y, front.z];
    const far = Math.hypot(ux, uz) || 1;
    const across = [uz / far, 0, -ux / far];
    const along = [uy * across[2], uz * across[0] - ux * across[2], -uy * across[0]];
    const count = first ? 26 : 9;
    for (let i = 0; i < count; i++) {
      const [a, out, up] = [(i / count) * Math.PI * 2 + jitter(0.2), (first ? 0.3 + 0.12 * Math.random() : 0.13) * unit, (first ? 0.1 + 0.14 * Math.random() : 0.07) * unit];
      const [c, s] = [Math.cos(a), Math.sin(a)];
      this.sparks.send((k, at) => {
        const [r, h] = [(0.05 * unit) + out * k, 0.05 * unit + up * k];
        at.set(x + (across[0] * c + along[0] * s) * r + ux * h, y + (across[1] * c + along[1] * s) * r + uy * h, z + (across[2] * c + along[2] * s) * r + uz * h);
      }, first ? 0.35 : 0.2, (first ? 0.017 : 0.013) * unit, pick(ALARM));
    }
  }

  /** Air that he leaves below him on the way up and above him on the way down. */
  private soar(dt: number) {
    if (this.since < JUMPS) return;
    const unit = this.body.getWorldScale(size).x;
    const falls = this.since > FALLS;
    this.hips.getWorldPosition(spot);
    const { x, y, z } = spot;
    for (let n = this.lines.take('wind', falls ? 120 : 60, dt); n > 0; n--) {
      const [a, r, far] = [round(), (0.1 + 0.4 * Math.random()) * unit, (falls ? 0.5 : -0.4) * unit];
      const base = y + (falls ? 0.5 : -0.2) * unit;
      this.lines.send((k, at) => at.set(x + Math.cos(a) * r, Math.max(0.2, base + far * k), z + Math.sin(a) * r), 0.22 + 0.12 * Math.random(), (0.008 + 0.006 * Math.random()) * unit, pick(WIND));
    }
  }

  dispose() {
    for (const b of this.bangs) b.shine.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.lines.dispose();
    this.scraps.dispose();
  }
}

// ---------------------------------------------------------------- in the air

const tip = new THREE.Vector3();
/** Sparks behind the fuse of something that flies. */
export function fizz(thing: THREE.Object3D, drip: Drip, dt: number, fire: Fire, rate = 110) {
  thing.updateWorldMatrix(true, false);
  thing.localToWorld(tip.copy(thing.userData.fuse as THREE.Vector3));
  for (let n = drip.take(rate, dt); n > 0; n--) fire.toss(tip.x + jitter(0.1), tip.y + jitter(0.1), tip.z + jitter(0.1), jitter(0.9), 0.4 + jitter(0.9), jitter(0.9), { size: 0.17, life: 0.36, ramp: n % 4 ? 'fire' : 'sun', lift: 1 });
}
/** Where something thrown is at `t`, from 0 to 1, tumbling end over end along its way. */
export function tumble(thing: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, t: number, high: number, age: number, speed = 13) {
  thing.position.lerpVectors(from, to, t);
  thing.position.y += Math.sin(t * Math.PI) * high;
  thing.rotation.set(age * speed, Math.atan2(to.x - from.x, to.z - from.z), 0, 'YXZ');
}

// ---------------------------------------------------------------- and what is left of it

/** The bang of a small bomb, thrown at someone. */
export function pop(at: THREE.Vector3, fire: Fire) {
  fire.burst(at, at.y, 26, 9, { size: 0.5, life: 0.38 });
  fire.burst(at, at.y, 14, 13, { size: 0.2, life: 0.45, ramp: 'sun', lift: -20 });
  fire.burst(at, at.y, 9, 4, { size: 0.5, life: 0.7, ramp: 'smoke', lift: 3 });
}
/** Flames that fill a circle and a column over it, sparks that rain down around it, and smoke that rolls out along the ground. */
export function blaze(at: { x: number; z: number }, radius: number, much: number, fire: Fire) {
  for (let i = 0; i < 170 * much; i++) {
    const [a, r, up] = [round(), Math.sqrt(Math.random()), Math.random()];
    const v = (radius * r) / 0.42;
    fire.toss(at.x + jitter(0.5), 0.5, at.z + jitter(0.5), Math.cos(a) * v, (1 - r) * radius * 5 * up + 2, Math.sin(a) * v, { size: 0.32 + 0.03 * radius, life: 0.62, lift: 2 });
  }
  for (let i = 0; i < 46 * much; i++) {
    const [a, v] = [round(), radius * (1 + 2.4 * Math.random())];
    fire.toss(at.x, 0.8, at.z, Math.cos(a) * v, 9 + radius * 1.6 * Math.random(), Math.sin(a) * v, { size: 0.26, life: 1, ramp: 'sun', lift: -30 });
  }
  for (let i = 0; i < 40 * much; i++) {
    const [a, v] = [(i / (40 * much)) * Math.PI * 2 + jitter(0.1), (radius / 0.75) * (0.75 + 0.35 * Math.random())];
    fire.toss(at.x + Math.cos(a) * 0.8, 0.5, at.z + Math.sin(a) * 0.8, Math.cos(a) * v, 0.5 + Math.random(), Math.sin(a) * v, { size: 0.7, life: 0.95, ramp: 'smoke', lift: 1.5 });
  }
  for (let i = 0; i < 16 * much; i++) fire.toss(at.x + jitter(radius * 0.35), 1 + Math.random() * 2, at.z + jitter(radius * 0.35), jitter(1.5), 4 + Math.random() * radius, jitter(1.5), { size: 0.85, life: 1.3, ramp: 'smoke', lift: 1 });
}
/** How bright the flash is and how dark the scorched ground, for how long it has been. */
export const embers = (age: number, seconds: number) => ({ flash: 1 - smoothstep(age, 0, 0.16), scorch: clamp(age / 0.08, 0, 1) * (1 - smoothstep(age, seconds * 0.55, seconds)) });
