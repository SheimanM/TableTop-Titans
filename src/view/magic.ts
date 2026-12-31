// What abilities look like. Like the rules, this reads wardens.ts: each shape has one look in the
// ability's own color, so no warden needs drawing code of its own. A few have a `look` that replaces it.

import * as THREE from 'three';
import { DT, HERO, METEOR, isBoss } from '../sim/balance';
import { FLIGHT } from './knacks';
import { isAlive, isFlying, radiusOf, type GameEvent, type GameState, type Unit } from '../sim/game';
import type { Point, Team } from '../sim/map';
import { abilityOf } from '../sim/spells';
import type { Ability, FxKind } from '../sim/wardens';
import { HAMMERED } from './bull';
import { SPLIT_SECONDS, splitGround, type Split } from './cracks';
import { slash, Slashes, type Blood, type Brawler } from './brawler';
import { blessing, type Seraph } from './seraph';
import { graspingHand } from './fallen';
import { arrow, iceArrow, type Ranger } from './ranger';
import { TOSSES, before, buckshot, longShot, shatterFlask, slug, type Gunner } from './gunner';
import { Puddle } from './puddle';
import { FLUNG, blaze, embers, fizz, pop, tumble, type Bomber } from './bomber';
import { FLOWS, Holy, WAVES, Wings, crown, star, type Back, type Paladin } from './paladin';
import { Cast, type Butcher } from './butcher';
import { bleed, leftBehind, reap, shade, type Shadow } from './shadow';
import { lifted, mirrorImage, phantomBlade, whirlwind, windOrb } from './wind';
import { howl, rake, scatter, toppled, type Wolfman } from './pack';
import { lunge, nova, phantom, shove, sweep, wedge, STRIKES, type Act, type Captain } from './captain';
import { frostArmor, icebound, molds, rime, snowfall, splinters, type Queen } from './frost';
import { FORKS, forked, stormfront, thunderRing, type Storm } from './storm';
import { Ghost, Serpent, Totem, hexed, type Voodoo } from './voodoo';
import { bled, drawn, feast, swoop, type Vampire } from './blood';
import type { Crowd } from './crowd';
import { Warning, groundOf, themeOf } from './warn';
import { pick, hues, Swarm } from './swarm';
import { veil } from './orb';
import { IdeaView } from './ideas';
import { flowerRing, garland, rootsBurst } from './grove';
import { Drip, crescentModel, jitter, sunSwirl, type Fire, type Ramp } from './fire';

const SMOG = hues(0x5f8a1e, 0x7fae2a, 0x466a1c, 0x9acb3a);
const SPARKLE = hues(0xd8ff6a);
/** How far apart the specks in one strand are, and how many strands there are. */
const [STRAND, STRANDS] = [0.34, 7];

const BALL = new THREE.IcosahedronGeometry(1, 1);
const DANGER = 0xff3a2a;
export const glass = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, forceSinglePass: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const paints = new Map<string, THREE.MeshBasicMaterial>();
/** One paint for everything of this color, so that a Crowd can draw it all in one go. */
export const shared = (color: number, opacity: number) => {
  const key = `${color} ${opacity}`;
  if (!paints.has(key)) paints.set(key, glass(color, opacity));
  return paints.get(key)!;
};
/** One of the many balls that drift about in a lasting place. A Crowd draws them. */
const spark = (color: number, opacity: number) => {
  const m = new THREE.Mesh(BALL, shared(color, opacity));
  m.visible = false;
  m.userData.kept = true;
  return m;
};
const flat = (geo: THREE.BufferGeometry) => geo.rotateX(-Math.PI / 2);
const free = (root: THREE.Object3D) => root.traverse((o) => {
  if (o instanceof THREE.InstancedMesh) o.dispose();
  if (!(o instanceof THREE.Mesh) || o.userData.kept === true) return;
  if (o.geometry !== BALL && o.userData.kept !== 'shape') o.geometry.dispose();
  (o.material as THREE.Material).dispose();
});

/** A short effect. `show` is given how far along it is, 0 to 1. */
interface Flash { root: THREE.Object3D; age: number; life: number; /** It goes this many times as fast for so many more seconds, like the move of whoever cast it. */ rush: number; hurry: number; show(t: number): void }
interface Flying { root: THREE.Group; ball: THREE.Object3D; chain: THREE.Mesh | null; caster: number; from: Point; to: Point; color: number; size: number; /** How far it goes. */ range: number; look: Ability['look']; waits: boolean; age: number; drip: Drip; /** Where it left the hand or the orb. */ start: THREE.Vector3 | null; /** An arrow made of specks. */ ice: ReturnType<typeof iceArrow> | null; /** A star of holy light. */ star: ReturnType<typeof star> | null; /** What happens to a hook once it has met someone, or nobody. */ met: ((caught: number | null) => void) | null; /** A skull out of Marrow's staff. */ ghost: Ghost | null }
interface Lying { root: THREE.Group; fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; caster: number | null; lands: number; left: number; age: number; swirl: ReturnType<typeof sunSwirl> | null; /** Its sparks go round, and inwards if it pulls people in. */ whirls: 'round' | 'in' | null; shed: Drip; slashes: Slashes | null; radius: number; flowers: ReturnType<typeof flowerRing> | null; /** Full of poison instead of colored in. */ plague: boolean; /** It comes out of the belly of the one it follows. */ stench: boolean; /** Who heals among the flowers, each with seeds around them. */ healed: Map<number, Healed>; /** What is still in someone's hand, or on its way here. */ thrown: Thrown | null; /** The wings of everyone who heals here. */ wings: Wings | null; /** What burns where Pim's bottle broke. */ puddle: Puddle | null; /** A totem, or a serpent over it. */ stays: Totem | Serpent | null; /** The mark of what is about to land there. */ warning: Warning | null; /** What Hookmaw has left behind. */ smog: boolean; /** How far the strands behind him have been drawn. */ walked?: { x: number; z: number; far: number }; /** What drifts about in the air there. */ air: Ramp }
/** Leaves the hand after `leaves` seconds. `begin` gives what moves it from then on, by how far it has come, 0 to 1, and for how long it has been flying. */
interface Thrown { leaves: number; begin(): NonNullable<Thrown['fly']>; fly: ((t: number, age: number, dt: number) => void) | null }
interface Healed { ring: ReturnType<typeof garland>; age: number; inside: boolean; /** How much of the seeds shows. */ share: number; /** How far away they circle. */ out: number }

export interface Eyes {
  sees(p: Point): boolean;
  /** The color of the ground. */
  ground(p: Point): THREE.Color;
  /** Where a unit is drawn right now. */
  position(id: number): Point | null;
  /** The hands of a warden in sight. */
  hands(id: number): [THREE.Vector3, THREE.Vector3] | null;
  /** The axes of a warden in sight who throws them. */
  axes(id: number): Brawler | null;
  /** The wings and the lance of a warden in sight who has them. */
  seraph(id: number): Seraph | null;
  /** Pim, if he is in sight. */
  bomber(id: number): Bomber | null;
  /** A warden in sight who shoots with a bow. */
  ranger(id: number): Ranger | null;
  /** Edric, if he is in sight. */
  paladin(id: number): Paladin | null;
  /** Brannoc, if he is in sight. */
  captain(id: number): Captain | null;
  /** Vesper, if in sight. */
  shadow(id: number): Shadow | null;
  /** Fenra, if he is in sight. */
  wolfman(id: number): Wolfman | null;
  /** Isolde, if she is in sight. */
  gunner(id: number): Gunner | null;
  /** Zephon, if he is in sight. */
  storm(id: number): Storm | null;
  /** The skull staff of a warden in sight who carries one. */
  voodoo(id: number): Voodoo | null;
  vampire(id: number): Vampire | null;
  queen(id: number): Queen | null;
  /** The body of a unit in sight, as it is posed right now. */
  skin(id: number): THREE.SkinnedMesh | null;
  /** Which way a unit is drawn, as a turn round the vertical. */
  facing(id: number): number;
  /** Hookmaw, if he is in sight. */
  butcher(id: number): Butcher | null;
  /** Where wings would grow on a unit in sight. */
  back(id: number): Back | null;
  /** How high the health bar of a warden hangs. */
  top(id: number): number;
  /** The orb of a warden in sight who has one. */
  orb(id: number): THREE.Vector3 | null;
}

/** How big Hookmaw's chain is, and how fast he pulls it in when nobody hangs on the hook. */
const [BUTCHER, REELS] = [4.68, 60];
/** How much lower a thrown lance is at the end of its way than in the hand. */
const SINKS = 2.6;
/** What leaves a bow. */
const BOWED = new Set<Ability['look']>(['frost', 'volley', 'comet']);
/** How high Ignara's crescent flies if nobody saw it leave her hands. */
const SLUNG = 5.4;
const tail = new THREE.Vector3();
/** How long the seeds take to sink around someone in a ring of dandelions, before new ones come. */
const SINK = 3;
/** How far away they circle: on their own, and as a second ring around the seeds of Blossom. */
const [INNER, OUTER] = [2.7, 4.1];
/** The middle of an axe, measured from its grip. */
const MIDDLE = new THREE.Vector3(0, 0, -0.3);
/** Stands a flat slash on its edge, with its point where the head of the axe is and its tail behind the blade. */
const UPRIGHT = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0));
/** How many sparks swirl in a dark pool, and in one that pulls people in. */
const [WHIRLS, PULLED] = [16, 11];
/** Where one of them is: round and round, and for a pool that pulls people in, down into the middle. */
function whirl(m: THREE.Object3D, i: number, l: Lying, age = l.age) {
  if (l.whirls === 'round') {
    const near = 1 - Math.sqrt(0.08 + ((i * 0.618) % 1) * 0.84);
    const [r, turn] = [l.radius * (1 - near), i * 2.4 + age * (1.1 + near * 1.6)];
    m.position.set(Math.cos(turn) * r, 0.9 + 0.45 * Math.sin(age * 2.2 + i * 1.7), Math.sin(turn) * r);
    return;
  }
  // Each starts at the edge in its own time and direction, so they fill the whole pool.
  const near = ((i + 0.5) / PULLED + age * 0.4) % 1;
  const r = l.radius * 0.96 * (1 - near);
  // Faster towards the middle, like water going down a drain.
  const turn = i * 2.4 + near * near * 5 + age * 1.9;
  m.position.set(Math.cos(turn) * r, 0.4 + 1.7 * (1 - near), Math.sin(turn) * r);
  // Small where it appears and where it is swallowed.
  m.scale.setScalar((i % 3 ? 0.55 : 0.45) * Math.min(1, near * 9, (1 - near) * 5));
}

export class Magic {
  private flashes: Flash[] = [];
  private shots = new Map<number, Flying>();
  private zones = new Map<number, Lying>();
  /** Signs that a spell here already shows on someone, so that the usual one stays away. */
  /** Halos above those who were blessed. */
  private halos: Array<{ id: number; flash: Flash; seconds: number }> = [];
  /** How often the last forked bolt has leapt on. */
  private leaps = 0;
  private state: GameState | null = null;
  private covered: Array<{ id: number; kind: FxKind; flash: Flash }> = [];

  /** Crowns above those Edric blessed, for as long as the shield holds. */
  private mantles: Array<{ id: number; flash: Flash }> = [];
  private crowns: Array<{ id: number; /** Who gave it. */ by: number; flash: Flash; seconds: number }> = [];
  /** Those in a whirlwind: for how long, and how high they are. */
  private aloft = new Map<number, { age: number; high: number; held: boolean }>();
  /** Units that were knocked off their feet, and which way they fell. */
  private floored = new Map<number, { age: number; way: 1 | -1 }>();
  /** The orbs of wind, until the one inside falls. */
  private orbs: Array<{ id: number; holds: boolean }> = [];
  /** All wings that still lose feathers. */
  private wings: Wings[] = [];
  private holy = new Holy();

  private ideas: IdeaView;
  private chilled = new Set<number>();
  /** Those Old Marrow's skull has cursed, and the little one that goes round them. */
  private haunts = new Map<number, Flash>();
  /** Those Vorgath has weakened, which the blood already shows. */
  private drained = new Set<number>();
  private smog = new Swarm(1700);
  private team: Team = 'good';

  constructor(private scene: THREE.Scene, private fire: Fire, private blood: Blood, private eyes: Eyes) { scene.add(this.holy.root); scene.add(this.smog.mesh); this.ideas = new IdeaView(scene, fire, (id) => eyes.hands(id)); }

  clear() {
    this.ideas.clear();
    this.chilled.clear();
    this.haunts.clear();
    this.drained.clear();
    this.smog.clear();
    for (const l of this.zones.values()) this.unwind(l);
    for (const f of [...this.flashes, ...this.shots.values(), ...this.zones.values()]) { this.scene.remove(f.root); free(f.root); }
    this.flashes = [];
    this.covered = [];
    this.halos = [];
    this.crowns = [];
    this.mantles = [];
    this.aloft.clear();
    this.orbs = [];
    this.wings = [];
    this.holy.clear();
    this.shots.clear();
    this.zones.clear();
  }

  /** Hands the sparks of lasting places to the crowd that draws them. */
  crowd(crowd: Crowd) {
    for (const l of this.zones.values()) if (l.root.visible) for (const m of l.root.children) if (m.userData.spark !== undefined) crowd.add(m as THREE.Mesh);
  }

  // -------------------------------------------------------------- short effects

  /** What the ability that is being shown gives its effects. */
  private quick = 1;
  private hurry = 0;
  /** How much sooner what goes on for a while would end because of that. */
  private lag = 0;
  private flash(root: THREE.Object3D, life: number, show: (t: number) => void): Flash {
    show(0);
    const flash = { root, age: 0, life, rush: this.quick, hurry: this.hurry, show };
    this.flashes.push(flash);
    this.scene.add(root);
    return flash;
  }

  burst(at: Point, size: number, color = 0xffa040) {
    const paint = glass(color, 0.9);
    const mesh = new THREE.Mesh(BALL, paint);
    mesh.position.set(at.x, 0.5, at.z);
    this.flash(mesh, 0.45, (t) => {
      mesh.scale.set(size * (0.4 + 0.6 * t), size * 0.6 * (0.4 + 0.6 * t), size * (0.4 + 0.6 * t));
      paint.opacity = 0.8 * (1 - t);
    });
  }

  pillar(at: Point | null, color: number, wide = 2.4, life = 0.9) {
    if (!at) return;
    const paint = glass(color, 0.6);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(wide, wide, 14, 24, 1, true), paint);
    mesh.position.set(at.x, 7, at.z);
    this.flash(mesh, life, (t) => {
      mesh.scale.set(1 + t * 0.5, 1, 1 + t * 0.5);
      paint.opacity = 0.6 * (1 - t);
    });
  }

  /** A ring that runs out over the ground as far as the ability reached. */
  wave(at: Point, radius: number, color: number) {
    const root = new THREE.Group();
    const [edge, fill] = [glass(color, 0.9), glass(color, 0.35)];
    root.add(new THREE.Mesh(flat(new THREE.RingGeometry(0.86, 1, 48)), edge), new THREE.Mesh(flat(new THREE.CircleGeometry(1, 48)), fill));
    root.position.set(at.x, 0.35, at.z);
    this.flash(root, 0.5, (t) => {
      root.scale.setScalar(radius * Math.min(1, 0.25 + t * 1.6));
      edge.opacity = 0.9 * (1 - t);
      fill.opacity = 0.35 * (1 - t);
    });
  }

  /** Light that rises from someone's feet: a heal, a shield or a surge of strength. */
  private rise(at: Point, color: number) {
    const paint = glass(color, 0.8);
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.22, 6, 28).rotateX(Math.PI / 2), paint);
    this.flash(mesh, 0.7, (t) => {
      mesh.position.set(at.x, 0.3 + t * 7, at.z);
      paint.opacity = 0.85 * (1 - t);
    });
  }

  private bolt(from: Point | null, to: Point, color: number, wild: number) {
    this.burst(to, 1.8, color);
    if (!from) return;
    const root = new THREE.Group();
    const paint = glass(color, 1);
    const steps = 7;
    const way = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const side = new THREE.Vector3(way.z, 0, -way.x).normalize();
    let last = new THREE.Vector3(from.x, 3, from.z);
    for (let i = 1; i <= steps; i++) {
      const off = i === steps ? 0 : (Math.random() - 0.5) * wild;
      const next = new THREE.Vector3(from.x, 3 - i * 0.12, from.z).addScaledVector(way, i / steps).addScaledVector(side, off).setY(3 - i * 0.12 + off * 0.4);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, last.distanceTo(next) + 0.2), paint);
      m.position.copy(last).lerp(next, 0.5);
      m.lookAt(next);
      root.add(m);
      last = next;
    }
    this.flash(root, 0.35, (t) => { paint.opacity = 1 - t * t; });
  }

  /** Something that lies ahead of the caster: an arc, a line or the trail of a dash. */
  private ahead(at: Point, facing: number, geo: THREE.BufferGeometry, color: number, life: number, show: (m: THREE.Mesh, t: number) => void) {
    const paint = glass(color, 0.8);
    const mesh = new THREE.Mesh(geo, paint);
    mesh.position.set(at.x, 1.5, at.z);
    mesh.rotation.y = facing; // +z points ahead
    this.flash(mesh, life, (t) => { show(mesh, t); paint.opacity = 0.8 * (1 - t); });
  }

  // -------------------------------------------------------------- events

  show(state: GameState, e: GameEvent) {
    const a = e.type === 'cast' || e.type === 'zap' ? abilityOf(state.players[e.player], e.spell) : null;
    if (!a?.haste) return this.present(state, e);
    [this.quick, this.hurry, this.lag] = [a.haste, a.takes, a.takes * (a.haste - 1)];
    this.present(state, e);
    [this.quick, this.hurry, this.lag] = [1, 0, 0];
  }

  private present(state: GameState, e: GameEvent) {
    if (e.type === 'erupt') {
      if (!this.eyes.sees(e)) return;
      this.ideas.bang(e, e.radius);
      this.fire.burst(e, 1.5, 26 * e.radius, e.radius * 4, { size: 0.75, life: 0.5 });
      return this.wave(e, e.radius, 0xff7a1a);
    }
    if (e.type === 'reset') return this.reset(e, state.players[e.player].heroId);
    if (e.type !== 'cast' && e.type !== 'zap' && e.type !== 'boom') return;
    const p = state.players[e.player];
    const a = abilityOf(p, e.spell);
    if (e.type === 'zap') {
      if (!this.eyes.sees(e.to)) return;
      if (a.look === 'siphon') return; // what is drawn out of them comes from fallen.ts
      if (a.look === 'devour') return this.devour(state, e, p.heroId, a.takes);
      if (a.look === 'blood') return this.drain(state, e, p.heroId, a.bites!);
      if (a.look === 'feast' && a.shape?.kind === 'nova') return this.banquet(state, e, p.heroId, a.shape.radius);
      if (a.look === 'hex') return this.hex(state, e, p.heroId, Math.max(a.hit!.silence![p.spells[e.spell] - 1], a.hit!.slow!.seconds));
      if (a.look === 'forked') return this.fork(state, e, p.heroId);
      if (a.look === 'stormring') return this.ring(state, e, p.heroId, (a.hit!.stun?.[p.spells[e.spell] - 1] ?? a.hit!.slow!.seconds) + this.lag);
      if (a.look === 'icebound') return this.entrap(state, e, p.heroId, a.hit!.root![p.spells[e.spell] - 1]);
      if (a.look === 'grasp') return this.grasp(state, e, a.hit!.stun![p.spells[e.spell] - 1]);
      if (a.look === 'longshot') return this.snipe(state, e, p.heroId);
      if (a.look === 'execute') return this.oath(state, e, p.heroId);
      if (a.look === 'reap') return this.reap(state, e, p.heroId);
      if (a.hit?.below) return this.blade(e.to, a.color);
      return this.bolt(this.eyes.sees(e) ? e : null, e.to, a.color, a.shape?.kind === 'one' && a.shape.jumps ? 4 : 1);
    }
    if (e.type === 'boom') {
      if (!this.eyes.sees(e)) return;
      if (a.look === 'quake' && (a.shape?.kind === 'line' || a.shape?.kind === 'nova')) return this.quake(e, state.units.find((u) => u.id === p.heroId)?.facing ?? 0, a.shape);
      if (a.look === 'thrust' && a.shape?.kind === 'line') return this.stab(p.heroId, e, a.shape.range, a.shape.width);
      if (a.look === 'ram') this.crash(p.heroId, e);
      if (a.look === 'rend') return this.fire.burst(e, 3, 26, 9, { size: 0.45, life: 0.45 });
      if (a.look === 'pounce') return this.knock(state, e, p.heroId);
      if (a.shape?.kind === 'line') return this.breath(e, p.heroId, state.units.find((u) => u.id === p.heroId)?.facing ?? 0, a.shape.range, a.shape.width);
      if (a.look === 'roots' && a.shape?.kind === 'area') return this.roots(state, e, a.shape.radius, a.hit!.root![p.spells[e.spell] - 1]);
      if (a.look === 'windblade' || a.look === 'bat') return;
      if (a.look === 'buckshot' && a.shape?.kind === 'arc') return this.pellets(state, e, p.heroId, a.shape.range, a.shape.arc);
      if (a.look === 'flask' && a.shape?.kind === 'area') { this.act(shatterFlask(a.shape.radius, a.hit!.slow!.seconds), new THREE.Vector3(e.x, 0, e.z)); return; }
      if (a.look === 'rime' && a.shape?.kind === 'area') return this.rime(state, e, p.heroId, a.shape.radius, a.hit!.slow!.seconds);
      if (a.look === 'whirlwind') return this.catches(state, p.heroId);
      if (a.look === 'totem' || a.look === 'serpent' || a.look === 'lash') return;
      if (a.look === 'molotov') return this.wave(e, 2.4, 0xffa040); // the rest is the puddle, see addZone()
      if ((a.look === 'dynamite' || a.look === 'slam') && a.shape?.kind === 'area') return this.explode(e, a.shape.radius, a.look === 'slam');
      if (a.look === 'sun' && a.shape?.kind === 'area') return this.sunburst(e, a.shape.radius);
      if (a.shape?.kind === 'nova') this.wave(e, a.shape.radius, a.color);
      if (a.shape?.kind === 'area') { this.burst(e, a.shape.radius, a.color); this.wave(e, a.shape.radius, a.color); }
      return;
    }
    if (a.look === 'wrath') { if (this.eyes.sees(e)) this.warn(state, e, a, p.heroId); this.gathers(state, p.heroId, a.hit!.dooms!); return; }
    if (this.eyes.sees(e)) this.warn(state, e, a, p.heroId);
    if (a.look === 'forked') this.leaps = 0;
    if (a.look === 'bat' && a.shape?.kind === 'shot' && this.eyes.sees(e)) this.act(swoop(a.windup!, a.shape.range, a.shape.speed), new THREE.Vector3(e.x, 0, e.z), e.facing);
    if (this.eyes.sees(e)) { this.cast(e, a); if (a.look === 'void') this.channel(e, a, p.heroId); }
    if (a.combo) this.combo(p.heroId, e, a);
    if (a.look === 'ram') this.rush(p.heroId, e, a);
    if (a.look === 'rend' && a.shape?.kind === 'arc') this.act(rake(a.shape.range, a.shape.arc, 1.6), new THREE.Vector3(e.x, 3.9, e.z), e.facing);
    if (a.look === 'howl' || a.look === 'moon') this.call(p.heroId, e, a.look === 'moon');
    if (a.look === 'windorb') this.orb(p.heroId, a.boost!.seconds);
    if (a.look === 'mirror') { const skin = this.eyes.skin(p.heroId); if (skin) this.act(mirrorImage(skin)); }
    if ((a.look === 'vanish' || a.look === 'shade') && this.eyes.sees(e)) { const skin = this.eyes.skin(p.heroId); if (skin) this.act(leftBehind(skin, new THREE.Vector3(e.x, 0, e.z))); }
    if (a.look === 'shade' || a.look === 'reap') this.slip(state, e, p.heroId, a.look === 'reap');
    if (a.look === 'crown') this.crown(state, e, a.boost!.seconds);
    if (a.look === 'purge' && this.eyes.sees(e)) this.purge(state, e, a, p.heroId);
    if (a.look === 'mantle') this.mantle(state, e, a.boost!.seconds);
    if (a.look === 'void' && a.boost) this.veil(state, e, a.boost.seconds + this.lag);
    if (a.look === 'grace') this.halo(state, e, a.boost!.seconds + this.lag);
    if (a.look === 'blossom') this.garland(state, e, a.boost!.seconds + this.lag);
  }

  /** Marks the ground that a blow is about to strike, for as long as it takes to land. What comes down in a chosen place has its mark in addZone(). */
  private warn(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, a: Ability, hero: number) {
    const { shape } = a;
    if (shape?.kind === 'area' || a.look === 'breath' || !(a.hit || a.combo)) return; // her flames are easy enough to see
    const rim = state.players[e.player].team === this.team ? a.color : DANGER;
    const rushes = a.dash && !(shape?.kind === 'nova' && shape.start) ? a.dash[e.rank - 1] / (a.pace ?? HERO.dashSpeed) : 0;
    const mark = (ground: NonNullable<ReturnType<typeof groundOf>>, from: number, lasts: number, follows = false) => {
      const w = new Warning(ground, themeOf(a), rim);
      w.root.position.set(e.x, 0.16, e.z);
      w.root.rotation.y = e.facing;
      const life = from + lasts + 0.08;
      this.flash(w.root, life, (t) => {
        const age = t * life - from;
        const by = (this.state ?? state).units.find((u) => u.id === hero);
        const at = follows ? this.eyes.position(hero) : e;
        w.root.visible = age >= 0 && !!at && !!by && isAlive(by) && this.eyes.sees(at);
        if (at) { w.root.position.x = at.x; w.root.position.z = at.z; }
        w.show(age / lasts, age, 1 - Math.max(0, age - lasts) / 0.08);
      });
    };
    if (a.combo && shape?.kind === 'arc') {
      const { at, bash } = a.combo;
      mark(groundOf(a)!, 0, at[at.length - 1]);
      mark({ kind: 'wedge', radius: bash.range, arc: bash.arc }, at[at.length - 1], bash.at - at[at.length - 1]);
      return;
    }
    const ground = groundOf(a);
    const waits = a.hit?.dooms ?? a.pounce?.down ?? (a.windup ?? 0) + (shape?.kind === 'nova' ? rushes : 0);
    if (ground && waits > 0.1) mark(ground, 0, waits, !!a.pounce || rushes > 0);
  }

  private cast(e: Extract<GameEvent, { type: 'cast' }>, a: Ability) {
    const { shape } = a;
    const reach = (a.dash ?? a.blink)?.[e.rank - 1];
    if (shape?.kind === 'arc' && !a.combo && !a.windup) {
      this.ahead(e, e.facing, flat(new THREE.RingGeometry(shape.range * 0.4, shape.range, 32, 1, -Math.PI / 2 - shape.arc / 2, shape.arc)), a.color, 0.3,
        (m, t) => m.scale.setScalar(0.6 + 0.4 * Math.min(1, t * 2)));
    }
    if (shape?.kind === 'line' && !a.windup && a.look !== 'mirror') {
      this.ahead(e, e.facing, new THREE.ConeGeometry(shape.width / 2, 1, 4).rotateX(Math.PI / 2).translate(0, 0, 0.5), a.color, 0.35,
        (m, t) => m.scale.set(1, 0.4, shape.range * Math.min(1, 0.3 + t * 2.5)));
      this.ahead(e, e.facing, flat(new THREE.PlaneGeometry(shape.width, 1)).translate(0, -1.2, 0.5), a.color, 0.5,
        (m, t) => { m.scale.z = shape.range * Math.min(1, 0.3 + t * 2.5); });
    }
    if (shape?.kind === 'nova' && !a.windup && a.look !== 'feast' && a.look !== 'pulse' && a.look !== 'purge' && (!reach || shape.start)) this.wave(e, shape.radius, a.color);
    if (a.look === 'gust') for (let i = 0; i < 40; i++) {
      const q = (i / 40) * Math.PI * 2;
      this.fire.toss(e.x + Math.cos(q) * 1.5, 0.4, e.z + Math.sin(q) * 1.5, Math.cos(q) * 10, 0.8 + Math.random(), Math.sin(q) * 10, { size: 0.55, life: 0.5, ramp: 'dust', lift: 1 });
    }
    if (reach && !a.windup && a.look !== 'step' && a.look !== 'gust' && a.look !== 'ram' && a.look !== 'shade' && a.look !== 'mirror' && a.look !== 'pounce') {
      this.ahead(e, e.facing, flat(new THREE.PlaneGeometry(2.6, 1)).translate(0, 0, 0.5), a.color, 0.4, (m, t) => { m.scale.z = reach * Math.min(1, t * 2); });
      if (a.blink) this.burst(e, 2.6, a.color);
    }
    if (a.look === 'slam') this.fire.burst(e, 0.4, 40, 8, { size: 0.5, life: 0.55, ramp: 'dust', lift: 1 });
    if (a.look === 'pounce') for (let i = 0; i < 26; i++) this.fire.toss(e.x + jitter(1.4), 0.4, e.z + jitter(1.4), jitter(3) - Math.sin(e.facing) * 5, 1 + Math.random() * 2, jitter(3) - Math.cos(e.facing) * 5, { size: 0.5, life: 0.5, ramp: 'dust', lift: 1 });
    if (a.summon && a.look !== 'howl') this.wave(e, 5, a.color);
    if (a.gives === 'self' && a.look !== 'pool' && a.look !== 'blaze' && a.look !== 'step' && a.look !== 'drool' && a.look !== 'vanish' && a.look !== 'shade' && a.look !== 'windorb' && a.look !== 'moon' && a.look !== 'prime' && a.look !== 'ball') this.rise(e, a.color);
    else if (typeof a.gives === 'object') {
      if ('friends' in a.gives) { if (a.look !== 'pulse') this.wave(e, a.gives.friends, a.color); }
      else { if (a.look !== 'grace' && a.look !== 'crown' && a.look !== 'mantle') this.rise(e.to, a.color); if (a.look !== 'crown' && a.look !== 'mantle') this.pillar(e.to, a.color, 1.8, 0.6); }
    }
  }

  // ---- Zephon, see storm.ts

  private nearestTo(state: GameState, to: Point, hero: number) {
    const team = state.units.find((u) => u.id === hero)?.team;
    return state.units.filter((u) => u.team !== team).sort((a, b) => Math.hypot(a.x - to.x, a.z - to.z) - Math.hypot(b.x - to.x, b.z - to.z))[0];
  }

  /** Out of all his fingers into the first one, and from each on to the next a moment later. */
  private fork(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number) {
    const prey = this.nearestTo(state, e.to, hero);
    if (!prey || (!this.eyes.sees(e) && !this.eyes.sees(e.to))) return;
    const n = this.leaps++;
    const follow = (u: Unit, last = new THREE.Vector3(u.x, u.kind === 'hero' ? 4 : 1.5, u.z)) => () => { const at = this.eyes.position(u.id); return at ? last.setX(at.x).setZ(at.z) : last; };
    const to = follow(prey);
    const big = prey.kind === 'hero' ? 1 : 0.7;
    const before = n ? this.nearestTo(state, e, hero) : null;
    const from = before && follow(before);
    const start = new THREE.Vector3(e.x, 5, e.z);
    this.act(forked(() => { const by = this.eyes.storm(hero); return from ? [from().clone()] : by ? [by.tip('l'), by.tip('r')] : [start]; }, () => to().clone(), FORKS + 0.07 * n, big));
  }

  /** Where a thrown bolt has just hit. */
  crackle(at: THREE.Vector3) { this.act(forked(() => [at.clone().add(tail.set(jitter(1.2), 1.4, jitter(1.2)))], () => at, 0, 0.6)); }

  private ring(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, seconds: number) {
    const held = this.nearestTo(state, e.to, hero);
    if (!held) return;
    const big = held.kind === 'hero';
    const holds = () => held.hp > 0;
    this.cover(held.id, held.fx.stun ? 'stun' : 'slow', this.act(thunderRing(() => { const at = this.eyes.position(held.id); return at && this.eyes.sees(at) ? new THREE.Vector3(at.x, 0, at.z) : null; }, holds, seconds, big ? 2.5 : radiusOf(held) * 1.7, big ? 7 : 3)));
  }

  private gathers(state: GameState, hero: number, wait: number) {
    const under = state.units.filter((u) => u.fx.doom?.by === hero && u.fx.doom.left > wait - 0.1);
    if (!under.length) return;
    this.act(stormfront(under.map((u) => ({ big: u.kind === 'hero' ? 1 : Math.max(0.5, Math.min(1.1, radiusOf(u) * 0.55)), at: () => { const at = u.hp > 0 ? this.eyes.position(u.id) : null; return at && this.eyes.sees(at) ? at : null; } })), wait));
  }

  // ---- Vorgath, see blood.ts

  /** Someone's middle, for as long as they can be seen. */
  private middle(u: Unit) { const at = this.eyes.position(u.id); return at && this.eyes.sees(at) ? new THREE.Vector3(at.x, u.kind === 'hero' ? 4 : isBoss(u.kind) ? 3.5 : isFlying(u) ? FLIGHT + 1.6 : 1.6, at.z) : null; }

  /** A blow of his cane has just met someone. */
  bleed(at: Point, high: number) { this.act(bled(), new THREE.Vector3(at.x, high, at.z)); }

  private drain(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, bites: readonly number[]) {
    const prey = this.nearestTo(state, e.to, hero);
    if (prey) this.act(drawn(() => this.middle(prey), () => this.eyes.vampire(hero)?.jewel() ?? null, bites));
  }

  private banquet(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, radius: number) {
    const prey = this.nearestTo(state, e.to, hero);
    const by = () => this.eyes.vampire(hero);
    const here = () => { const p = by() && this.eyes.position(hero); return p ? new THREE.Vector3(p.x, 0, p.z) : null; };
    const team = state.units.find((u) => u.id === hero)?.team;
    this.act(feast(() => prey && this.middle(prey), () => by()?.mouth() ?? null, () => by()?.jewel() ?? null, here, () => {
      const at = here();
      return !at ? [] : (this.state ?? state).units.filter((u) => u.team !== team && u.id !== prey?.id && isAlive(u) && Math.hypot(u.x - at.x, u.z - at.z) - radiusOf(u) < radius).flatMap((u) => this.middle(u) ?? []);
    }));
  }

  // ---- Old Marrow, see voodoo.ts

  private hex(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, seconds: number) {
    const prey = this.nearestTo(state, e.to, hero);
    if (!prey) return;
    const big = prey.kind === 'hero';
    const act = this.act(hexed(() => this.eyes.voodoo(hero)?.mouth() ?? null,
      () => { const at = this.eyes.position(prey.id); return at && this.eyes.sees(at) ? new THREE.Vector3(at.x, 0, at.z) : null; },
      () => prey.hp > 0, seconds, big ? 2.7 : radiusOf(prey) + 1.2, big ? 4.7 : 2.6));
    this.cover(prey.id, 'silence', act);
    this.cover(prey.id, 'slow', act);
  }

  /** What stays where he put it: see addZone(). */
  private raise(a: Ability, l: { radius: number }, at: Point, team: Team, hero: number, units: () => Unit[]) {
    if (a.look === 'totem') return new Totem(l.radius);
    const from = this.eyes.voodoo(hero)?.mouth().sub(new THREE.Vector3(at.x, 0, at.z)) ?? null;
    return new Serpent(l.radius, !!a.aloft, a.zone!.every, () => units().filter((u) => u.team !== team && isAlive(u) && Math.hypot(u.x - at.x, u.z - at.z) - radiusOf(u) < l.radius)
      .map((u) => ({ at: () => { const p = isAlive(u) ? this.eyes.position(u.id) : null; return p && new THREE.Vector3(p.x, u.kind === 'hero' ? 5 : 1.8, p.z); } })), from);
  }

  // ---- Bram, see gunner.ts

  /** One shot from a barrel to the middle of someone, `high` above the ground. */
  slug(gunner: Gunner, by: number, target: number, high: number) {
    const [him, prey, from] = [this.eyes.position(by), this.eyes.position(target), gunner.muzzle(gunner.spent ? 1 : -1)];
    this.act(slug(him && prey ? before(from, him, prey) : from, () => { const at = this.eyes.position(target); return at && new THREE.Vector3(at.x, high, at.z); }, gunner.hot));
  }

  private pellets(state: GameState, e: Point, hero: number, range: number, arc: number) {
    const facing = state.units.find((u) => u.id === hero)?.facing ?? 0;
    const out = this.eyes.gunner(hero)?.muzzle() ?? new THREE.Vector3(e.x, 4, e.z);
    this.act(buckshot(range, arc, new THREE.Vector3(0, out.y, Math.hypot(out.x - e.x, out.z - e.z))), new THREE.Vector3(e.x, 0, e.z), facing);
  }

  /** The flask from his hand, turning over on its way to the ground. */
  private flask(l: Lying, caster: number): Thrown {
    return { leaves: TOSSES, fly: null, begin: () => {
      const by = this.eyes.gunner(caster);
      if (!by) return () => {};
      const [mesh, from, to, drip] = [by.loose(), by.hand().sub(l.root.position), new THREE.Vector3(0, 0.3, 0), new Drip()];
      const high = 1.6 + from.length() * 0.16;
      l.root.add(mesh);
      return (t, age, dt) => {
        mesh.position.lerpVectors(from, to, t).y += 4 * high * t * (1 - t);
        mesh.rotation.set(-age * 13, 0, age * 3);
        if (!l.root.visible) return;
        const at = mesh.getWorldPosition(new THREE.Vector3());
        for (let n = drip.take(70, dt); n > 0; n--) this.fire.toss(at.x + jitter(0.15), at.y, at.z + jitter(0.15), jitter(0.5), 0.2, jitter(0.5), { size: 0.17, life: 0.35, ramp: 'sun', lift: -1 });
      };
    } };
  }

  /** He finds the one he aims at first, and then fires. See FIRES. */
  private snipe(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number) {
    const id = state.players[e.player].busy?.prey ?? null;
    const at = new THREE.Vector3(e.to.x, 3.6, e.to.z);
    const high = state.units.find((u) => u.id === id)?.kind === 'hero' ? 3.6 : 1.5;
    this.act(longShot(() => { const [m, him] = [this.eyes.gunner(hero)?.muzzle(), this.eyes.position(hero)]; return m && him ? before(m, him, at) : m ?? null; }, () => { const p = id === null ? null : this.eyes.position(id); return p ? at.set(p.x, high, p.z) : at; }, () => !!this.eyes.gunner(hero) && state.units.some((u) => u.id === hero && isAlive(u))));
  }

  // ---- Isolde, see frost.ts

  /** Rime where her staff met the ground, and more of it under everyone it slows. */
  private rime(state: GameState, e: Point, hero: number, radius: number, seconds: number) {
    const heel = this.eyes.queen(hero)?.heel();
    if (heel) this.act(rime(1.7, 1.3), new THREE.Vector3(heel.x, 0, heel.z));
    const team = state.units.find((u) => u.id === hero)?.team;
    const caught = state.units.filter((u) => u.team !== team && 'slow' in u.fx && u.hp > 0 && Math.hypot(u.x - e.x, u.z - e.z) - radiusOf(u) < radius);
    // It lies exactly where she aimed it, and melts there while those it caught are slow.
    const flash = this.act(rime(radius, caught.length ? seconds : 1), new THREE.Vector3(e.x, 0, e.z));
    for (const u of caught) if (u.kind === 'hero') this.cover(u.id, 'slow', flash);
  }

  /** Ice closes round the legs of an enemy and melts for as long as they are held. */
  private entrap(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, seconds: number) {
    const team = state.units.find((u) => u.id === hero)?.team;
    const held = state.units.filter((u) => u.team !== team && u.hp > 0).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    if (held) this.ice(held, () => this.eyes.queen(hero)?.tip() ?? null, seconds);
  }

  private ice(held: Unit, tip: () => THREE.Vector3 | null, seconds: number) {
    const big = held.kind === 'hero';
    const wide = big ? 1.75 : radiusOf(held) * 1.05;
    const flash = this.act(icebound(tip, () => this.eyes.position(held.id), seconds, wide, big ? 3.5 : wide * 1.5, () => { const at = this.eyes.position(held.id); return held.hp > 0 && !!at && this.eyes.sees(at); }));
    this.cover(held.id, 'root', flash);
  }

  /** Armor of frost in the shape of the friend's own. Those whose looks aren't final yet keep the bubble. */
  private mantle(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    const warden = state.players.find((p) => p.heroId === friend.id)?.warden;
    const skin = this.eyes.skin(friend.id);
    if (!warden || !skin || !molds(warden)) { this.rise(e.to, 0xd0f4ff); this.pillar(e.to, 0xd0f4ff, 1.8, 0.6); return; }
    for (const m of this.mantles) if (m.id === friend.id) m.flash.age = m.flash.life;
    const flash = this.act(frostArmor(warden, skin, seconds, () => this.eyes.skin(friend.id) === skin && !!this.eyes.position(friend.id) && this.eyes.sees(this.eyes.position(friend.id)!), () => isAlive(friend) && 'shield' in friend.fx));
    this.mantles.push({ id: friend.id, flash });
    this.cover(friend.id, 'shield', flash);
    this.cover(friend.id, 'tough', flash);
  }

  /** An icicle has reached its target. */
  splinter(at: THREE.Vector3, facing: THREE.Vector3) { this.act(splinters(at.clone(), facing)); }

  /** What comes out of the orb for a curse: a stream to the pool it makes, and a small circle under the caster. */
  private channel(e: Extract<GameEvent, { type: 'cast' }>, a: Ability, hero: number) {
    if (!a.zone || (a.zone.hit?.push ?? 0) < 0) return;
    const reach = Math.min(1, a.zone.range / Math.max(0.01, Math.hypot(e.to.x - e.x, e.to.z - e.z)));
    const to = { x: e.x + (e.to.x - e.x) * reach, z: e.z + (e.to.z - e.z) * reach };
    const root = new THREE.Group();
    const [edge, fill] = [glass(0xa05ad0, 0), glass(a.color, 0)];
    root.add(new THREE.Mesh(flat(new THREE.RingGeometry(2.7, 3, 40)), edge), new THREE.Mesh(flat(new THREE.CircleGeometry(2.7, 40)), fill));
    root.position.set(e.x, 0.2, e.z);
    const [starts, ends, life] = [0.12, 0.6, 1];
    const drip = new Drip();
    let last = 0;
    this.flash(root, life, (t) => {
      const [age, dt] = [t * life, Math.max(0, t * life - last)];
      last = age;
      const shown = Math.min(1, age / 0.25) * Math.min(1, (1 - t) * 3);
      edge.opacity = 0.9 * shown;
      fill.opacity = 0.45 * shown;
      root.scale.setScalar(Math.min(1, 0.3 + age * 2.8));
      if (dt) {
        const q = Math.random() * Math.PI * 2;
        this.fire.toss(e.x + Math.cos(q) * 2.4, 0.4, e.z + Math.sin(q) * 2.4, -Math.sin(q) * 5, 1, Math.cos(q) * 5, { size: 0.35, life: 0.5, ramp: 'void', lift: 0 });
      }
      const orb = age > starts && age < ends ? this.eyes.orb(hero) : null;
      const flight = 0.3;
      for (let n = orb ? drip.take(190, dt) : 0; n > 0; n--) {
        // Thrown so that it comes down where the spell works.
        const [dx, dz] = [to.x + jitter(1.2) - orb!.x, to.z + jitter(1.2) - orb!.z];
        this.fire.toss(orb!.x + jitter(0.2), orb!.y + jitter(0.2), orb!.z + jitter(0.2), dx / flight, (0.6 - orb!.y) / flight + 3, dz / flight, { size: 0.42, life: flight * 1.1, ramp: 'void', lift: -20 });
      }
    });
  }

  /** Flames blown from the mouth, spreading as wide and as far as they burn. */
  private breath(at: Point, hero: number, facing: number, range: number, width: number) {
    const [dx, dz] = [Math.sin(facing), Math.cos(facing)];
    const hands = this.eyes.hands(hero);
    const mouth = hands ? (hands[0].y + hands[1].y) / 2 + 0.5 : 5.4; // she blows over her hands
    const [life, count] = [0.42, 300];
    let sent = 0;
    this.flash(new THREE.Group(), 1, (t) => {
      // It blows for the first half and burns out in the second.
      for (const due = count * Math.min(1, t * 2); sent < due; sent++) {
        const [side, speed] = [jitter(width / 2) / life, (range / life) * (0.72 + Math.random() * 0.28)];
        this.fire.toss(at.x + dx * 1.6, mouth + jitter(0.25), at.z + dz * 1.6, dx * speed + dz * side, (1.6 - mouth) / life + jitter(3), dz * speed - dx * side, { size: 0.85, life, lift: 5 });
      }
    });
  }

  /** The ground cracks open from the hammer to the edge of the hitbox, throwing up dust on its way. */
  quake(at: Point, facing: number, shape: Split) {
    const split = splitGround(shape.kind === 'line' ? { ...shape, from: HAMMERED } : shape);
    split.root.position.set(at.x, 0, at.z);
    split.root.rotation.y = facing;
    const [sin, cos] = [Math.sin(facing), Math.cos(facing)];
    let last = 0;
    this.flash(split.root, SPLIT_SECONDS, (t) => {
      const age = t * SPLIT_SECONDS;
      split.show(age);
      for (const [x, z] of split.breaks(last, age)) {
        for (let i = 0; i < 2; i++) this.fire.toss(at.x + x * cos + z * sin, 0.4, at.z - x * sin + z * cos, jitter(3), 5 + Math.random() * 5, jitter(3), { size: 0.5, life: 0.6, ramp: 'dust', lift: -16 });
      }
      last = age;
    });
  }

  /** Roots come up all over the place, and around everyone they caught, for as long as they hold. */
  private roots(state: GameState, at: Point, radius: number, seconds: number) {
    const caught = state.units.filter((u) => 'root' in u.fx && u.hp > 0 && Math.hypot(u.x - at.x, u.z - at.z) < radius + 2);
    const life = seconds + 0.45;
    const tangle = rootsBurst(radius, this.eyes.ground(at), caught.map((u) => ({ x: u.x - at.x, z: u.z - at.z, wide: u.kind === 'hero' ? 1.5 : 0.7 })));
    tangle.root.position.set(at.x, 0, at.z);
    const flash = this.flash(tangle.root, life, (t) => tangle.show(t * life, life * (1 - t)));
    for (const u of caught) this.cover(u.id, 'root', flash);
    for (let i = 0; i < 46; i++) {
      const [a, r] = [Math.random() * Math.PI * 2, radius * Math.sqrt(Math.random())];
      this.fire.toss(at.x + Math.cos(a) * r, 0.3, at.z + Math.sin(a) * r, jitter(2.5), 5 + Math.random() * 6, jitter(2.5), { size: 0.42, life: 0.6, ramp: 'dust', lift: -18 });
    }
  }

  /** A hand of poison comes out of the ground at the back of an enemy and closes around them for as long as they are stunned. */
  private grasp(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, seconds: number) {
    const held = state.units.filter((u) => u.hp > 0 && u.team !== state.players[e.player].team).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    const hand = graspingHand(Math.max(0.7, seconds));
    // Its palm is always towards the camera, or it can't be read as a hand.
    hand.root.position.set(e.to.x, 0, e.to.z);
    const flash = this.flash(hand.root, hand.life, (t) => {
      const at = held && held.hp > 0 ? this.eyes.position(held.id) : null;
      if (at) hand.root.position.set(at.x, 0, at.z);
      hand.show(t * hand.life);
    });
    if (held) this.cover(held.id, 'stun', flash);
    this.fire.burst(e.to, 0.4, 40, 8, { size: 0.45, life: 0.6, ramp: 'toxic', lift: -6 });
  }

  /** Dandelions circle whoever is being healed. */
  private garland(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    const ring = garland();
    const flash = this.flash(ring.root, seconds, (t) => {
      const at = this.eyes.position(friend.id);
      ring.root.visible = !!at && this.eyes.sees(at);
      if (at) ring.root.position.set(at.x, 0, at.z);
      ring.show(t, t * seconds);
    });
    this.cover(friend.id, 'regen', flash);
  }

  /** The friend a spell was cast on. */
  private friend(state: GameState, e: Extract<GameEvent, { type: 'cast' }>) {
    const team = state.units.find((u) => u.id === state.players[e.player].heroId)?.team;
    const far = (p: Point) => Math.hypot(p.x - e.to.x, p.z - e.to.z);
    return state.units.filter((u) => u.kind === 'hero' && u.team === team && u.hp > 0).sort((a, b) => far(a) - far(b))[0];
  }

  /** A halo rises over a friend and stays above their head for as long as the blessing does. */
  private halo(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    // A new one replaces the last.
    for (const h of this.halos) if (h.id === friend.id) h.flash.age = h.flash.life;
    const light = blessing(seconds, this.eyes.top(friend.id) - 0.7);
    const flash = this.flash(light.root, light.life, (t) => {
      const at = this.eyes.position(friend.id);
      light.root.visible = !!at && this.eyes.sees(at);
      if (at) light.root.position.set(at.x, 0, at.z);
      light.show(t * light.life);
    });
    this.halos.push({ id: friend.id, flash, seconds });
  }

  /** Night closes round a friend, and stays until the shield is gone. */
  private veil(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    const orb = veil();
    const [life, FADES] = [seconds + 0.35, 0.35];
    let flash: Flash | null = null;
    let last = 0;
    flash = this.flash(orb.root, life, (t) => {
      const age = t * life;
      const now = (this.state ?? state).units.find((u) => u.id === friend.id);
      if (flash && age > 0.2 && age < seconds && (!now?.fx.shield || !isAlive(now))) flash.age = seconds;
      const at = this.eyes.position(friend.id);
      orb.root.visible = !!at && this.eyes.sees(at);
      if (at) orb.root.position.set(at.x, 3.7, at.z);
      const gone = Math.max(0, age - seconds) / FADES;
      orb.show(age, Math.min(1, age / 0.3) * (1 - gone), 1 + 0.25 * gone);
      // Shadows that creep up over it.
      if (at && orb.root.visible) for (let n = orb.drip.take(gone ? 90 : 46, Math.max(0, age - last)); n > 0; n--) {
        const q = Math.random() * Math.PI * 2;
        this.fire.toss(at.x + Math.cos(q) * 3.3, 0.4 + 5 * Math.random(), at.z + Math.sin(q) * 3.3, -Math.sin(q) * 5, 1.6, Math.cos(q) * 5, { size: 0.34, life: 0.6, ramp: 'void', lift: 1 });
      }
      last = age;
    });
    this.cover(friend.id, 'shield', flash);
    this.cover(friend.id, 'immune', flash);
  }

  /** A crown comes down onto a friend and stays above their head until the shield is gone. */
  private crown(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, seconds: number) {
    const friend = this.friend(state, e);
    if (!friend) return;
    for (const c of this.crowns) if (c.id === friend.id) c.flash.age = c.flash.life;
    const light = crown(seconds, this.eyes.top(friend.id) - 1.6);
    const whole = friend.fx.shield?.power ?? 1;
    let worn = 0;
    let last = 0;
    const flash = this.flash(light.root, light.life, (t) => {
      const age = t * light.life;
      const at = this.eyes.position(friend.id);
      light.root.visible = !!at && this.eyes.sees(at);
      const holds = (this.state ?? state).units.find((u) => u.id === friend.id)?.fx.shield?.power ?? 0;
      worn = Math.max(worn, Math.min(1, worn + (age - last) * 4, 1 - holds / whole));
      light.show(age, worn);
      if (at && light.root.visible) {
        light.root.position.set(at.x, 0, at.z);
        // Holy particles circle them on their way up to the crown.
        for (let n = age < seconds ? this.holy.take(`crown ${friend.id}`, age < 0.6 ? 90 : 20, Math.max(0, age - last)) : 0; n > 0; n--) {
          const [q, wide, high] = [Math.random() * 6.3, 1.7 + Math.random() * 0.8, this.eyes.top(friend.id) - 1];
          this.holy.send((k, out) => { const p = this.eyes.position(friend.id) ?? at; out.set(p.x + Math.cos(q + 5 * k) * wide, 0.3 + high * k, p.z + Math.sin(q + 5 * k) * wide); }, 1 + 0.4 * Math.random(), 0.11);
        }
      }
      last = age;
    });
    this.crowns.push({ id: friend.id, by: state.players[e.player].heroId, flash, seconds });
    this.cover(friend.id, 'shield', flash);
  }

  /** Waves of holy particles flow out of the paladin as far as the light burns, and some rise around the friend it heals. */
  private purge(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, a: Ability, hero: number) {
    const radius = a.shape?.kind === 'nova' ? a.shape.radius : 6;
    const root = new THREE.Group();
    const life = WAVES[WAVES.length - 1] + FLOWS;
    const rings = WAVES.map(() => new THREE.Mesh(flat(new THREE.RingGeometry(0.9, 1, 56)), glass(0xffe58a, 0)));
    root.add(...rings);
    let last = 0;
    this.flash(root, life, (t) => {
      const age = t * life;
      const at = this.eyes.position(hero) ?? e;
      root.position.set(at.x, 0.3, at.z);
      root.visible = this.eyes.sees(at);
      WAVES.forEach((due, i) => {
        if (last < due && age >= due && root.visible) this.holy.wave(at.x, at.z, 1, radius, FLOWS, 0.24, 96);
        const k = Math.min(1, Math.max(0, (age - due) / FLOWS));
        rings[i].scale.setScalar(1 + (radius - 1) * (1 - (1 - k) ** 1.7));
        rings[i].material.opacity = k > 0 ? 0.55 * (1 - k) : 0;
      });
      last = age;
    });
    const friend = this.friend(state, e);
    if (friend) for (let i = 0; i < 40; i++) this.holy.rise(friend.x + jitter(1.8), 0.2 + 2 * Math.random(), friend.z + jitter(1.8), 4 + 4 * Math.random(), 0.8 + 0.6 * Math.random(), 0.14, 0.8);
  }

  cover(id: number, kind: FxKind, flash: Flash) {
    // A second one replaces the first.
    for (const c of this.covered) if (c.id === id && c.kind === kind && kind === 'regen') c.flash.age = c.flash.life;
    this.covered = this.covered.filter((c) => c.id !== id || c.kind !== kind);
    this.covered.push({ id, kind, flash });
  }

  /** The effects on someone that already show in a way of their own. */
  covers(id: number): FxKind[] {
    const kinds = this.covered.filter((c) => c.id === id).map((c) => c.kind);
    // Among the dandelions, the petals that rise already show the healing.
    const at = this.eyes.position(id);
    if (at && [...this.zones.values()].some((l) => l.flowers && Math.hypot(at.x - l.root.position.x, at.z - l.root.position.z) < l.radius + 4)) kinds.push('regen');
    if (at && [...this.zones.values()].some((l) => l.stays instanceof Totem && Math.hypot(at.x - l.root.position.x, at.z - l.root.position.z) < l.radius + 4)) kinds.push('regen');
    if (this.eyes.butcher(id)?.drooling) kinds.push('regen');
    if (this.haunts.has(id) || this.drained.has(id)) kinds.push('weak');
    if (this.wings.some((w) => w.shows(id))) kinds.push('regen', 'tough');
    return kinds;
  }

  /** The swirl flares up and then slowly fades. */
  private sunburst(at: Point, radius: number) {
    const swirl = sunSwirl(radius);
    const root = new THREE.Group();
    const paint = glass(0xffe08a, 0.5);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.95, 9, 24, 1, true).translate(0, 4.5, 0), paint);
    root.add(swirl.mesh, beam);
    root.position.set(at.x, 0, at.z);
    this.flash(root, 1.3, (t) => {
      swirl.show(1 - t * t, 1);
      paint.opacity = 0.5 * Math.max(0, 1 - t * 3);
      beam.scale.set(1, 0.4 + Math.min(1, t * 5) * 0.6, 1);
    });
    for (let i = 0; i < 70; i++) {
      const [a, r] = [Math.random() * Math.PI * 2, radius * Math.sqrt(Math.random())];
      // Around the middle and up.
      this.fire.toss(at.x + Math.cos(a) * r, 0.4, at.z + Math.sin(a) * r, -Math.sin(a) * r * 1.6, 4 + Math.random() * 9, Math.cos(a) * r * 1.6, { size: 0.5, life: 0.75, ramp: 'sun', lift: 2 });
    }
  }

  /** A bang that fills the whole circle and leaves the ground black. With the whole bag, the rest of it goes off all around right after. */
  explode(at: Point, radius: number, whole: boolean, much = whole ? 2.4 : 1) {
    const root = new THREE.Group();
    const [black, light] = [glass(0x140c08, 0), glass(0xfff0c0, 0)];
    const scorch = new THREE.Mesh(flat(new THREE.CircleGeometry(radius * 0.8, 14)), black);
    const ball = new THREE.Mesh(BALL, light);
    scorch.position.y = 0.13;
    root.add(scorch, ball);
    root.position.set(at.x, 0, at.z);
    blaze(at, radius, much, this.fire);
    this.wave(at, radius, 0xffa040);
    const life = whole ? 3.4 : 1.9;
    let popped = 0;
    this.flash(root, life, (t) => {
      const age = t * life;
      const { flash, scorch: dark } = embers(age, life);
      light.opacity = 0.95 * flash;
      ball.scale.setScalar(radius * (0.3 + 2.2 * Math.min(0.16, age)));
      ball.visible = flash > 0;
      black.opacity = 0.62 * dark;
      for (const due = whole ? Math.min(12, Math.floor((age - 0.08) / 0.05)) : 0; popped < due; popped++) {
        const [a, r] = [popped * 2.4, radius * (0.35 + 0.5 * Math.random())];
        pop(tail.set(at.x + Math.cos(a) * r, 0.7, at.z + Math.sin(a) * r), this.fire);
      }
    });
  }

  /** What comes down in a chosen place out of the hand of the one who aimed. */
  private throws(a: Ability, l: Lying, team: Team, caster: number): Thrown | null {
    if (a.look === 'flask') return this.flask(l, caster);
    if (a.look !== 'dynamite' && a.look !== 'molotov') return null;
    const start = (thing: 'stick' | 'mol') => {
      const from = this.eyes.bomber(caster)?.where(thing);
      const by = this.eyes.position(caster) ?? l.root.position;
      return (from ?? new THREE.Vector3(by.x, 5, by.z)).sub(l.root.position);
    };
    const drip = new Drip();
    return { leaves: FLUNG, fly: null, begin: () => {
      const thing = a.look === 'molotov' ? 'mol' : 'stick';
      const stick = this.eyes.bomber(caster)?.loose(thing);
      if (!stick) return () => {};
      const [from, to] = [start(thing), new THREE.Vector3(0, 0.35, 0)];
      l.root.add(stick);
      return (t, age, dt) => { tumble(stick, from, to, t, 1 + from.length() * 0.12, age, 17); if (l.root.visible) fizz(stick, drip, dt, this.fire, 150); };
    } };
  }

  private blade(at: Point, color: number) {
    const paint = glass(color, 0.9);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(1.3, 9, 4).rotateX(Math.PI), paint);
    this.flash(mesh, 0.55, (t) => {
      mesh.position.set(at.x, 4.5 + 10 * Math.max(0, 1 - t * 3), at.z);
      paint.opacity = 0.9 * (1 - t);
    });
  }

  // -------------------------------------------------------------- things that stay

  /** Call after each game step. */
  sync(state: GameState, team: Team) {
    this.team = team;
    this.state = state;
    // The dandelions go when the one they circle falls.
    for (const c of this.covered) if (c.kind === 'regen' && !state.units.some((u) => u.id === c.id && u.hp > 0)) c.flash.age = c.flash.life;
    // Nor does a halo stay above someone who has fallen.
    for (const h of this.halos) if (!state.units.some((u) => u.id === h.id && u.hp > 0)) h.flash.age = Math.max(h.flash.age, h.seconds);
    // A crown fades as soon as the shield is used up.
    for (const c of this.crowns) if (!state.units.some((u) => u.id === c.id && u.hp > 0 && u.fx.shield)) { c.flash.age = Math.max(c.flash.age, c.seconds); this.eyes.paladin(c.by)?.spent(); }
    for (const o of this.orbs) o.holds &&= state.units.some((u) => u.id === o.id && isAlive(u));
    const alive = new Set<number>();
    for (const m of state.shots) {
      alive.add(m.id);
      let f = this.shots.get(m.id);
      if (!f) this.shots.set(m.id, (f = this.addShot(abilityOf(state.players[m.player], m.slot), m.by, m, m.wait > 0)));
      if (f.waits && m.wait <= 0) { f.waits = false; f.age = 0; f.ball.visible = true; f.to = { x: m.x, z: m.z }; f.start = this.leaves(f); if (f.look === 'axe') this.arm(f); if (f.look === 'hook') this.reel(f); if (f.look === 'glass') this.fling(state, f); if (f.look === 'windblade') this.gale(m.id, f); if (f.look === 'lance') { const lance = this.eyes.seraph(f.caster)?.loose(); if (lance) f.ball.add(lance); } f.root.userData = { dx: Math.sin(f.root.rotation.y), dz: Math.cos(f.root.rotation.y) }; }
      // It has just hit someone, and leaps on to the next.
      if (f.look === 'lash' && !f.waits && m.hit.length > f.color) { f.color = m.hit.length; f.age = 0; f.start = null; if (f.root.visible) this.fire.burst(f.to, 3.4, 34, 9, { size: 0.4, life: 0.45, ramp: 'void', lift: -4 }); }
      f.from = f.to;
      f.to = { x: m.x, z: m.z };
      f.root.visible = this.eyes.sees(m);
      f.root.rotation.y = Math.atan2(m.dx, m.dz);
    }
    for (const [id, f] of this.shots) {
      if (alive.has(id)) continue;
      // What never left the hands leaves nothing behind.
      if (f.root.visible && !f.waits) {
        if (f.look === 'lash') this.fire.burst(f.to, 3.4, 44, 10, { size: 0.42, life: 0.5, ramp: 'void', lift: -4 });
        else if (f.look === 'hook') { if (f.met) this.fire.burst(f.to, f.root.position.y, 10, 6, { size: 0.3, life: 0.3, ramp: 'dust', lift: -10 }); }
        else if (f.look === 'crescent') { this.fire.burst(f.to, f.root.position.y + 0.4, 90, 15, { size: 0.8, life: 0.6 }); this.wave(f.to, f.size * 0.8, f.color); }
        else if (f.look === 'axe') this.stick(f, state.zones.find((z) => z.by === f.caster && IdeaView.owns(state, z, team) && Math.hypot(z.x - f.to.x, z.z - f.to.z) < 6)?.id);
        else if (f.look === 'bat') { /* it flies on, see blood.ts */ }
        else if (f.look === 'windblade') { /* its flakes scatter by themselves, see wind.ts */ }
        else if (f.look === 'glass') this.fire.burst(f.to, f.root.position.y, 34, 9, { size: 0.3, life: 0.4, ramp: 'void', lift: -8 });
        else if (f.look === 'lance') this.shatter(f);
        else if (f.look === 'volley') this.fire.burst(f.to, f.root.position.y, 7, 5, { size: 0.28, life: 0.3, ramp: 'dust', lift: -10 });
        else if (f.look === 'frost') this.fire.burst(f.to, f.root.position.y, 46, 9, { size: 0.42, life: 0.5, ramp: 'frost', lift: -8 });
        else if (f.look === 'comet') { this.fire.burst(f.to, f.root.position.y, 130, 16, { size: 0.62, life: 0.75, ramp: 'frost', lift: -8 }); this.wave(f.to, f.size * 1.4, f.color); }
        else if (f.look === 'smite') { this.holy.burst(f.root.position, 70, 4.2, 0.2); this.wave(f.to, f.size * 1.5, f.color); }
        else this.burst(f.to, f.size * 1.2, f.color);
        if (f.look === 'void') this.fire.burst(f.to, 2, 50, 9, { size: 0.5, life: 0.5, ramp: 'void' });
      }
      if (f.met) f.met(this.caught(state, f));
      this.drop(this.shots, id);
    }
    this.ideas.sync(state, team, (p) => this.eyes.sees(p), (id) => this.eyes.position(id));
    // Whoever struck Isolde's shield up close: ice closes round their legs, as with Icebound.
    for (const u of state.units) {
      if (!u.fx.thawed) { this.chilled.delete(u.id); continue; }
      if (this.chilled.has(u.id) || !u.fx.root) continue;
      this.chilled.add(u.id);
      if (this.eyes.sees(u)) this.ice(u, () => null, u.fx.root.left);
    }
    this.drained.clear();
    for (const u of state.units) {
      const by = u.fx.weak && isAlive(u) ? state.units.find((o) => o.id === u.fx.weak!.by)?.warden : null;
      if (by === 'vorgath') this.drained.add(u.id);
      if (by !== 'marrow' || this.haunts.has(u.id)) continue;
      const big = u.kind === 'hero';
      const cursed = () => (this.state ?? state).units.some((o) => o.id === u.id && o.fx.weak && isAlive(o));
      this.haunts.set(u.id, this.act(hexed(() => null, () => { const at = this.eyes.position(u.id); return at && this.eyes.sees(at) ? new THREE.Vector3(at.x, 0, at.z) : null; }, cursed, 30, big ? 2.5 : radiusOf(u) + 0.8, big ? 5.4 : 2.4, big ? 0.55 : 0.42)));
    }
    for (const [id, f] of this.haunts) if (!state.units.some((u) => u.id === id && u.fx.weak && isAlive(u)) || !this.flashes.includes(f)) this.haunts.delete(id);
    for (const z of state.zones) {
      if (IdeaView.owns(state, z, team)) continue;
      alive.add(z.id);
      const p = state.players[z.player];
      let l = this.zones.get(z.id);
      if (!l) this.zones.set(z.id, (l = z.tail ? this.addTail(abilityOf(p, z.slot), z.left, p.team === team, z.by) : this.addZone(abilityOf(p, z.slot), z.lands, z.left, p.team === team, z.by, z, p.team, () => (this.state ?? state).units)));
      const fresh = !l.age && !l.thrown;
      l.left = z.left;
      l.root.visible = this.eyes.sees(z);
      l.root.position.set(z.x, 0, z.z);
      if (fresh && z.lands) {
        const a = abilityOf(p, z.slot);
        l.thrown = this.throws(a, l, p.team, z.by);
        if (a.look === 'whirlwind' && l.root.visible) this.act(whirlwind(l.radius, z.left, a.hit!.stun![z.rank - 1]), new THREE.Vector3(z.x, 0, z.z));
      }
      if (fresh && l.root.visible) l.puddle?.splash();
      if (fresh && !z.lands && l.root.visible && abilityOf(p, z.slot).look === 'snow') this.act(snowfall(l.radius, z.left), new THREE.Vector3(z.x, 0, z.z));
      if (l.flowers) this.heals(l, state, z, p.team);
      // He has wings wherever he stands, everyone else for as long as they heal.
      l.wings?.give(state.units.filter((u) => u.team === p.team && isAlive(u) && (u.id === z.by || Math.hypot(u.x - z.x, u.z - z.z) - radiusOf(u) < l!.radius)).map((u) => u.id), (id) => this.eyes.back(id));
    }
    for (const id of [...this.zones.keys()]) if (!alive.has(id)) { this.unwind(this.zones.get(id)!); this.drop(this.zones, id); }
  }

  /** Dandelion seeds circle every friend in the ring, just as they do around someone healed by Blossom. */
  private heals(l: Lying, state: GameState, at: Point, team: Team) {
    for (const h of l.healed.values()) h.inside = false;
    for (const u of state.units) {
      // Her flower people go without, or their little crowd would vanish among the seeds.
      if (u.kind === 'carnation' || u.team !== team || !isAlive(u) || Math.hypot(u.x - at.x, u.z - at.z) - radiusOf(u) >= l.radius) continue;
      let h = l.healed.get(u.id);
      if (!h) {
        const ring = u.kind === 'hero' ? garland() : garland(3, 0.6);
        l.healed.set(u.id, (h = { ring, age: 0, inside: true, share: 1, out: this.blooms(u.id) ? OUTER : INNER }));
        // Placed by the one they circle, not by the ring on the ground.
        this.scene.add(ring.root);
      }
      h.inside = true;
    }
  }

  /** Their shape and paint are shared, so there is nothing else to clean up. */
  private unwind(l: Lying) { for (const h of l.healed.values()) this.scene.remove(h.ring.root); }

  /** Whether the seeds of Blossom circle someone right now. */
  private blooms(id: number) { return this.covered.some((c) => c.id === id && c.kind === 'regen'); }

  private circle(l: Lying, dt: number) {
    for (const [id, h] of l.healed) {
      const at = this.eyes.position(id);
      h.age += dt;
      h.share = Math.min(1, Math.max(0, h.share + (h.inside ? dt : -dt) * 4));
      if (!at || (!h.inside && !h.share)) { this.scene.remove(h.ring.root); l.healed.delete(id); continue; }
      h.ring.root.visible = this.eyes.sees(at);
      h.ring.root.position.set(at.x, 0, at.z);
      // The other way round than Blossom's, so that two rings read as two.
      h.ring.root.rotation.y = -3 * h.age;
      h.out += ((this.blooms(id) ? OUTER : INNER) - h.out) * Math.min(1, dt * 5);
      const round = h.age % SINK;
      // Each new round of seeds opens as the last one goes into the ground.
      h.ring.show(round / SINK, h.age, h.share * Math.min(1, round * 4, l.left * 4), h.out);
    }
  }

  private drop<T extends { root: THREE.Object3D }>(from: Map<number, T>, id: number) {
    const { root } = from.get(id)!;
    this.scene.remove(root);
    free(root);
    from.delete(id);
  }

  /** Where a shot comes from: an orb, or the hand that throws. */
  private leaves(f: Flying): THREE.Vector3 | null {
    if (f.look === 'crescent') {
      const hands = this.eyes.hands(f.caster);
      return hands && hands[0].lerp(hands[1], 0.5);
    }
    if (f.look === 'smite') return this.eyes.paladin(f.caster)?.head() ?? null;
    if (BOWED.has(f.look)) return this.eyes.ranger(f.caster)?.nock() ?? null;
    if (f.look === 'lash') return this.eyes.voodoo(f.caster)?.mouth() ?? null;
    if (f.look === 'hook') return this.eyes.hands(f.caster)?.[0] ?? null;
    if (f.look === 'windblade') return null;
    return f.look === 'axe' || f.look === 'lance' || f.look === 'glass' ? this.eyes.hands(f.caster)?.[1] ?? null : this.eyes.orb(f.caster);
  }

  /** Who a hook has just met. */
  private caught(state: GameState, f: Flying): number | null {
    const near = state.events.flatMap((e) => e.type === 'hit' && e.by === f.caster ? state.units.filter((u) => u.id === e.target) : [])
      .map((u) => ({ id: u.id, far: Math.hypot(u.x - f.to.x, u.z - f.to.z) })).sort((a, b) => a.far - b.far)[0];
    return near && near.far < 6 ? near.id : null;
  }

  /** The hook itself on its chain: out to where the shot goes, and back into the fist together with whoever it has met. */
  private reel(f: Flying) {
    const by = this.eyes.butcher(f.caster);
    if (!by) return;
    const hook = new Cast(by, BUTCHER);
    const [life, at, hand] = [3, new THREE.Vector3(), new THREE.Vector3()];
    let [stage, caught, last, home]: ['out' | 'back' | 'home', number | null, number, number] = ['out', null, 0, 0];
    let flash: Flash | null = null;
    flash = this.flash(hook.root, life, (t) => {
      const [age, dt] = [t * life, t * life - last];
      last = age;
      by.hand(hand);
      if (stage === 'out') at.copy(f.root.position);
      else {
        home += dt;
        const p = caught === null ? null : this.eyes.position(caught);
        if (stage === 'back' && p) { at.set(p.x, at.y + (3 - at.y) * Math.min(1, dt * 12), p.z); if (home > 1.2 || (home > 0.15 && Math.hypot(p.x - hand.x, p.z - hand.z) < 6)) stage = 'home'; }
        else {
          stage = 'home';
          const far = at.distanceTo(hand);
          at.lerp(hand, far < 0.01 ? 1 : Math.min(1, (dt * REELS) / far));
        }
      }
      hook.root.visible = f.root.visible || stage !== 'out';
      hook.at(at, stage === 'out' ? 0.7 : 0.15);
      if (!by.out || by.down || t >= 1 || (stage === 'home' && at.distanceTo(hand) < 0.6)) { hook.done(); if (flash) flash.age = life; }
    });
    f.met = (id) => { stage = 'back'; caught = id; by.hauls = true; };
  }

  /** The hook goes into an enemy and the chain holds them there until he has eaten. */
  private devour(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number, seconds: number) {
    const by = this.eyes.butcher(hero);
    const prey = state.units.filter((u) => u.team !== state.players[e.player].team).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    if (!by || !prey) return;
    const hook = new Cast(by, BUTCHER);
    const [life, at, hand] = [seconds + 0.25, new THREE.Vector3(), new THREE.Vector3()];
    const high = prey.kind === 'hero' ? 4 : 1.7;
    let flash: Flash | null = null;
    flash = this.flash(hook.root, life, (t) => {
      const age = t * life;
      by.hand(hand);
      const p = this.eyes.position(prey.id) ?? e.to;
      const from = this.eyes.position(hero) ?? e;
      const far = Math.max(0.01, Math.hypot(p.x - from.x, p.z - from.z));
      // In the side of them that faces him.
      at.set(p.x - ((p.x - from.x) / far) * 0.9, high, p.z - ((p.z - from.z) / far) * 0.9);
      // In with the swing of the arm, and out again after the last bite.
      at.lerpVectors(hand, at, Math.min(1, Math.max(0, (age - 0.08) / 0.12)) * Math.min(1, Math.max(0, (life - age) / 0.16)));
      hook.at(at, 0);
      if (!by.out || by.down || t >= 1) { hook.done(); if (flash) flash.age = life; }
    });
  }

  // ---- Brannoc, see captain.ts

  act(act: Act, at?: THREE.Vector3, facing?: number) {
    if (at) act.root.position.copy(at);
    if (facing !== undefined) act.root.rotation.y = facing;
    let was = 0;
    return this.flash(act.root, act.life, (t) => { const age = t * act.life; act.move(age, age - was); was = age; });
  }

  /** Three cuts and a shove, each where he stands and looks by then. */
  private combo(hero: number, e: Extract<GameEvent, { type: 'cast' }>, { combo, shape }: Ability) {
    if (!combo || shape?.kind !== 'arc') return;
    const cues: Array<[number, () => void]> = combo.at.map((at, i) => [at - 0.09, () => {
      const p = this.eyes.position(hero)!;
      this.act(sweep(shape.range, shape.arc, i === 1, [0.1, 0.14, 0.42][i]), new THREE.Vector3(p.x, 4.6, p.z), this.eyes.facing(hero));
    }]);
    cues.push([combo.bash.at - 0.03, () => {
      const [p, facing] = [this.eyes.captain(hero)!.shield(), this.eyes.facing(hero)];
      this.act(shove(3, true), p.add(tail.set(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(0.6)), facing);
    }]);
    const life = combo.bash.at + 0.1;
    const none = new THREE.Group();
    this.flash(none, life, (t) => {
      const by = this.eyes.captain(hero);
      if (!by || by.down) { cues.length = 0; return; }
      while (cues.length && t * life >= cues[0][0]) cues.shift()![1]();
    });
  }

  private stab(hero: number, e: Point, range: number, width: number) {
    const at = this.eyes.captain(hero)?.hand() ?? new THREE.Vector3(e.x, 5, e.z);
    const facing = this.eyes.facing(hero);
    this.act(lunge(range - 1, width), new THREE.Vector3(e.x + Math.sin(facing), at.y, e.z + Math.cos(facing)), facing);
  }

  private rush(hero: number, e: Extract<GameEvent, { type: 'cast' }>, a: Ability) {
    const by = this.eyes.captain(hero);
    if (!by) return;
    const seconds = a.dash![e.rank - 1] / a.pace!;
    let last: Point | null = null;
    const act = wedge(() => {
      const p = this.eyes.position(hero);
      if (!p || by.down || (last && Math.hypot(p.x - last.x, p.z - last.z) < 0.02 && Math.hypot(p.x - e.x, p.z - e.z) > 1)) return null;
      last = { ...p };
      for (let i = 0; i < 2; i++) this.fire.toss(p.x + jitter(1), 0.4, p.z + jitter(1), jitter(2) - Math.sin(e.facing) * 4, 1.5, jitter(2) - Math.cos(e.facing) * 4, { size: 0.5, life: 0.5, ramp: 'dust', lift: 1.5 });
      return new THREE.Vector3(p.x + Math.sin(e.facing) * 1.6, 4.1, p.z + Math.cos(e.facing) * 1.6);
    }, e.facing, seconds + 0.05);
    this.act(act);
  }

  private crash(hero: number, e: Point) {
    const facing = this.eyes.facing(hero);
    const at = new THREE.Vector3(e.x + Math.sin(facing) * 2.2, 4.1, e.z + Math.cos(facing) * 2.2);
    this.act(shove(4), at, facing);
    this.fire.burst(at, at.y, 34, 12, { size: 0.19, life: 0.4, ramp: 'sun', lift: -12 });
    this.fire.burst(at, 0.4, 24, 8, { size: 0.5, life: 0.5, ramp: 'dust', lift: 1 });
  }

  /** He stabs the ground, and a phantom of his sword comes up under them. */
  private oath(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number) {
    const by = this.eyes.captain(hero);
    const prey = state.units.filter((u) => u.team !== state.players[e.player].team).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    if (!by || !prey) return this.blade(e.to, 0x8a7bff);
    const facing = Math.atan2(e.to.x - e.x, e.to.z - e.z);
    const from = new THREE.Vector3(e.x + Math.sin(facing) * 2.4, 0, e.z + Math.cos(facing) * 2.4);
    const last = new THREE.Vector3(e.to.x, 0, e.to.z);
    let struck = false;
    const act = phantom(by, from, () => { const p = this.eyes.position(prey.id); return p ? last.set(p.x, 0, p.z) : last; },
      (at) => { for (let i = 0; i < 3; i++) this.fire.toss(at.x + jitter(0.5), at.y, at.z + jitter(0.5), jitter(1.5), 3 + 2 * Math.random(), jitter(1.5), { size: 0.34, life: 0.45, ramp: i ? 'void' : 'frost', lift: -4 }); });
    const { move } = act;
    act.move = (age, dt) => {
      move(age, dt);
      if (struck || age < STRIKES) return;
      struck = true;
      this.fire.burst(last, 0.4, 34, 10, { size: 0.5, life: 0.55, ramp: 'dust', lift: 1 });
      this.fire.burst(last, 4, 26, 9, { size: 0.32, life: 0.5, ramp: 'void', lift: 1 });
    };
    this.act(act);
  }

  /** It ended them: they are stars now, and his sword is ready again. */
  private reset(e: Extract<GameEvent, { type: 'reset' }>, hero: number) {
    if (!this.eyes.sees(e)) return;
    this.act(nova(new THREE.Vector3(e.x, 0, e.z), () => this.eyes.captain(hero)?.hand() ?? null));
  }

  // ---- Vesper, see shadow.ts

  /** The dagger itself flies, and whoever it meets bleeds for as long as it slows them. */
  private fling(state: GameState, f: Flying) {
    const dagger = this.eyes.shadow(f.caster)?.loose();
    if (dagger) f.ball.add(dagger);
    const by = state.players.find((p) => p.heroId === f.caster);
    const seconds = by && abilityOf(by, 'q').hit?.slow?.seconds;
    f.met = (id) => {
      const prey = state.units.find((u) => u.id === id);
      if (!prey || !seconds) return;
      this.act(bleed(this.blood, seconds, prey.kind === 'hero' ? 7 : 3.4, () => {
        const at = prey.hp > 0 ? this.eyes.position(prey.id) : null;
        return at && this.eyes.sees(at) ? at : null;
      }));
    };
  }

  /** Shadow runs from where Vesper left to where Vesper stands now. */
  private slip(state: GameState, e: Extract<GameEvent, { type: 'cast' }>, hero: number, thin: boolean) {
    const to = state.units.find((u) => u.id === hero);
    if (to && (this.eyes.sees(e) || this.eyes.sees(to))) this.act(shade(new THREE.Vector3(e.x, 0, e.z), new THREE.Vector3(to.x, 0, to.z), thin));
  }

  private reap(state: GameState, e: Extract<GameEvent, { type: 'zap' }>, hero: number) {
    const prey = state.units.filter((u) => u.team !== state.players[e.player].team).sort((a, b) => Math.hypot(a.x - e.to.x, a.z - e.to.z) - Math.hypot(b.x - e.to.x, b.z - e.to.z))[0];
    const last = new THREE.Vector3(e.to.x, 0, e.to.z);
    this.act(reap(() => { const p = prey && this.eyes.position(prey.id); return p ? last.set(p.x, 0, p.z) : last; }, () => this.eyes.facing(hero), () => {
      const by = this.eyes.shadow(hero);
      return by && !by.down ? [by.hand('l'), by.hand('r')] : [];
    }));
  }

  // ---- Fenra, see pack.ts

  private call(hero: number, e: Extract<GameEvent, { type: 'cast' }>, red: boolean) {
    this.act(howl(() => { const by = this.eyes.wolfman(hero); return by ? by.mouth() : null; }, e.facing, red));
  }

  /** He comes down on them, and they go over, away from him. */
  private knock(state: GameState, e: Point, hero: number) {
    const by = this.eyes.wolfman(hero);
    if (by) by.lands = true;
    this.fire.burst(e, 0.4, 44, 10, { size: 0.6, life: 0.55, ramp: 'dust', lift: 1 });
    this.wave(e, 4.5, 0xd8c8a4);
    for (const u of state.units) {
      if (!isAlive(u) || u.fx.stun?.by !== hero) continue;
      const front = Math.sin(u.facing) * (e.x - u.x) + Math.cos(u.facing) * (e.z - u.z) >= 0;
      this.floored.set(u.id, { age: 0, way: front ? -1 : 1 });
    }
  }

  /** How far over a unit is, from 0 to 1 on their face or to -1 on their back. Call each frame. */
  tips(u: Unit, dt: number): number {
    const f = this.floored.get(u.id);
    if (!f) return 0;
    f.age += dt;
    if (u.fx.stun && isAlive(u)) return f.way * toppled(f.age, u.fx.stun.left);
    this.floored.delete(u.id);
    return 0;
  }

  /** A wolf goes back to where it came from. */
  scatter(at: THREE.Vector3) { this.act(scatter(at.clone())); }

  // ---- Kiru, see wind.ts

  private gale(shot: number, f: Flying) {
    const at = new THREE.Vector3();
    this.act(phantomBlade(() => this.shots.get(shot) === f && f.root.visible ? at.copy(f.root.position).setY(3.6) : null, f.root.rotation.y));
  }

  /** The orb goes with the speed it gives, or when they fall. */
  private orb(hero: number, seconds: number) {
    const at = new THREE.Vector3();
    const orb = { id: hero, holds: true };
    this.orbs = [...this.orbs.filter((o) => o.id !== hero), orb];
    const flash = this.act(windOrb(() => { const p = this.eyes.position(hero); return p && this.eyes.sees(p) ? at.set(p.x, 0, p.z) : null; }, () => orb.holds, seconds - 0.45));
    this.cover(hero, 'shield', flash);
  }

  /** Whoever the whirlwind has caught leaves the ground. */
  private catches(state: GameState, hero: number) {
    for (const u of state.units) if (isAlive(u) && u.fx.stun?.by === hero) this.aloft.set(u.id, { age: 0, high: this.aloft.get(u.id)?.high ?? 0, held: true });
  }

  /** How far off the ground a unit is. Call each frame. */
  lifts(u: Unit, dt: number): number {
    const a = this.aloft.get(u.id);
    if (!a) return 0;
    a.age += dt;
    a.held &&= !!u.fx.stun;
    a.high += ((a.held ? lifted(a.age, u.fx.stun!.left) : 0) - a.high) * Math.min(1, dt * 16);
    if (!a.held && a.high < 0.02) this.aloft.delete(u.id);
    return a.high;
  }

  /** The axe itself, tumbling end over end with its blade first, and a thin streak behind the blade. */
  private arm(f: Flying) {
    const axe = this.eyes.axes(f.caster)?.loose();
    if (!axe) return;
    axe.rotation.z = Math.PI / 2;
    axe.position.copy(axe.scale).multiply(MIDDLE); // it spins round its middle, not round the grip
    const streak = slash(2.5, 0.7, 2.4, 0xffffff);
    streak.material.opacity = 0.55;
    streak.quaternion.setFromRotationMatrix(UPRIGHT);
    f.ball.add(axe, streak);
  }

  /** At the end of its flight it bites into the ground, then fades away. */
  private stick(f: Flying, zone?: number) {
    const root = new THREE.Group();
    const axe = f.ball.children.find((o) => o.userData.kept);
    if (!axe) return;
    const size = axe.scale.x;
    root.add(axe);
    axe.position.set(0, 0, -0.1 * size);
    root.position.set(f.to.x, 0.2, f.to.z);
    root.rotation.set(0, f.root.rotation.y, 0);
    // When it can be picked up, it stays until that happens or its time is over.
    const waits = zone === undefined ? 0 : 20;
    let gone = 0;
    const flash = this.flash(root, waits || 0.9, (at) => {
      if (waits && !gone && !(this.state?.zones.some((z) => z.id === zone))) gone = at * waits;
      const t = !waits ? at : gone ? 0.6 + (at * waits - gone) * 2 : Math.min(0.6, at * waits);
      if (t >= 1) flash.age = flash.life;
      const down = Math.min(1, t * 9);
      axe.rotation.set(0.5 + 0.55 * down, 0, Math.PI / 2);
      axe.position.y = 2 - 0.3 * down;
      axe.scale.setScalar(size * Math.min(1, (1 - t) * 3));
    });
  }

  /** At the end of its flight it bursts into light. */
  private shatter(f: Flying) {
    this.fire.burst(f.to, f.root.position.y, 50, 11, { size: 0.5, life: 0.5 });
    this.wave(f.to, f.size, f.color);
  }

  private addShot(a: Ability, caster: number, at: Point, waits: boolean): Flying {
    const width = a.shape?.kind === 'shot' ? a.shape.width : 2;
    const root = new THREE.Group();
    const more = { caster, from: at, to: at, color: a.color, size: width, range: a.shape?.kind === 'shot' ? a.shape.range : 1, look: a.look, waits, age: 0, drip: new Drip(), start: null, ice: null, star: null, met: null, ghost: null };
    if (waits && a.look === 'void') {
      const ball = new THREE.Group();
      const core = new THREE.Mesh(BALL, glass(0x1c0a38, 1));
      core.scale.setScalar(width * 0.32);
      const shine = new THREE.Mesh(BALL, glass(0xb468ff, 0.55));
      shine.scale.set(width * 0.44, width * 0.4, width * 0.62);
      ball.add(core, shine);
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more };
    }
    if (a.look === 'lash') {
      const ghost = new Ghost(1.35);
      ghost.root.visible = !waits;
      root.add(ghost.root);
      this.scene.add(root);
      return { root, ball: ghost.root, chain: null, ...more, range: 30, color: 1, ghost };
    }
    if (waits && a.look === 'smite') {
      const light = star(width);
      light.root.visible = false;
      root.add(light.root);
      this.scene.add(root);
      return { root, ball: light.root, chain: null, ...more, star: light };
    }
    if (waits && BOWED.has(a.look)) {
      const ice = a.look === 'comet' ? iceArrow(width * 1.15) : null;
      const ball = ice ? new THREE.Group() : arrow(a.look === 'frost', a.look === 'frost' ? 1.15 : 0.95);
      if (ice) ball.add(ice.mesh);
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more, ice };
    }
    if (waits) {
      // Nothing but loose flames until it leaves the hands. See gather().
      const ball = a.look === 'crescent' ? crescentModel(width) : a.look === 'axe' || a.look === 'hook' || a.look === 'lance' || a.look === 'swoop' || a.look === 'glass' || a.look === 'windblade' || a.look === 'bat' ? new THREE.Group() : new THREE.Mesh(BALL, glass(a.color, 1));
      ball.visible = false;
      root.add(ball);
      this.scene.add(root);
      return { root, ball, chain: null, ...more };
    }
    const ball = new THREE.Mesh(BALL, glass(a.color, 1));
    ball.scale.set(width * 0.38, width * 0.34, width * 0.6);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(width * 0.36, 5, 7).rotateX(-Math.PI / 2).translate(0, 0, -2.6), glass(a.color, 0.4));
    root.add(ball, tail);
    // What pulls its target in hangs on a chain.
    let chain: THREE.Mesh | null = null;
    if ((a.hit?.push ?? 0) < 0) {
      tail.visible = false;
      chain = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 1).translate(0, 0, -0.5), glass(a.color, 0.9));
      root.add(chain);
    }
    this.scene.add(root);
    return { root, ball, chain, ...more };
  }

  private addZone(a: Ability, lands: boolean, left: number, friendly: boolean, caster: number, at: Point, team: Team, units: () => Unit[]): Lying {
    const radius = a.shape?.kind === 'area' && lands ? a.shape.radius : a.zone?.radius ?? 1;
    const root = new THREE.Group();
    const harms = !friendly && a.look !== 'totem';
    const edge = new THREE.Mesh(flat(new THREE.RingGeometry(radius - 0.35, radius, 48)), glass(harms ? DANGER : a.color, 0.9));
    const fill = new THREE.Mesh(flat(new THREE.CircleGeometry(radius, 48)), glass(lands && harms ? DANGER : a.color, 0.3));
    edge.position.y = 0.17;
    fill.position.y = 0.15;
    root.add(edge, fill);
    const swirl = a.look === 'sun' ? sunSwirl(radius) : null;
    const warning = lands && !swirl ? new Warning({ kind: 'round', radius }, themeOf(a), harms ? DANGER : a.color) : null;
    if (warning) { root.add(warning.root); edge.visible = fill.visible = false; }
    if (swirl) {
      root.add(swirl.mesh);
      fill.visible = false;
    }
    const flowers = a.look === 'meadow' && !lands ? flowerRing(radius) : null;
    if (flowers) {
      root.add(flowers.root);
      // Enemies still get a thin red line, so that the edge is as clear as that of any other danger.
      edge.visible = !friendly;
      edge.scale.set(0.97, 1, 0.97);
      edge.material.opacity = 0.6;
      fill.material.color.setHex(0x6ac05a);
    }
    const slashes = a.look === 'axe' && !lands ? new Slashes(radius) : null;
    if (slashes) {
      slashes.root.position.y = 0.24;
      fill.visible = false;
    }
    const whirls = a.look !== 'void' || lands ? null : (a.zone?.hit?.push ?? 0) < 0 ? 'in' : 'round';
    const stays = !lands && (a.look === 'totem' || a.look === 'serpent') ? this.raise(a, { radius }, at, team, caster, units) : null;
    if (stays) root.add(stays.root);
    const puddle = a.look === 'molotov' && !lands ? new Puddle(radius, left) : null;
    if (stays) {
      fill.visible = false;
      edge.scale.set(0.985, 1, 0.985);
      edge.material.opacity = 0.6;
    } else if (puddle) {
      root.add(puddle.root);
      fill.visible = false;
      edge.scale.set(0.985, 1, 0.985);
      edge.material.opacity = friendly ? 0.25 : 0.6;
    } else if (whirls) {
      for (let i = 0; i < (whirls === 'in' ? PULLED : WHIRLS); i++) {
        const m = spark(i % 3 ? 0xa05ad0 : 0xd8a8ff, 0.85);
        m.scale.setScalar(i % 3 ? 0.36 : 0.26);
        m.userData.spark = i;
        root.add(m);
      }
    } else if ((a.look === 'plague' || a.look === 'stench' || a.look === 'ball' || a.look === 'pool') && !lands) {
      // Nothing but poison in the air, inside a thin line that shows how far it goes. See miasma().
      fill.visible = false;
      edge.scale.set(0.985, 1, 0.985);
      edge.material.opacity = friendly ? 0.3 : 0.6;
    } else if (slashes) root.add(slashes.root);
    else if (flowers) {
      for (let i = 0; i < 46; i++) {
        const m = spark([0xff9ed0, 0xff70b8, 0xffc4e2][i % 3], 0.95);
        m.userData.spark = i;
        root.add(m);
      }
    }
    else if (!lands && a.look !== 'sanctuary' && a.look !== 'snow') {
      // Sparks that drift around inside, so a lasting place never looks like a warning.
      for (let i = 0; i < 9; i++) {
        const m = spark(a.color, 0.75);
        const [turn, out] = [i * 2.4, radius * Math.sqrt((i + 0.5) / 9)];
        m.position.set(Math.cos(turn) * out, 0.5, Math.sin(turn) * out);
        m.scale.setScalar(0.32);
        m.userData.spark = i;
        root.add(m);
      }
    }
    this.scene.add(root);
    return { warning, smog: false, air: a.look === 'ball' ? 'volt' : 'toxic', root, fill, puddle, stays, caster: !lands && a.zone?.range === 0 ? caster : null, lands: lands ? left + DT : 0, left, age: 0, swirl, whirls, shed: new Drip(), slashes, radius, flowers, healed: new Map(), thrown: null, plague: (a.look === 'plague' || a.look === 'stench' || a.look === 'ball') && !lands, stench: a.look === 'stench', wings: a.look === 'sanctuary' ? this.hallow(left + (a.zone?.boost?.seconds ?? 0)) : null };
  }

  /** What Hookmaw leaves on the ground behind him. */
  private addTail(a: Ability, left: number, friendly: boolean, caster: number): Lying {
    const { radius } = a.trail!;
    const root = new THREE.Group();
    // Thin enough that many of them in a row still let the ground through.
    const fill = new THREE.Mesh(flat(new THREE.CircleGeometry(radius, 20)), glass(friendly ? 0x2c3a14 : 0x4a1c0c, 0));
    fill.position.y = 0.13;
    root.add(fill);
    this.scene.add(root);
    return { warning: null, smog: true, air: 'toxic', root, fill, puddle: null, stays: null, caster: null, lands: 0, left, age: 0, swirl: null, whirls: null, shed: new Drip(), slashes: null, radius, flowers: null, healed: new Map(), thrown: null, plague: false, stench: false, wings: null };
  }

  /** Strands of poison that he draws behind him. They weave in and out of each other, stay where he walked and sink away one speck at a time. */
  private reek(l: Lying) {
    const { x, z } = l.root.position;
    const was = l.walked ?? { x, z, far: 0 };
    const [dx, dz] = [x - was.x, z - was.z];
    const far = Math.hypot(dx, dz);
    if (far > 6) { l.walked = { x, z, far: was.far }; return; }
    const steps = Math.floor(far / STRAND);
    for (let i = 1; i <= steps; i++) {
      const [k, way] = [(i * STRAND) / far, was.far + i * STRAND];
      const [px, pz, sx, sz] = [was.x + dx * k, was.z + dz * k, dz / far, -dx / far];
      for (let n = 0; n < STRANDS; n++) {
        const side = ((n + 0.5) / STRANDS - 0.5) * 5 + 0.75 * Math.sin(way * 0.55 + n * 2.1) + jitter(0.12);
        const [high, drift, beat, light] = [0.5 + 0.35 * Math.sin(way * 0.8 + n * 1.7) + jitter(0.1), jitter(0.5), Math.random() * 6.3, Math.random() < 0.18];
        this.smog.send((t, out) => out.set(px + sx * (side + drift * t), high * (1 - 0.6 * t) + 0.12 * Math.sin(beat + t * 14), pz + sz * (side + drift * t)),
          2.6 + 0.9 * Math.random(), light ? 0.13 : 0.17 + 0.13 * Math.random(), pick(light ? SPARKLE : SMOG));
      }
    }
    l.walked = steps ? { x: was.x + (dx * steps * STRAND) / far, z: was.z + (dz * steps * STRAND) / far, far: was.far + steps * STRAND } : was;
  }

  /** A few bubbles still rise out of what he has left behind. */
  private lingers(l: Lying, dt: number) {
    const { x, z } = l.root.position;
    const much = Math.min(1, l.age * 4) * Math.min(1, l.left);
    for (let n = l.shed.take(6 * much, dt); n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, l.radius * 0.85 * Math.sqrt(Math.random())];
      this.fire.toss(x + Math.cos(a) * r, 0.3, z + Math.sin(a) * r, jitter(0.4), 0.8 + Math.random(), jitter(0.4), { size: 0.24, life: 0.9, ramp: 'toxic', lift: 0.6 });
    }
  }

  /** The healing goes on for a moment after the ground is no longer holy, and so do the wings. `seconds` is until its very end. */
  private hallow(seconds: number) {
    const wings = new Wings(seconds);
    this.wings.push(wings);
    let last = 0;
    const life = seconds + Wings.AFTER;
    this.flash(wings.root, life, (t) => {
      const [age, dt] = [t * life, t * life - last];
      last = age;
      if (t >= 1) this.wings = this.wings.filter((w) => w !== wings);
      if (dt > 0) wings.move(dt, (id) => this.eyes.back(id), (p) => { if (Math.random() < 0.6) this.holy.rise(p.x, p.y, p.z, -1.2, 0.7, 0.1, 0.5); });
    });
    return wings;
  }

  /** Holy particles that rise all over the hallowed ground. */
  private bless(l: Lying, dt: number) {
    const { x, z } = l.root.position;
    for (let n = l.shed.take(140 * Math.min(1, l.left * 1.5), dt); n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, l.radius * 0.97 * Math.sqrt(Math.random())];
      this.holy.rise(x + Math.cos(a) * r, 0.2, z + Math.sin(a) * r, 3.5 + 3.5 * Math.random(), 1.4 + 0.9 * Math.random(), 0.16 + 0.09 * Math.random(), 0.7, 5);
    }
  }

  /** Poison that drifts round and rises all over a cursed place. It thickens as what the wing throws comes down. */
  private miasma(l: Lying, dt: number) {
    const { x, z } = l.root.position;
    const much = Math.min(1, Math.max(0.1, l.age * 1.8)) * Math.min(1, l.left * 2);
    for (let n = l.shed.take(190 * much, dt); n > 0; n--) {
      const [a, r] = [Math.random() * Math.PI * 2, l.radius * 0.95 * Math.sqrt(Math.random())];
      this.fire.toss(x + Math.cos(a) * r, 0.3 + Math.random() * 0.5, z + Math.sin(a) * r, -Math.sin(a) * 1.6 + jitter(0.4), 0.7 + Math.random() * 1.2, Math.cos(a) * 1.6 + jitter(0.4), { size: 0.3, life: 1, ramp: l.air, lift: 0.6 });
    }
  }

  /** Flames gathering in the hands. For a breath they pool in both hands like water. */
  private gather(f: Flying, dt: number) {
    const orb = f.look === 'void' ? this.eyes.orb(f.caster) : null;
    for (let n = orb ? f.drip.take(120, dt) : 0; n > 0; n--) {
      // Drawn in from all around.
      const way = new THREE.Vector3().randomDirection();
      this.fire.toss(orb!.x + way.x * 1.8, orb!.y + way.y * 1.8, orb!.z + way.z * 1.8, -way.x * 6, -way.y * 6, -way.z * 6, { size: 0.34, life: 0.25, ramp: 'void', lift: 0 });
    }
    if (orb) return;
    const hands = this.eyes.hands(f.caster);
    if (!hands || BOWED.has(f.look) || f.look === 'buckshot' || f.look === 'lash' || f.look === 'bat' || f.look === 'quake' || f.look === 'glass' || f.look === 'windblade' || f.look === 'thrust' || f.look === 'swoop' || f.look === 'hook' || f.look === 'lance' || f.look === 'smite') return; // the lance sheds its own embers, see seraph.ts
    const [l, r] = hands;
    if (f.look === 'breath') {
      const wide = Math.min(0.75, 0.2 + f.age * 1.4);
      for (let n = f.drip.take(130, dt); n > 0; n--) {
        // Round and round inside the bowl of the hands, spilling a little over the rim.
        const [a, out] = [Math.random() * Math.PI * 2, wide * Math.sqrt(Math.random())];
        this.fire.toss((l.x + r.x) / 2 + Math.cos(a) * out, (l.y + r.y) / 2 + 0.35, (l.z + r.z) / 2 + Math.sin(a) * out, -Math.sin(a) * 2.2, 0.8, Math.cos(a) * 2.2, { size: 0.42, life: 0.24, lift: 4 });
      }
      return;
    }
    for (let n = f.drip.take(170, dt); n > 0; n--) {
      const h = n % 2 ? l : r;
      this.fire.toss(h.x + jitter(0.3), h.y + jitter(0.3), h.z + jitter(0.3), jitter(1), 1.5, jitter(1), { size: 0.6, life: 0.3 });
    }
  }

  /** The crescent begins no wider than her hands, opens as it leaves and sheds flames along its back. */
  private trail(f: Flying, dt: number) {
    const { x, y, z } = f.root.position;
    const open = Math.min(1, 0.3 + f.age * 3.2);
    f.ball.scale.set(open, 1.15 + 0.2 * Math.sin(f.age * 38), open);
    if (!f.root.visible) return;
    const turn = f.root.rotation.y;
    for (let n = f.drip.take(190, dt); n > 0; n--) {
      const a = jitter(1.15);
      const [side, back] = [Math.sin(a) * f.size * 0.52 * open, (Math.cos(a) - 1) * f.size * 0.5 - 0.6];
      this.fire.toss(x + Math.cos(turn) * side + Math.sin(turn) * back, y + jitter(0.4), z - Math.sin(turn) * side + Math.cos(turn) * back,
        Math.sin(turn) * 9 + jitter(1), 1, Math.cos(turn) * 9 + jitter(1), { size: 0.62, life: 0.42 });
    }
  }

  /** The cold that arrows of ice leave in the air. */
  private freeze(f: Flying, dt: number) {
    f.ice?.show(f.age);
    if (!f.root.visible) return;
    const { x, y, z } = f.root.position;
    const [dx, dz] = [Math.sin(f.root.rotation.y), Math.cos(f.root.rotation.y)];
    const [wide, back] = f.ice ? [f.size * 0.42 * Math.min(1, f.age * 4), f.size * 1.5] : [0.25, 1.4];
    for (let n = f.drip.take(f.ice ? 210 : 95, dt); n > 0; n--) {
      const [side, far] = [jitter(wide), back * Math.random()];
      this.fire.toss(x + dz * side - dx * far, y + jitter(wide * 0.6), z - dx * side - dz * far, dx * 14 + jitter(1.2), jitter(1.2), dz * 14 + jitter(1.2), { size: f.ice ? 0.36 : 0.28, life: f.ice ? 0.55 : 0.35, ramp: 'frost', lift: -1.5 });
    }
  }

  /** `blend` is how far we are between two game steps. */
  move(dt: number, blend: number) {
    this.ideas.update(dt);
    for (const f of this.shots.values()) {
      const [x, z] = [f.from.x + (f.to.x - f.from.x) * blend, f.from.z + (f.to.z - f.from.z) * blend];
      f.root.position.set(x, f.look === 'crescent' ? SLUNG : f.look === 'lash' ? 3.2 + 1.6 * Math.sin(Math.min(1, f.age * 4) * Math.PI) : 2, z);
      f.age += dt;
      if (f.start) {
        // It stays on the hand or the orb until its path has come that far, then goes down onto the path.
        const [dx, dz] = f.look === 'lash' ? [Math.sin(f.root.rotation.y), Math.cos(f.root.rotation.y)] : [f.root.userData.dx as number, f.root.userData.dz as number];
        const past = () => (x - f.start!.x) * dx + (z - f.start!.z) * dz;
        if (past() < 0) f.start = this.leaves(f) ?? f.start;
        f.root.position.lerpVectors(f.start, f.root.position.clone(), Math.min(1, Math.max(0, past() / 5)));
        // It crosses the whole map at the height of her hands.
        if (f.look === 'crescent') f.root.position.y = f.start.y;
        if (f.look === 'lash') f.root.position.y = f.start.y + (3.2 - f.start.y) * Math.min(1, Math.max(0, past() / 7));
        // Arrows keep the height of the bow, and dip only a little.
        if (BOWED.has(f.look) || f.look === 'smite' || f.look === 'hook' || f.look === 'glass') f.root.position.y = f.start.y - (f.start.y - 2.6) * Math.min(1, Math.max(0, past() / Math.min(f.range, 22)));
        if (f.look === 'lance') {
          // Thrown like a javelin: it keeps the height of the hand and sinks only a little on its way.
          f.root.position.y = f.start.y - SINKS * Math.min(1, Math.max(0, past() / f.range));
          f.ball.rotation.x = Math.atan2(SINKS, f.range);
        }
      }
      if (f.look === 'axe') f.ball.rotation.x += dt * 24;
      else if (f.look === 'glass' && !f.waits) {
        f.ball.rotation.x += dt * 30;
        const p = f.root.position;
        for (let n = f.root.visible ? f.drip.take(130, dt) : 0; n > 0; n--) this.fire.toss(p.x + jitter(0.35), p.y + jitter(0.5), p.z + jitter(0.35), jitter(1), jitter(1), jitter(1), { size: 0.3, life: 0.4, ramp: 'void', lift: 0 });
      }
      else if (f.waits) this.gather(f, dt);
      else if (f.look === 'frost' || f.look === 'comet') this.freeze(f, dt);
      else if (f.star) {
        f.star.show(f.age);
        const [p, w] = [f.root.position, f.size * 0.4];
        for (let n = f.root.visible ? f.drip.take(170, dt) : 0; n > 0; n--) this.holy.rise(p.x + jitter(w), p.y + jitter(w), p.z + jitter(w), jitter(1.2), 0.45 + 0.4 * Math.random(), 0.15, 0.9, 6);
      }
      else if (f.ghost) {
        f.ghost.gape(0.5 + 0.5 * Math.sin(f.age * 26));
        f.ball.rotation.z = 0.25 * Math.sin(f.age * 13);
        const p = f.root.position;
        for (let n = f.root.visible && !f.waits ? f.drip.take(190, dt) : 0; n > 0; n--) this.fire.toss(p.x + jitter(0.6), p.y + jitter(0.6), p.z + jitter(0.6), jitter(1), 1.2 + jitter(1), jitter(1), { size: 0.45, life: 0.5, ramp: 'void', lift: 2 });
      }
      else if (f.look === 'crescent') this.trail(f, dt);
      else if (f.look === 'void' && f.root.visible) {
        const p = f.root.position;
        for (let n = f.drip.take(150, dt); n > 0; n--) this.fire.toss(p.x + jitter(0.5), p.y + jitter(0.5), p.z + jitter(0.5), jitter(1.5), jitter(1.5), jitter(1.5), { size: 0.46, life: 0.45, ramp: 'void', lift: 0 });
      }
      const hand = f.chain && this.eyes.position(f.caster);
      if (hand) f.chain!.scale.z = Math.max(0.1, Math.hypot(hand.x - x, hand.z - z));
    }
    for (const l of this.zones.values()) {
      l.age += dt;
      if (l.lands) {
        l.left -= dt;
        const grown = Math.min(1, Math.max(0.05, 1 - l.left / l.lands));
        l.fill.scale.setScalar(grown);
        l.warning?.show(1 - l.left / l.lands, l.age);
        l.swirl?.show(0.45 + 0.4 * grown, 0.35 + 0.65 * grown);
        if (l.thrown && l.age > l.thrown.leaves) {
          const age = l.age - l.thrown.leaves;
          (l.thrown.fly ??= l.thrown.begin())(Math.min(1, age / (l.lands - l.thrown.leaves)), age, dt);
        }
        continue;
      }
      const at = l.caster === null ? null : this.eyes.position(l.caster);
      if (at) l.root.position.set(at.x, 0, at.z);
      // A pool out of the orb spreads from its middle.
      if (l.whirls) l.root.scale.setScalar(Math.min(1, 0.15 + l.age * 3));
      if (l.smog) { l.left -= dt; if (l.root.visible) this.lingers(l, dt); l.fill.material.opacity = 0.13 * Math.min(1, l.age * 4) * Math.min(1, l.left * 1.5); continue; }
      l.fill.material.opacity = (0.24 + 0.08 * Math.sin(l.age * 6)) * Math.min(1, l.left * 2 + 0.2);
      l.slashes?.move(this.eyes.axes(l.caster!), Math.min(1, l.age * 5, l.left * 4));
      l.flowers?.show(l.age, l.left);
      this.circle(l, dt);
      if (l.stench && l.root.visible) this.reek(l);
      if (l.stench && l.caster !== null) { const by = this.eyes.butcher(l.caster); if (by) by.spill = l.left; }
      l.puddle?.move(dt);
      l.stays?.move(dt, (l.left -= dt));
      if (l.plague && l.root.visible) this.miasma(l, dt);
      if (l.wings && l.root.visible) this.bless(l, dt);
      const sheds = l.whirls === 'in' && l.root.visible ? l.shed.take(55, dt) : 0;
      for (const m of l.root.children) {
        const i = m.userData.spark as number | undefined;
        if (i !== undefined && l.whirls) {
          // What it sheds along its way stays there, which draws a tail behind it.
          for (let n = 0; n < sheds; n++) {
            whirl(m, i, l, l.age - (dt * n) / sheds);
            m.getWorldPosition(tail);
            this.fire.toss(tail.x, tail.y, tail.z, jitter(0.25), jitter(0.25), jitter(0.25), { size: 0.7 * m.scale.x, life: 0.55, ramp: 'void', lift: 0 });
          }
          whirl(m, i, l);
        }
        else if (i !== undefined && l.flowers) {
          // Petals that wiggle their way up.
          const up = (l.age * 0.45 + i * 0.618) % 1;
          const [turn, out, beat] = [i * 2.4, l.radius * 0.93 * Math.sqrt((i + 0.5) / 46), l.age * 5 + i];
          m.position.set(Math.cos(turn) * out + Math.sin(beat) * 0.45, 0.2 + up * 4.6, Math.sin(turn) * out + Math.cos(beat * 0.8) * 0.3);
          m.scale.setScalar((0.21 + (i % 3) * 0.05) * Math.min(1, up * 6, (1 - up) * 3) * Math.min(1, l.age * 1.5, l.left * 3));
        }
        else if (i !== undefined) m.position.y = 0.4 + ((l.age * 1.6 + i * 0.37) % 1) * 3;
      }
    }
    this.holy.move(dt);
    this.smog.move(dt);
    // One may set off another, which joins them afterwards.
    const now = this.flashes;
    this.flashes = [];
    const go = now.filter((f) => {
      f.age += dt * (f.hurry > 0 ? f.rush : 1);
      f.hurry -= dt;
      f.show(Math.min(1, f.age / f.life));
      if (f.age < f.life) return true;
      this.covered = this.covered.filter((c) => c.flash !== f);
      this.halos = this.halos.filter((h) => h.flash !== f);
      this.crowns = this.crowns.filter((c) => c.flash !== f);
      this.mantles = this.mantles.filter((c) => c.flash !== f);
      this.scene.remove(f.root);
      free(f.root);
      return false;
    });
    this.flashes = [...go, ...this.flashes];
  }
}

/** The red circle on the ground and the meteor above it. */
export function meteorModel(at: Point) {
  const ring = new THREE.Mesh(flat(new THREE.RingGeometry(METEOR.radius - 0.35, METEOR.radius, 48)), glass(DANGER, 0.95));
  const fill = new THREE.Mesh(flat(new THREE.CircleGeometry(METEOR.radius, 48)), glass(DANGER, 0.35));
  const rock = new THREE.Mesh(BALL, new THREE.MeshBasicMaterial({ color: 0xff8a3a }));
  rock.scale.setScalar(1.8);
  ring.position.set(at.x, 0.13, at.z);
  fill.position.set(at.x, 0.11, at.z);
  rock.position.set(at.x, 60, at.z);
  return { ring, fill, rock, left: METEOR.delay };
}
