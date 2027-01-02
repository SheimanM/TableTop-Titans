// Draws the game state. It reads the state and never changes it.

import * as THREE from 'three';
import { arrow } from './ranger';
import { POTIONS, BOSSES, BUFFS, BUILDINGS, HERO, KNACKS, METEOR, SOLDIERS, TICK_RATE, isBoss, type BuffKind, type BuildingKind } from '../sim/balance';
import { CAMPS, CIRCLES, FORTS, FOUNTAINS, HALF, NODES, SHOP_RADIUS, circleAt, jungleFrom, shopOf, type Point, type Team } from '../sim/map';
import { buildingById, takesKits, claimOf, isAlive, isFlying, isUnclaimed, maxHpOf, placementProblem, radiusOf, pauseOf, hasteOf, maxMana, recallOf, statsOf, targetById, unitById, type Building, type GameEvent, type GameState, type Unit, type UnitKind } from '../sim/game';
import { grassAt } from '../sim/sight';
import { manaFor, abilityOf, isWindingUp } from '../sim/spells';
import { buzz, type Spear, type Storm } from './storm';
import type { Voodoo } from './voodoo';
import { RULES, type FxKind } from '../sim/wardens';
import type { Queen } from './frost';
import './depth';
import { isSmall, unitUnder, type Target } from './under';
import { GEM_COLOR, HERO_TOP, RES_COLOR, TEAM_COLOR, buildingModel, mat, nodeModel, release, unitModel, type Bar, type BuildingModel, type UnitModel } from './models';
import { Blood } from './brawler';
import { Army } from './army';
import { Crowd } from './crowd';
import { Drip, Fire, jitter, type Ramp } from './fire';
import { Footprints, PETALS, SEED } from './grove';
import { fizz, pop, tumble, type Bomber } from './bomber';
import type { Back } from './paladin';
import { WALKWAY, fortModel } from './forts';
import { fountainModel } from './fountains';
import { shopModel } from './shop';
import { Magic, glass, meteorModel } from './magic';
import { Marks } from './marks';
import type { TeamSight } from './sight';
import { FLIGHT, Knacks, MISSILES, THUDS, type Breath, type Missile } from './knacks';
import { crowd, FALL_SECONDS, isGuard, type Holder, type Troop3D } from './troops';
import type { Around } from './extras';
import { SUN, type Terrain } from './terrain';
import { Smooth } from './smooth';

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const reach = new THREE.Sphere();
/** Scenery never moves, so where it stands needs no working out each frame. */
const still = (root: THREE.Object3D) => {
  root.updateMatrixWorld(true);
  root.updateMatrixWorld = () => {};
};
/** Its scale has changed after all. */
const moved = (root: THREE.Object3D) => THREE.Object3D.prototype.updateMatrixWorld.call(root, true);

/** How far outside the picture something can stand and still throw a shadow into it. */
const SHADES = 26;
interface Plot { root: THREE.Object3D; around: THREE.Sphere }
/** Sorts scenery into squares, so that whole squares outside the picture are passed over at once, not leaf by leaf. */
function plots(root: THREE.Object3D): Plot[] {
  const [box, sphere] = [new THREE.Box3(), new THREE.Sphere()];
  const inside: Plot[] = [];
  const all = new Map<string, { root: THREE.Group; box: THREE.Box3 }>();
  for (const o of [...root.children]) {
    box.setFromObject(o).getBoundingSphere(sphere);
    if (box.isEmpty()) continue;
    if (sphere.radius > 30) { // all the woods, or the ground, which is always there
      if (!(o instanceof THREE.Mesh)) inside.push(...plots(o));
      continue;
    }
    const key = `${Math.floor(sphere.center.x / 40)} ${Math.floor(sphere.center.z / 40)}`;
    let plot = all.get(key);
    if (!plot) { all.set(key, (plot = { root: new THREE.Group(), box: new THREE.Box3() })); root.add(plot.root); }
    plot.box.union(box);
    plot.root.add(o);
  }
  return [...inside, ...[...all.values()].map((p) => ({ root: p.root, around: p.box.getBoundingSphere(new THREE.Sphere()) }))];
}
/** Whether any part of it would be drawn. */
function shows(o: THREE.Object3D): boolean {
  if (!o.visible) return false;
  if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).visible) return true;
  for (const c of o.children) if (shows(c)) return true;
  return false;
}
/** What is asked of whoever knows what can be seen. */
export type Sight = { [K in 'sees' | 'seesAt' | 'sync' | 'fade' | 'nodes' | 'known']: TeamSight[K] };
export interface Ground { group: THREE.Group; colorAt: Terrain['colorAt'] }

export type Pick = { kind: 'unit'; id: number } | { kind: 'building'; id: number } | { kind: 'node'; id: number } | { kind: 'shop' } | { kind: 'ground'; x: number; z: number };

const CHOSEN = new THREE.RingGeometry(1.05, 1.35, 28).rotateX(-Math.PI / 2);
const NEARNESS = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
const CHOSEN_PAINT = new THREE.MeshBasicMaterial({ color: 0x6dff8a, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });

/** Under every hero: a ring, a glow and the light that sends them home. */
const MY_RING = new THREE.RingGeometry(2.1, 2.5, 32).rotateX(-Math.PI / 2);
const RING = new THREE.RingGeometry(2.2, 2.5, 32).rotateX(-Math.PI / 2);
const AURA = new THREE.CircleGeometry(3.4, 32).rotateX(-Math.PI / 2);
const BEAM = new THREE.CylinderGeometry(2.6, 2.6, 1, 24, 1, true).translate(0, 0.5, 0);

const TWINS = new Map<string, THREE.ShaderMaterial>();

/**
 * From the best picture to the quickest. `sharpness` is how many pixels are drawn for each real one of the screen, along each side.
 * `detail` makes models switch to simpler versions sooner, `shadows` is how fine shadows are, and lazy ones only follow every other frame.
 * On a computer with a small AMD chip, samples and lazy shadows saved the most by far, so they go first.
 * `samples` is explained at Smooth. Each step needs a `detail` of its own.
 */
export const QUALITY = [
  { sharpness: 1, detail: 1, shadows: 4096, lazy: false, samples: 4 },
  { sharpness: 1, detail: 0.8, shadows: 4096, lazy: true, samples: 0 },
  { sharpness: 1, detail: 0.5, shadows: 2048, lazy: true, samples: 0 },
  { sharpness: 0.85, detail: 0.4, shadows: 2048, lazy: true, samples: 0 },
  { sharpness: 0.7, detail: 0.3, shadows: 1024, lazy: true, samples: 0 },
];

/** Right and up on the shadow map, as the sun sees it. */
const ACROSS = (() => {
  const right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize();
  return [right, SUN.clone().cross(right).normalize()];
})();

/** The one renderer of a page. The menu uses it first, and then every match. */
export function makeRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
  r.info.autoReset = false; // the picture is drawn in two goes
  r.debug.checkShaderErrors = false; // asking for errors makes the browser wait
  r.shadowMap.enabled = true;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.15;
  return r;
}

const TILT = 0.98; // radians above the horizon
interface Drawn extends UnitModel { kind: UnitKind; owner: number | null; from: Point; to: Point; swing: number; flash: number; ring: THREE.Mesh | null; aura: THREE.Mesh | null; beam: THREE.Mesh | null; /** Whether shadows fall on them, see shade(). */ shaded: boolean; /** Under a worker waiting for an order. */ chosen: THREE.Mesh | null; seen: boolean; /** Their body, for clicks. */ radius: number; high: number; warden: boolean; small: boolean; marks: Marks; ghost: boolean; down: number | null; /** Seconds since it was first drawn, and what flies off it. Only for flower people. */ age: number; petals: Drip; /** How far off the ground they fly. */ aloft: number }
interface Shot {
  mesh: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; age: number; life: number;
  /** An arrow follows whoever it is meant for. */
  homes?: number;
  /** How big a bolt of lightning is that shakes on its way. */
  buzz?: number;
  /** How high it rises on its way, the flames it sheds, and what happens where it lands. */
  arc?: number;
  trail?: NonNullable<Missile['trail']> & { drip: Drip };
  /** How fast it turns over on its way, and who threw it. */
  spin?: number;
  by?: UnitKind;
  lands?: () => void;
  /** A dart out of a skull, and what it sheds on its way. */
  spat?: Drip;
  /** An icicle: how it stood when it left the staff. It turns towards its target on the way. */
  ice?: THREE.Quaternion;
  /** A fireball: whose hand it is still in and for how long, and the enemy it is meant for. */
  /** A bomb, and the enemy it is meant for. */
  bomb?: { target: number; high: number; drip: Drip };
  ball?: { troop: Troop3D; hand: Holder; ramp: Ramp; wait: number; target: number; drip: Drip };
}
interface Puff { mesh: THREE.Mesh; age: number }
/** The ring around a halfway tower or a camp that fills up as a team claims it. */
interface Claim { root: THREE.Group; edge: THREE.MeshBasicMaterial; fill: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; shown: number }
type Falling = ReturnType<typeof meteorModel>;

/** Seconds a flower spins to strike. */
const SPIN = 0.55;
const SHOT = new THREE.IcosahedronGeometry(1, 1);
const ARROW = new THREE.MeshBasicMaterial({ color: 0xf3e3b8 });
const FIREBALL = new THREE.MeshBasicMaterial({ color: 0xffd060, toneMapped: false });
const VOIDBALL = new THREE.MeshBasicMaterial({ color: 0xb468ff, toneMapped: false });
/** Light that has gone dark: black inside a green rim. */
const MURKBALL = new THREE.MeshBasicMaterial({ color: 0x07130c, toneMapped: false });
const MURKRIM = new THREE.MeshBasicMaterial({ color: 0x3fe07a, side: THREE.BackSide, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
const BOLT = new THREE.MeshBasicMaterial({ color: 0xffd45a });
/** What your own side sees of someone invisible to the enemy. */
const GHOST = new THREE.MeshBasicMaterial({ color: 0xa8b8ff, transparent: true, opacity: 0.35, depthWrite: false });

/** Seconds until someone's next blow lands if nothing changes, or null if they aren't about to strike. */
/** What Grusk's own red skin and bloody blades already show. */
const DRENCHED: FxKind[] = ['immune', 'tough', 'speed'];
const RAGING: FxKind[] = ['rage', 'immune', 'tough', 'frenzy'];
const BLEEDING: FxKind[] = ['frenzy'];
/** Bram's burning barrels say enough. */
const PRIMED: FxKind[] = ['rage', 'frenzy'];
const WILD: FxKind[] = ['frenzy', 'regen'];

function nextBlow(state: GameState, u: Unit): number | null {
  if (!isAlive(u) || u.dash || 'stun' in u.fx || isWindingUp(state, u)) return null;
  // It is under way, or there is none.
  if (RULES.swings && u.warden) return u.swing && !u.swing.struck ? u.swing.left / hasteOf(state, u) : null;
  // Wardens and those who wait in a camp go by their orders.
  const id = u.kind === 'hero' || u.camp !== null ? (u.order.kind === 'attack' ? u.order.target : null) : u.target;
  const target = id === null ? undefined : targetById(state, id);
  if (!target || !isAlive(target)) return null;
  const st = statsOf(u);
  const walk = Math.max(0, Math.hypot(target.x - u.x, target.z - u.z) - st.range - st.radius - radiusOf(target)) / st.speed;
  // Farther off than this, too much can change on the way.
  return walk > 0.3 ? null : Math.max(walk, u.cooldown / hasteOf(state, u));
}

/** How long it takes to swallow someone, in seconds. */
const GULP = 0.55;

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 500);
  /** The point on the ground the camera looks at. */
  readonly focus: Point = { x: 0, z: 0 };
  zoom = 62;
  private scene = new THREE.Scene();
  /** Where drawings on the ground belong. */
  get board(): THREE.Object3D { return this.scene; }
  private sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
  private units = new Map<number, Drawn>();
  private nodes: ReturnType<typeof nodeModel>[];
  private marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private markerAge = 9;
  private hover: THREE.Mesh;
  private chosen: THREE.Mesh;
  private buildings = new Map<number, BuildingModel & { team: Building['team']; level: number; wide: number }>();
  private claims = new Map<number, Claim>();
  private ghost: { kind: BuildingKind; root: THREE.Group; paint: THREE.MeshLambertMaterial } | null = null;
  /** Soldiers who just died, falling over. */
  private fallen: Array<{ d: Drawn; age: number; /** Hookmaw, if they were swallowed. */ into?: number }> = [];
  /** Fenra's wolves after he has fallen: they run off with him, the way he went. */
  private strays: Array<{ d: Drawn; age: number; way: number; to: Point }> = [];
  private shots: Shot[] = [];
  private puffs: Puff[] = [];
  private crowd = new Crowd(this.scene);
  private army = new Army(this.scene);
  private view = new THREE.Frustum();
  /** Scenery by where it stands. */
  private plots: Plot[];
  private full: number[] = [];
  /** Left out of the picture for this frame alone. */
  private left: THREE.Object3D[] = [];
  /** Scenery the card hasn't been given yet. It gets a little with each frame, or coming across all of it for the first time would stutter. */
  private unseen: THREE.Object3D[] = [];
  private smooth = new Smooth();
  private fire = new Fire(this.scene);
  private blood = new Blood(this.scene);
  private prints = new Footprints(this.scene);
  private magic = new Magic(this.scene, this.fire, this.blood, {
    sees: (p) => this.sight.seesAt(p),
    ground: (p) => this.terrain.colorAt(p),
    position: (id) => this.position(id),
    hands: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? [d.troop.hand('l'), d.troop.hand('r')] : null; },
    axes: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.brawler : null; },
    ranger: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.ranger : null; },
    bomber: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.bomber : null; },
    paladin: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.paladin : null; },
    captain: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.captain : null; },
    shadow: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.shadow : null; },
    voodoo: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.voodoo : null; },
    vampire: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.vampire : null; },
    storm: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.storm : null; },
    gunner: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.gunner : null; },
    queen: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.queen : null; },
    wolfman: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.wolfman : null; },
    skin: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.skin : null; },
    facing: (id) => this.units.get(id)?.figure.rotation.y ?? 0,
    butcher: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.butcher : null; },
    back: (id) => this.back(id),
    seraph: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.seraph : null; },
    top: (id) => { const d = this.units.get(id); return HERO_TOP + (d?.troop ? d.troop.high + d.troop.lift : 0); },
    orb: (id) => { const d = this.units.get(id); return d?.troop && d.seen ? d.troop.orb() : null; },
  });
  private knacks = new Knacks(this.fire, this.blood, this.magic, (id) => this.position(id));
  private falling = new Map<number, Falling>();
  private pools: Array<ReturnType<typeof fountainModel> & { at: Point }>;
  private shops: Array<{ team: Team; root: THREE.Object3D }>;
  /** Under the towers that a kit can go on, while one is in hand. */
  private fits: THREE.Mesh[] = [];
  private spots: THREE.Mesh[] = [];
  private me = 0;
  private team: Team = 'good';
  private ray = new THREE.Raycaster();
  private quality = QUALITY[0];
  /** How long a frame took before the picture got fewer pixels. */
  private fewer: { took: number; from: typeof QUALITY[number] } | null = null;
  /** Keeps the quality as it is, for as long as something else slows the page down. */
  patient = false;
  /** On a slow computer the shadows only follow every other frame. */
  private frames = 0;
  private kept = new Set<object>();
  private frameTime = 1 / 60;
  private slowFor = 0;
  /** Nothing more to gain. */
  private settled = false;

  /** `borrowed` is the renderer of the view on the page, for one that only rehearses. `made` is one that the page has already.
   *  `within` is someone else's scene that this one becomes a part of: then it only has the units and what they do, and is drawn with the rest of it, see act(). */
  constructor(canvas: HTMLCanvasElement, private terrain: Ground, private sight: Sight, private borrowed?: THREE.WebGLRenderer, made?: THREE.WebGLRenderer, private within?: THREE.Scene) {
    this.renderer = borrowed ?? made ?? makeRenderer(canvas);
    const s = this.scene;
    s.matrixWorldAutoUpdate = false; // gather() does it
    const sides = within ? [] : (['good', 'evil'] as const);
    this.nodes = within ? [] : NODES.map((n) => nodeModel(n));
    this.pools = sides.map((t) => ({ ...fountainModel(t), at: FOUNTAINS[t] }));
    this.shops = sides.map((team) => ({ team, root: shopModel(team) }));
    const ring = (inner: number, color: number) => new THREE.Mesh(
      new THREE.RingGeometry(inner, 1, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.marker = ring(0.72, 0xffffff);
    this.hover = ring(0.86, 0xffffff);
    this.chosen = ring(0.92, 0xffffff);
    this.marker.visible = this.hover.visible = this.chosen.visible = false;
    if (within) { this.plots = []; within.add(s); return; }
    s.background = new THREE.Color(0x1b1512);
    s.add(new THREE.HemisphereLight(0xdfeaff, 0x5a4a3c, 1.7), this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(borrowed ? 64 : 4096);
    this.sun.shadow.radius = 2;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;

    s.add(terrain.group);
    this.plots = plots(terrain.group);
    still(terrain.group);

    // A wooden rim, so the battlefield reads as a game board on a table.
    for (const [x, z, w, d] of [[0, -1, 1, 0], [0, 1, 1, 0], [-1, 0, 0, 1], [1, 0, 0, 1]]) {
      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(w ? HALF * 2 + 8 : 4, 9, d ? HALF * 2 : 4), mat(0x6e4526));
      rim.position.set(x * (HALF + 2), 0, z * (HALF + 2));
      rim.receiveShadow = true;
      s.add(rim);
    }

    this.nodes.forEach((n, i) => {
      n.root.userData.pick = { kind: 'node', id: i } satisfies Pick;
      s.add(n.root);
      const box = new THREE.Box3().setFromObject(n.root);
      this.plots.push({ root: n.root, around: box.getBoundingSphere(new THREE.Sphere()) });
      still(n.root);
    });

    for (const p of this.pools) {
      p.root.position.set(p.at.x, 0, p.at.z);
      s.add(p.root);
    }
    for (const p of this.shops) { s.add(p.root); still(p.root); }
    for (const f of FORTS) s.add(fortModel(f));
    s.traverse((o) => { if (!borrowed && o instanceof THREE.Mesh && o.frustumCulled) this.unseen.push(o); });
    // Rings over the free stone circles, shown while a building is being placed.
    for (const p of CIRCLES) {
      const m = new THREE.Mesh(new THREE.RingGeometry(p.radius - 0.7, p.radius, 48).rotateX(-Math.PI / 2), glass(0x6dff8a, 0.85));
      m.position.set(p.x, 0.12, p.z);
      m.visible = false;
      this.spots.push(m);
      s.add(m);
    }

    s.add(this.marker, this.hover, this.chosen);
    if (!borrowed) this.resize();
  }

  /** Clear the board for a match seen by this player. */
  play(me: number, team: Team) {
    this.me = me;
    this.team = team;
    this.focus.x = FOUNTAINS[team].x;
    this.focus.z = FOUNTAINS[team].z;
    this.showGhost(null);
    for (const d of this.units.values()) this.discard(d);
    for (const f of [...this.fallen, ...this.strays]) this.discard(f.d);
    this.strays = [];
    this.fallen = [];
    for (const m of this.buildings.values()) this.drop(m.root);
    for (const f of this.falling.values()) this.land(f);
    for (const c of this.claims.values()) this.drop(c.root);
    this.magic.clear();
    this.fire.clear();
    this.blood.clear();
    this.prints.clear();
    for (const s of this.shots) this.scene.remove(s.mesh);
    this.shots = [];
    this.units.clear();
    this.claims.clear();
    this.buildings.clear();
    this.falling.clear();
  }

  resize() {
    // Large screens already have small pixels, so stop at about the size of a 4K picture.
    const most = Math.sqrt(3840 * 2160 / (innerWidth * innerHeight));
    this.renderer.setPixelRatio(Math.min(this.quality.sharpness * devicePixelRatio, most));
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Call after each game step, so drawing can glide between steps. */
  sync(state: GameState) {
    this.sight.sync(state);
    const seen = new Set<number>();
    for (const u of state.units) {
      seen.add(u.id);
      let d = this.units.get(u.id);
      if (!d) {
        d = { ...unitModel(u), kind: u.kind, owner: u.owner, from: { x: u.x, z: u.z }, to: { x: u.x, z: u.z }, swing: 9, flash: 0, ring: null, aura: null, beam: null, shaded: true, chosen: null, seen: false, radius: radiusOf(u), high: u.kind === 'hero' ? HERO_TOP * 0.92 : Math.max(2.6, radiusOf(u) * 2.6), warden: u.kind === 'hero', aloft: isFlying(u) ? FLIGHT : 0, small: isSmall(u.kind, radiusOf(u)), marks: new Marks(), ghost: false, down: null, age: 0, petals: new Drip() };
        d.root.add(d.marks.root);
        d.marks.root.position.y = d.aloft;
        d.bar.group.position.y += d.aloft;
        if (u.kind === 'hero') this.addAura(u, d);
        if (u.team !== this.team) d.root.userData.pick = { kind: 'unit', id: u.id } satisfies Pick;
        this.units.set(u.id, d);
        this.scene.add(d.root);
      }
      const visible = this.sight.sees(u);
      // Returning to life at base, or coming out of the fog.
      const jumped = Math.hypot(u.x - d.to.x, u.z - d.to.z) > 8 || (visible && !d.seen);
      // A warden with a real model falls over where they stood, if anyone was there to see it.
      if (d.troop && u.kind === 'hero') {
        if (!isAlive(u) && d.down === null) { this.haunt(d, false); d.down = d.seen ? 0 : d.troop.lies; d.troop.fall(); }
        if (isAlive(u) && d.down !== null) { d.down = null; d.troop.rise(); }
      }
      d.seen = visible;
      d.from = jumped ? { x: u.x, z: u.z } : d.to;
      d.to = { x: u.x, z: u.z };
      if (d.troop?.gunner) d.troop.gunner.spent = u.fired;
      if (d.troop?.storm) d.troop.storm.rolling = state.zones.some((z) => z.by === u.id && z.slot === 'e');
      if (d.troop?.extras) d.troop.extras.around = this.surroundings(state, u);
      const left = d.troop && visible ? nextBlow(state, u) : null;
      // A blow of this very step is shown further down, before the next swing begins.
      const struck = u.swing && d.troop?.energy ? targetById(state, u.swing.target) : undefined;
      if (struck) d.troop!.energy!.reach = Math.hypot(struck.x - u.x, struck.z - u.z) - radiusOf(struck) * 0.1;
      if (left !== null) d.troop!.prepare(left, Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) > 0.02);
    }
    for (const p of state.players) {
      const troop = this.units.get(p.heroId)?.troop;
      const q = troop?.brawler && p.spells.q ? abilityOf(p, 'q') : null;
      if (q) troop!.regrow(p.cooldowns.q, q.cooldown[p.spells.q - 1], q.windup ?? 0);
    }
    for (const [id, d] of this.units) {
      if (seen.has(id)) continue;
      this.units.delete(id);
      const into = this.eater(state, id);
      if (into !== undefined && d.seen) {
        d.bar.group.visible = d.marks.root.visible = false;
        this.fallen.push({ d, age: 0, into });
        const by = this.units.get(into)?.troop?.butcher;
        if (by) by.gulps = GULP;
        continue;
      }
      // Nothing is left of a sapper who got to blow up.
      const burst = KNACKS[d.kind]?.blast && state.events.some((e) => e.type === 'splash' && e.kind === d.kind && Math.hypot(e.x - d.to.x, e.z - d.to.z) < 4);
      if (d.troop && d.seen && !burst) {
        d.troop.fall();
        d.bar.group.visible = d.marks.root.visible = false;
        d.figure.scale.setScalar(isBoss(d.kind) ? BOSSES[d.kind].scale : 1);
        this.fallen.push({ d, age: 0 });
        continue;
      }
      const leader = d.pup && d.seen && d.owner !== null ? unitById(state, state.players[d.owner].heroId) : undefined;
      if (leader && !isAlive(leader)) {
        d.bar.group.visible = d.marks.root.visible = false;
        // They go where his ghost goes, side by side with it.
        const to = jungleFrom(leader);
        this.strays.push({ d, age: 0, way: leader.facing, to: { x: to.x + (d.root.position.x - leader.x) * 0.6, z: to.z + (d.root.position.z - leader.z) * 0.6 } });
      } else this.discard(d);
    }
    for (const b of this.sight.known.values()) {
      const old = this.buildings.get(b.id);
      const level = takesKits(b.kind) ? b.level : 0;
      if (old?.team === b.team && old.level === level) continue;
      if (old) this.drop(old.root);
      const m = { ...buildingModel(b.kind, b.team, b.camp === null ? null : CAMPS[b.camp].holds, level), team: b.team, level, wide: BUILDINGS[b.kind].radius };
      m.root.position.set(b.x, 0, b.z);
      m.root.userData.pick = { kind: 'building', id: b.id } satisfies Pick;
      this.buildings.set(b.id, m);
      this.scene.add(m.root);
    }
    for (const [id, m] of this.buildings) {
      if (this.sight.known.has(id)) continue;
      this.drop(m.root);
      this.buildings.delete(id);
    }
    this.magic.sync(state, this.team);
    for (const e of state.events) {
      this.magic.show(state, e);
      if (e.type === 'cast') { const by = this.units.get(state.players[e.player].heroId); if (by) { by.swing = 0; by.troop?.cast(e.spell, new THREE.Vector3(e.to.x, 0, e.to.z)); } }
      if ('x' in e && !this.sight.seesAt(e)) continue;
      if (e.type === 'death' && !(e.kind in SOLDIERS) && !isGuard(e.kind) && e.kind !== 'worker' && e.kind !== 'lookout' && !isBoss(e.kind)) this.puff(e, e.kind in BUILDINGS ? 5 : e.kind === 'hero' ? 2.4 : 1.1, KNACKS[e.kind]?.flies ? FLIGHT + 1.5 : 0);
      if (e.type === 'splash') this.splash(state, e);
      if (e.type === 'fitted') { this.magic.pillar(e, GEM_COLOR, 3.4, 1.2); this.magic.wave(e, 7, GEM_COLOR); }
      if (e.type === 'claimed') this.magic.pillar(e, e.team === 'neutral' ? 0xd8cbb4 : TEAM_COLOR[e.team]);
      if (e.type === 'reset') {
        this.units.get(e.target)?.troop?.evaporate();
        this.units.get(state.players[e.player].heroId)?.troop?.extras?.crowned();
      }
      if (e.type === 'meteor') this.magic.burst(e, METEOR.radius);
      const hero = 'player' in e ? this.units.get(state.players[e.player].heroId) : undefined;
      if (e.type === 'level' && hero?.seen) this.magic.pillar(this.position(state.players[e.player].heroId), 0xffe27a);
      if (e.type === 'drank' && hero?.seen) this.magic.rise(unitById(state, state.players[e.player].heroId)!, POTIONS[e.potion].color);
      if (e.type === 'recalled' && hero?.seen) this.magic.pillar(unitById(state, state.players[e.player].heroId)!, 0x7fe6ff);
      if (e.type !== 'hit') continue;
      const by = this.units.get(e.by);
      // The hits of a spell that goes on by itself are no swings. After a swing, the wait for the next has just begun.
      const striker = unitById(state, e.by);
      const swung = striker?.kind !== 'hero' || Math.abs(striker.cooldown - pauseOf(striker)) < 1e-6;
      if (by && swung) { by.swing = 0; by.pup?.bite(); by.troop?.strike(e.ranged); }
      const hurt = this.units.get(e.target);
      // A thrown fireball makes them flinch when it gets there.
      if (hurt && !(e.ranged && (by?.troop?.throwing() || by?.troop?.bomber || by?.troop?.queen || by?.troop?.storm || by?.troop?.voodoo || by?.kind === 'drake' || (by && by.kind in MISSILES)))) hurt.flash = 1;
      if (hurt?.seen && swung && by?.troop?.vampire) this.magic.bleed(hurt.root.position, hurt.ring ? 3.6 : 1.4);
      else if (e.ranged && (hurt?.seen ?? this.sight.known.has(e.target))) this.shoot(e.by, e.target);
      else if (by?.seen && swung) this.meet(by, e.target);
    }
    for (const b of state.buildings) if (b.claim !== null && claimOf(b.kind)) this.showClaim(b, b.claim, b.camp === null || b.team !== 'neutral' || state.camps[b.camp].cleared);
    for (const m of state.meteors) {
      let f = this.falling.get(m.id);
      if (!f) this.falling.set(m.id, (f = meteorModel(m)));
      if (!f.rock.parent) this.scene.add(f.ring, f.fill, f.rock);
      f.left = m.left;
      f.ring.visible = f.fill.visible = f.rock.visible = this.sight.seesAt(m);
    }
    for (const [id, f] of this.falling) {
      if (state.meteors.some((m) => m.id === id)) continue;
      this.land(f);
      this.falling.delete(id);
    }
    this.nodes.forEach((n, i) => {
      n.full.visible = this.sight.nodes[i] > 0;
      n.spent.visible = this.sight.nodes[i] <= 0;
    });
  }

  private drop(root: THREE.Object3D) {
    this.scene.remove(root);
    release(root);
  }

  private land(f: Falling) {
    this.scene.remove(f.rock);
    this.drop(f.ring);
    this.drop(f.fill);
  }

  /** Who has just swallowed this one, if anyone. */
  private eater(state: GameState, id: number): number | undefined {
    const end = state.events.find((e) => e.type === 'death' && e.id === id);
    if (end?.type !== 'death' || end.by === null) return;
    const p = state.players[end.by];
    return state.events.some((e) => e.type === 'cast' && e.player === end.by && abilityOf(p, e.spell).eats) ? p.heroId : undefined;
  }

  private discard(d: Drawn) {
    // A match can end while someone is hidden, and they clean up with their own paints.
    this.haunt(d, false);
    this.scene.remove(d.root);
    d.troop?.dispose();
    if (d.pup && d.seen) this.magic.scatter(d.root.position);
    d.pup?.dispose();
  }

  private showClaim(b: Building, claim: number, open: boolean) {
    const { range } = claimOf(b.kind)!;
    let c = this.claims.get(b.id);
    if (!c) {
      const ring = (inner: number, outer: number, opacity: number) => new THREE.Mesh(new THREE.RingGeometry(inner, outer, 64), glass(0xffffff, opacity));
      const edge = ring(range - 0.3, range, 0.8);
      c = { root: new THREE.Group(), edge: edge.material, fill: ring(range - 1.5, range - 0.4, 0.75), shown: 0 };
      c.fill.visible = false;
      c.root.add(edge, c.fill);
      c.root.rotation.x = -Math.PI / 2;
      c.root.position.set(b.x, 0.14, b.z);
      this.claims.set(b.id, c);
      this.scene.add(c.root);
    }
    // No ring while the guards of a camp still have to be beaten.
    c.root.visible = open;
    c.edge.color.setHex(b.team === 'neutral' ? 0xe8dfc8 : TEAM_COLOR[b.team]);
    // Nobody sees how far a claim has come from inside the fog.
    const part = b.team === 'neutral' && this.sight.sees(b) ? claim : 0;
    if (part === c.shown) return;
    c.shown = part;
    c.fill.visible = part !== 0;
    c.fill.material.color.setHex(TEAM_COLOR[part > 0 ? 'good' : 'evil']);
    c.fill.geometry.dispose();
    c.fill.geometry = new THREE.RingGeometry(range - 1.5, range - 0.4, 64, 1, Math.PI / 2, -Math.PI * 2 * Math.abs(part));
  }

  /** A ring under each hero: white for yours, team color for others, and a glow in the color of a buff. */
  private addAura(u: Unit, d: Drawn) {
    const mine = u.owner === this.me;
    const color = mine ? 0xffffff : u.team === 'good' ? 0x6fa4ff : 0xff6a5a;
    d.ring = new THREE.Mesh(
      mine ? MY_RING : RING,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    d.ring.position.y = 0.07;
    d.aura = new THREE.Mesh(
      AURA,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }),
    );
    d.aura.position.y = 0.05;
    d.aura.visible = false;
    d.beam = new THREE.Mesh(BEAM, glass(0x7fe6ff, 0.35));
    d.beam.visible = false;
    d.root.add(d.ring, d.aura, d.beam);
  }

  private shoot(by: number, target: number) {
    const from = this.buildings.get(by);
    const archer = this.units.get(by);
    const to = this.units.get(target)?.root.position ?? this.buildings.get(target)?.root.position;
    const start = from?.root.position ?? archer?.root.position;
    if (!start || !to) return;
    const thrown = archer?.troop?.throwing();
    if (archer?.troop && thrown) return this.throwFire(archer.troop, thrown, target, to);
    if (archer?.troop?.bomber) return this.throwBomb(archer.troop.bomber, target, to);
    if (archer?.troop?.gunner) return this.magic.slug(archer.troop.gunner, by, target, this.chest(target, 3.6, 1.4));
    if (archer?.troop?.voodoo) return this.spit(archer.troop.voodoo, target, to);
    if (archer?.troop?.storm) return this.hurlBolt(archer.troop.storm, target, to);
    if (archer?.troop?.queen) return this.hurlIcicle(archer.troop.queen, target, to);
    if (archer?.troop?.ranger) return this.looseArrow(archer.troop.ranger.nock(), target, to);
    const missile = archer && MISSILES[archer.kind];
    if (missile) return this.sendMissile(missile, archer, target, to);
    if (archer?.kind === 'drake') return this.breathe(archer, target);
    const mesh = archer?.kind === 'archer' || archer?.kind === 'lookout' ? arrow(false, 0.5) : new THREE.Mesh(SHOT, from ? BOLT : ARROW);
    const shot: Shot = { mesh, from: archer?.troop?.muzzle() ?? start.clone().setY(from ? from.height * 0.75 : 1.4 + start.y), to: to.clone().setY(this.chest(target, 1.3, 1.3) + to.y), age: 0, life: 0 };
    shot.life = Math.max(0.12, shot.from.distanceTo(shot.to) / 55);
    const shield = this.units.get(target);
    if (shield?.kind === 'shieldbearer') shot.lands = () => this.knacks.ward(shield.root.position, shield.figure.rotation.y);
    if (mesh instanceof THREE.Mesh) mesh.scale.setScalar(from ? 0.4 : 0.2);
    else mesh.lookAt(shot.to.clone().sub(shot.from)); // it stands at the middle of the board until the next line
    mesh.position.copy(shot.from);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** How high a target is hit: wardens are taller than anyone else, and some fly. */
  private chest(id: number, warden: number, others: number): number {
    const d = this.units.get(id);
    return d?.ring ? warden : others + (d?.aloft ?? 0);
  }

  /** Where a place on someone's body is on the board, as they are drawn right now. */
  private onBody(d: Drawn, x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z).applyAxisAngle(UP, d.figure.rotation.y).add(d.root.position).setY(y + d.figure.position.y);
  }

  /** What a mercenary throws or casts. */
  private sendMissile(m: Missile, by: Drawn, target: number, to: THREE.Vector3) {
    const mesh = m.make().clone();
    mesh.scale.setScalar(m.size);
    const shot: Shot = { mesh, from: by.troop?.muzzle() ?? by.root.position.clone().setY(m.from), to: to.clone().setY(this.chest(target, 3, 1.4)), age: 0, life: 0, homes: target, spin: m.spin, by: by.kind };
    const far = shot.from.distanceTo(shot.to);
    shot.life = Math.max(0.12, far / m.speed);
    if (m.arc) shot.arc = far * m.arc;
    if (m.trail) shot.trail = { ...m.trail, drip: new Drip() };
    mesh.position.copy(shot.from);
    mesh.lookAt(shot.to);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** It has arrived. */
  private landMissile(s: Shot) {
    const hurt = this.units.get(s.homes!);
    if (hurt) hurt.flash = 1;
    this.knacks.lands(s.by!, s.to.clone(), s.to.clone().sub(s.from).setY(0).normalize(), !!hurt);
    if (hurt?.kind === 'shieldbearer') this.knacks.ward(hurt.root.position, hurt.figure.rotation.y);
  }

  private breathe(by: Drawn, target: number, how: Breath = 'Breath') {
    const goal = () => { const at = this.position(target); return at && new THREE.Vector3(at.x, this.chest(target, 3, 1.2), at.z); };
    this.knacks.breathe(() => (by.root.parent ? by.troop?.muzzle() ?? this.onBody(by, 0, 2.95, 3) : null), goal, () => { const hurt = this.units.get(target); if (hurt) hurt.flash = 1; }, how);
  }

  /** A mercenary's blow that reached several. If something is still on its way there, it waits for that. */
  private splash(state: GameState, e: Extract<GameEvent, { type: 'splash' }>) {
    const over = [...this.units.values()].find((d) => d.aloft && Math.hypot(d.to.x - e.x, d.to.z - e.z) < 0.05);
    const go = this.knacks.splash(state, e, over?.aloft ?? 0);
    if (e.kind === 'drake') { this.shots.push({ mesh: new THREE.Group(), from: new THREE.Vector3(), to: new THREE.Vector3(), age: 0, life: 0.26, lands: go }); return; }
    const flying = e.kind in MISSILES ? this.shots.slice().reverse().find((s) => s.by === e.kind && !s.lands && Math.hypot(s.to.x - e.x, s.to.z - e.z) < 1) : undefined;
    if (flying) flying.lands = go;
    else go();
  }

  /** A mercenary strikes someone up close. */
  private meet(by: Drawn, target: number) {
    if (!(by.kind in KNACKS || by.kind === 'wolfrider' || by.kind === 'mauler' || by.kind === 'brute' || isBoss(by.kind))) return;
    const blow = by.troop?.blow;
    if (blow === 'Gout' || blow === 'Arcane') return this.breathe(by, target, blow);
    const [at, hurt] = [this.position(target), this.units.get(target)];
    if (!at) return;
    const way = new THREE.Vector3(at.x - by.root.position.x, 0, at.z - by.root.position.z);
    const far = way.length();
    way.normalize();
    // A building is met at its wall and not in its middle.
    const spot = by.root.position.clone().addScaledVector(way, Math.max(0, far - (hurt ? 0 : this.buildings.get(target)?.wide ?? 0))).setY(this.chest(target, 2.6, 1.4));
    this.knacks.blow(by.kind, spot, way, !!hurt);
  }

  /** A real arrow, from the bow to the chest of a warden or the middle of anyone else. */
  private looseArrow(from: THREE.Vector3, target: number, to: THREE.Vector3) {
    const mesh = arrow();
    const shot: Shot = { mesh, from, to: to.clone().setY(this.chest(target, 3.8, 1.5)), age: 0, life: 0, homes: target };
    shot.life = Math.max(0.1, shot.from.distanceTo(shot.to) / 60);
    mesh.position.copy(from);
    mesh.lookAt(shot.to);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** The bolt he has just pulled out of his chest. */
  /** The dart that the skull on the staff has just spat. */
  private spit(voodoo: Voodoo, target: number, to: THREE.Vector3) {
    const mesh = voodoo.loose();
    const from = mesh.position.clone();
    const shot: Shot = { mesh, from, to: to.clone().setY(this.chest(target, 3.8, 1.5)), age: 0, life: 0, homes: target, spat: new Drip() };
    shot.life = Math.max(0.16, from.distanceTo(shot.to) / 42);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  private hurlBolt(storm: Storm, target: number, to: THREE.Vector3) {
    const mesh = storm.loose();
    const from = mesh.position.clone();
    const shot: Shot = { mesh, from, to: to.clone().setY(this.chest(target, 3.8, 1.5)), age: 0, life: 0, homes: target, buzz: mesh.scale.x };
    shot.life = Math.max(0.12, from.distanceTo(shot.to) / 62);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** The icicle that has just grown round the head of her staff. */
  private hurlIcicle(queen: Queen, target: number, to: THREE.Vector3) {
    const mesh = queen.loose();
    const from = mesh.position.clone();
    const shot: Shot = { mesh, from, to: to.clone().setY(this.chest(target, 3.8, 1.5)), age: 0, life: 0, homes: target, ice: mesh.quaternion.clone() };
    shot.life = Math.max(0.16, from.distanceTo(shot.to) / 48);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** The very bomb that was in his hand, tumbling over with its fuse lit. */
  private throwBomb(bomber: Bomber, target: number, to: THREE.Vector3) {
    const { mesh, from } = bomber.release();
    const shot: Shot = { mesh, from, to: to.clone().setY(this.chest(target, 3, 1.2)), age: 0, life: 0, bomb: { target, high: 0, drip: new Drip() } };
    const far = from.distanceTo(shot.to);
    shot.life = Math.max(0.14, far / 38);
    shot.bomb!.high = Math.min(2.2, far * 0.13);
    mesh.position.copy(from);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  /** True once it has blown up. */
  private moveBomb(s: Shot, bomb: NonNullable<Shot['bomb']>, dt: number): boolean {
    s.age += dt;
    const at = this.position(bomb.target);
    if (at) s.to.setX(at.x).setZ(at.z);
    const t = Math.min(1, s.age / s.life);
    tumble(s.mesh, s.from, s.to, t, bomb.high, s.age);
    fizz(s.mesh, bomb.drip, dt, this.fire);
    if (t < 1) return false;
    pop(s.mesh.position, this.fire);
    const hurt = this.units.get(bomb.target);
    if (hurt) hurt.flash = 1;
    return true;
  }

  private throwFire(troop: Troop3D, { hand, wait, ramp }: { hand: Holder; wait: number; ramp: Ramp }, target: number, to: THREE.Vector3) {
    const mesh = ramp === 'petal' ? new THREE.Mesh(SEED, PETALS) : new THREE.Mesh(SHOT, ramp === 'void' ? VOIDBALL : ramp === 'murk' ? MURKBALL : FIREBALL);
    if (ramp === 'murk') { const rim = new THREE.Mesh(SHOT, MURKRIM); rim.scale.setScalar(1.35); mesh.add(rim); }
    const high = this.chest(target, 3.4, 1.4); // only wardens have a ring, and they are tall
    const from = troop.hand(hand);
    mesh.position.copy(from);
    this.shots.push({ mesh, from, to: to.clone().setY(high), age: 0, life: 1, ball: { troop, hand, ramp, wait, target, drip: new Drip() } });
    this.scene.add(mesh);
  }

  /** Grows in the hand, then flies with a tail of flames. True once it has arrived. */
  private moveFireball(s: Shot, ball: NonNullable<Shot['ball']>, dt: number): boolean {
    if (ball.wait > 0) {
      ball.wait -= dt;
      ball.troop.hand(ball.hand, s.from);
      s.mesh.position.copy(s.from);
      s.mesh.scale.setScalar(ball.ramp === 'petal' ? 0.5 : 0.3);
      const at = this.position(ball.target);
      if (at) s.to.setX(at.x).setZ(at.z);
      s.life = Math.max(0.1, s.from.distanceTo(s.to) / 48);
      return false;
    }
    s.age += dt;
    const t = Math.min(1, s.age / s.life);
    const at = s.mesh.position.lerpVectors(s.from, s.to, t);
    const petal = ball.ramp === 'petal';
    s.mesh.scale.setScalar(petal ? 1.1 : 0.48 + 0.08 * Math.sin(s.age * 60));
    if (petal) { s.mesh.lookAt(s.to); s.mesh.rotateZ(s.age * 9); }
    for (let n = ball.drip.take(110, dt); n > 0; n--) {
      this.fire.toss(at.x + jitter(0.25), at.y + jitter(0.25), at.z + jitter(0.25), (s.to.x - s.from.x) * 0.35 + jitter(1), 1, (s.to.z - s.from.z) * 0.35 + jitter(1), { size: petal ? 0.26 : 0.42, life: petal ? 0.5 : 0.26, ramp: ball.ramp, lift: petal ? -2 : 6 });
    }
    if (t < 1) return false;
    this.fire.burst(at, at.y, petal ? 18 : 12, 7, petal ? { size: 0.3, life: 0.6, ramp: 'petal', lift: -5 } : { size: 0.42, life: 0.32, ramp: ball.ramp });
    const hurt = this.units.get(ball.target);
    if (hurt) hurt.flash = 1;
    return true;
  }

  private turnIcicle(s: Shot, stood: THREE.Quaternion) {
    s.mesh.position.copy(s.from);
    s.mesh.lookAt(s.to);
    s.mesh.quaternion.slerpQuaternions(stood, s.mesh.quaternion.clone(), Math.min(1, s.age / 0.09));
    const at = s.mesh.position;
    at.lerpVectors(s.from, s.to, Math.min(1, s.age / s.life));
    this.fire.toss(at.x + jitter(0.2), at.y + jitter(0.2), at.z + jitter(0.2), jitter(0.7), jitter(0.7), jitter(0.7), { size: 0.26, life: 0.35, ramp: 'frost', lift: -3 });
  }

  private crash(s: Shot) {
    const at = s.mesh.position.clone();
    this.magic.crackle(at);
    const mesh = s.mesh as Spear;
    mesh.geometry.dispose();
    mesh.material.dispose();
    const hurt = this.units.get(s.homes!);
    if (hurt) hurt.flash = 1;
  }

  private shatterIcicle(s: Shot) {
    this.magic.splinter(s.mesh.position, s.to.clone().sub(s.from).normalize());
    const [mesh, hurt] = [s.mesh as ReturnType<Queen['loose']>, this.units.get(s.homes!)];
    mesh.geometry.dispose();
    mesh.material.dispose();
    if (hurt) hurt.flash = 1;
  }

  private puff(at: Point, size: number, high = 0) {
    const mesh = new THREE.Mesh(SHOT, new THREE.MeshBasicMaterial({ color: 0xd8cbb4, transparent: true }));
    mesh.position.set(at.x, size * 0.6 + high, at.z);
    mesh.userData.size = size;
    this.puffs.push({ mesh, age: 0 });
    this.scene.add(mesh);
  }

  private moveEffects(dt: number, blend: number) {
    this.fire.move(dt);
    this.blood.move(dt);
    this.prints.move(dt);
    this.magic.move(dt, blend);
    for (const f of this.falling.values()) {
      f.left = Math.max(0, f.left - dt);
      const t = 1 - f.left / METEOR.delay;
      f.fill.scale.setScalar(Math.max(0.05, t));
      f.rock.position.y = 1 + 60 * (1 - t);
    }
    for (const p of this.pools) p.move(performance.now() / 1000);
    this.fallen = this.fallen.filter((f) => {
      f.age += dt;
      if (isBoss(f.d.kind) && f.age >= THUDS[f.d.kind] && f.age - dt < THUDS[f.d.kind]) this.knacks.thud(f.d.kind, f.d.root.position);
      f.d.troop?.move(dt, false);
      if (f.into !== undefined) {
        const { root } = f.d;
        const to = this.units.get(f.into);
        const t = Math.min(1, f.age / (GULP - 0.1));
        if (!to || t >= 1) { this.discard(f.d); return false; }
        const way = to.figure.rotation.y;
        const k = Math.min(1, dt / Math.max(dt, GULP - 0.1 - f.age));
        root.position.x += (to.root.position.x + Math.sin(way) * 1.6 - root.position.x) * k;
        root.position.z += (to.root.position.z + Math.cos(way) * 1.6 - root.position.z) * k;
        root.position.y = 2.6 * t + 2.4 * Math.sin(t * Math.PI);
        root.rotation.x += dt * 9;
        root.scale.setScalar(1 - 0.75 * t * t);
        return true;
      }
      // Whoever was in the air comes down first.
      if (f.d.aloft) f.d.figure.position.y = Math.max(0, f.d.aloft - 18 * f.age * f.age);
      f.d.root.position.y = -Math.max(0, f.age - f.d.troop!.lies + 0.6) * 1.6;
      if (f.age < f.d.troop!.lies) return true;
      this.discard(f.d);
      return false;
    });
    this.strays = this.strays.filter((f) => {
      f.age += dt;
      const { figure, root, pup } = f.d;
      const away = Math.hypot(f.to.x - root.position.x, f.to.z - root.position.z);
      if (f.age > 0.3 && away > 3) f.way = Math.atan2(f.to.x - root.position.x, f.to.z - root.position.z);
      const turn = f.way - figure.rotation.y;
      figure.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 8);
      // They set off when he does, see `spirit` in ruin.ts.
      const speed = 15.5 * THREE.MathUtils.smoothstep(f.age, 0.5, 0.95);
      root.position.x += Math.sin(figure.rotation.y) * speed * dt;
      root.position.z += Math.cos(figure.rotation.y) * speed * dt;
      pup!.move(dt, speed);
      if (f.age < 2.5 && away > 2.5) return true;
      this.discard(f.d);
      return false;
    });
    this.shots = this.shots.filter((s) => {
      if (s.bomb) {
        if (!this.moveBomb(s, s.bomb, dt)) return true;
        this.scene.remove(s.mesh);
        return false;
      }
      if (s.ball) {
        if (!this.moveFireball(s, s.ball, dt)) return true;
        this.scene.remove(s.mesh);
        return false;
      }
      s.age += dt;
      const moved = s.homes === undefined ? null : this.position(s.homes);
      if (moved) { s.to.setX(moved.x).setZ(moved.z); s.mesh.lookAt(s.to); }
      if (s.ice) this.turnIcicle(s, s.ice);
      if (s.buzz) buzz(s.mesh, s.buzz);
      const gone = Math.min(1, s.age / s.life);
      s.mesh.position.lerpVectors(s.from, s.to, gone);
      if (s.arc) { s.mesh.position.y += 4 * s.arc * gone * (1 - gone); s.mesh.rotation.x = s.age * 7; }
      if (s.spin && !s.arc) s.mesh.rotateX(s.age * s.spin);
      if (s.trail) {
        const { x, y, z } = s.mesh.position;
        for (let n = s.trail.drip.take(s.trail.rate, dt); n > 0; n--) this.fire.toss(x + jitter(0.25), y + jitter(0.25), z + jitter(0.25), jitter(1), 0.6, jitter(1), { size: s.trail.size, life: 0.38, ramp: s.trail.ramp });
      }
      if (s.spat) {
        const { x, y, z } = s.mesh.position;
        for (let n = s.spat.take(170, dt); n > 0; n--) this.fire.toss(x + jitter(0.2), y + jitter(0.2), z + jitter(0.2), jitter(0.8), 0.5 + jitter(0.8), jitter(0.8), { size: 0.3, life: 0.4, ramp: 'void', lift: 1 });
      }
      if (s.age < s.life) return true;
      this.scene.remove(s.mesh);
      if (s.by) this.landMissile(s);
      s.lands?.();
      if (s.spat) {
        this.fire.burst(s.to, s.to.y, 26, 7, { size: 0.32, life: 0.4, ramp: 'void', lift: -4 });
        s.mesh.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose(); } });
        const hurt = this.units.get(s.homes!);
        if (hurt) hurt.flash = 1;
      }
      if (s.ice) this.shatterIcicle(s);
      if (s.buzz) this.crash(s);
      return false;
    });
    this.puffs = this.puffs.filter((p) => {
      p.age += dt;
      const t = p.age / 0.5;
      p.mesh.scale.setScalar(p.mesh.userData.size * (0.4 + t));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.7 * (1 - t));
      if (t < 1) return true;
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
      return false;
    });
  }

  /** Show where a building would go, green if it fits. Pass null to hide it. */
  showGhost(kind: BuildingKind | null, at?: Point, fits = false) {
    if (this.ghost && this.ghost.kind !== kind) {
      this.drop(this.ghost.root);
      this.ghost = null;
    }
    if (!kind) return;
    if (!this.ghost) {
      const m = buildingModel(kind, this.team);
      const paint = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.6, depthWrite: false });
      m.bar.group.visible = false;
      // First only how near everything is, so that just the outside shines through and not every beam behind it.
      for (const o of [...m.body.children]) if (o instanceof THREE.Mesh) {
        o.material = paint;
        o.castShadow = false;
        o.renderOrder = 2;
        const front = new THREE.Mesh(o.geometry, NEARNESS);
        front.renderOrder = 1;
        m.body.add(front);
      }
      const range = BUILDINGS[kind].range;
      if (range) {
        const circle = new THREE.Mesh(new THREE.RingGeometry(range - 0.35, range, 64).rotateX(-Math.PI / 2), paint);
        circle.position.y = 0.12;
        m.root.add(circle);
      }
      this.ghost = { kind, root: m.root, paint };
      this.scene.add(m.root);
    }
    this.ghost.root.visible = !!at;
    // Buildings snap to the middle of the circle under the pointer.
    const stand = at && (circleAt(at) ?? at);
    if (stand) this.ghost.root.position.set(stand.x, 0, stand.z);
    this.ghost.paint.color.setHex(fits ? 0x6dff8a : 0xff5a4a);
  }

  /** Light up the stone circles that can take this kind of building. */
  showSpots(state: GameState, kind: BuildingKind | null) {
    this.spots.forEach((m, i) => { m.visible = !!kind && !placementProblem(state, this.team, kind, CIRCLES[i]); });
  }

  /** Light up the towers a kit can go on. */
  showFits(towers: readonly Building[]) {
    while (this.fits.length < towers.length) {
      const m = new THREE.Mesh(new THREE.RingGeometry(3.7, 4.4, 48).rotateX(-Math.PI / 2), glass(GEM_COLOR, 0.9));
      this.fits.push(m);
      this.scene.add(m);
    }
    this.fits.forEach((m, i) => { m.visible = i < towers.length; if (m.visible) m.position.set(towers[i].x, 0.13, towers[i].z); });
  }

  /** A green ring under each of these workers, and nobody else. */
  showCrew(ids: ReadonlySet<number>) {
    for (const id of ids) {
      const d = this.units.get(id);
      if (!d || d.chosen) continue;
      d.chosen = new THREE.Mesh(CHOSEN, CHOSEN_PAINT);
      d.chosen.position.y = 0.09;
      d.root.add(d.chosen);
    }
    for (const [id, d] of this.units) if (d.chosen) d.chosen.visible = ids.has(id);
  }

  /** Where your own workers are on the screen, at chest height. */
  private myWorkers(state: GameState) {
    return state.units.flatMap((u) => {
      const at = u.kind === 'worker' && u.owner === this.me && isAlive(u) ? this.position(u.id) : null;
      return at ? [{ id: u.id, ...this.toScreen(at, 1), reach: Math.abs(this.toScreen(at, 2.2).y - this.toScreen(at, 0).y) }] : [];
    });
  }

  /** Your workers inside a box on the screen, whichever way it was dragged. Touching it is enough. */
  workersIn(state: GameState, x0: number, y0: number, x1: number, y1: number): number[] {
    const [left, right, top, bottom] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    return this.myWorkers(state).filter((w) => {
      const edge = w.reach / 2;
      return w.x > left - edge && w.x < right + edge && w.y > top - edge && w.y < bottom + edge;
    }).map((w) => w.id);
  }

  /** Your worker under the pointer, or just beside it. */
  workerAt(state: GameState, x: number, y: number): number | null {
    const off = (w: { x: number; y: number }) => Math.hypot(w.x - x, w.y - y);
    const near = this.myWorkers(state).filter((w) => off(w) < Math.max(12, w.reach * 0.7)).sort((a, b) => off(a) - off(b));
    return near[0]?.id ?? null;
  }

  position(id: number): Point | null {
    const d = this.units.get(id) ?? this.buildings.get(id);
    return d ? { x: d.root.position.x, z: d.root.position.z } : null;
  }

  /** Where wings would grow on a unit in sight. */
  private back(id: number): Back | null {
    const d = this.units.get(id);
    if (!d?.seen) return null;
    const { x, z } = d.root.position;
    const at = d.troop?.back();
    return { x: at?.x ?? x, y: at?.y ?? 2, z: at?.z ?? z, facing: d.figure.rotation.y, size: Math.min(1.25, Math.max(0.4, ((at?.y ?? 2) - d.root.position.y) / 4.6)) };
  }

  /** For a part of someone else's scene: gets everyone ready for its next picture, as `eye` will see it. Call rest() once that is drawn. */
  act(state: GameState, blend: number, dt: number, eye: THREE.PerspectiveCamera) {
    this.camera.copy(eye);
    this.camera.updateMatrixWorld();
    this.zoom = eye.position.distanceTo(new THREE.Vector3(this.focus.x, 0, this.focus.z));
    for (const u of state.units) {
      const d = this.units.get(u.id);
      if (!d) continue;
      this.poseUnit(state, u, d, state.tick + blend, blend, dt);
      // This is only to look at, so nothing tells whose side they are on or how they are doing.
      d.bar.group.visible = false;
      if (d.ring) d.ring.visible = false;
    }
    this.moveEffects(dt, blend);
    this.frames++;
    this.gather(true);
  }

  rest() {
    for (const o of this.left) o.visible = true;
    this.left.length = 0;
    for (const d of this.units.values()) d.troop?.restore();
    // Swallowed archers and the like have no troop.
    for (const f of this.fallen) f.d.troop?.restore();
    this.keep();
  }

  /** Has the card prepare for everything that is in the picture now. */
  announce() { this.renderer.compile(this.scene, this.camera, this.within); }

  /** Whether it is part of the picture at all. */
  set shown(on: boolean) { this.scene.visible = on; }

  /** `blend` is how far we are between the last game step and the next, 0 to 1. */
  render(state: GameState, blend: number, dt: number, selected: number | null, how: 'show' | 'draw' | 'announce' = 'show') {
    this.sight.fade(dt);
    for (const u of state.units) if (this.units.has(u.id)) this.poseUnit(state, u, this.units.get(u.id)!, state.tick + blend, blend, dt);
    for (let i = 0; i < NODES.length; i++) {
      // Nodes shrink a little as they run low.
      const share = this.sight.nodes[i] / NODES[i].amount;
      if (share === this.full[i]) continue;
      this.full[i] = share;
      this.nodes[i].full.scale.setScalar(0.7 + 0.3 * share);
      moved(this.nodes[i].root);
    }

    for (const [id, m] of this.buildings) {
      const b = buildingById(state, id);
      // Out of sight, it stays as it was, with no health bar to give anything away.
      if (!b || !this.sight.sees(b)) { m.bar.group.visible = false; continue; }
      // Buildings rise out of the ground as they are built.
      const grow = 0.15 + 0.85 * b.built;
      m.body.scale.y = m.body.scale.x * grow;
      m.bar.group.visible = b.hp < maxHpOf(b) - 0.5 || b.id === selected;
      m.bar.group.quaternion.copy(this.camera.quaternion);
      m.bar.set(b.hp / maxHpOf(b));
    }
    const picked = selected === null ? undefined : buildingById(state, selected);
    this.chosen.visible = !!picked;
    if (picked) {
      this.chosen.position.set(picked.x, 0.1, picked.z);
      this.chosen.scale.setScalar(BUILDINGS[picked.kind].radius + 1.6);
    }
    this.moveEffects(dt, blend);

    this.markerAge += dt;
    this.marker.visible = this.markerAge < 0.5;
    this.marker.scale.setScalar(1.6 * (1 - this.markerAge * 1.4) + 0.2);
    this.marker.material.opacity = 1 - this.markerAge * 2;
    if (how === 'show' && !this.patient) this.keepUp(dt);
    this.aimCamera();
    const news = how === 'show' ? this.unseen.splice(0, 10) : [];
    this.gather(how === 'show' && !news.length);
    const { shadowMap } = this.renderer;
    shadowMap.autoUpdate = how !== 'show' || !this.quality.lazy;
    shadowMap.needsUpdate = this.frames++ % 2 === 0;
    if (how === 'announce') this.renderer.compile(this.scene, this.camera);
    else {
      this.renderer.info.reset();
      for (const o of news) o.frustumCulled = false;
      if (how === 'show') this.smooth.draw(this.renderer, this.scene, this.camera, this.quality.samples);
      else this.renderer.render(this.scene, this.camera);
      for (const o of news) o.frustumCulled = true;
    }
    this.rest();
  }

  /** Shows someone who is hidden as a ghost, or as themselves again. Whoever falls needs their own paints back first, because endings change them. */
  private haunt(d: Drawn, ghost: boolean) {
    if (ghost === d.ghost) return;
    d.ghost = ghost;
    d.figure.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name === 'clicks') return;
      o.userData.paint ??= o.material;
      o.material = ghost ? GHOST : o.userData.paint;
      if (d.parts.includes(o)) o.visible = ghost;
    });
  }

  /** An effect that ends would take what the card prepared for it along, and the next one like it would have to wait again. */
  private keep() {
    let fresh = false;
    for (const p of this.renderer.info.programs!) if (!this.kept.has(p)) { this.kept.add(p); p.usedTimes++; fresh = true; }
    if (!fresh) return;
    // Paints with code of their own are only recognized while one of them is around, so a twin of each stays.
    const own: THREE.Mesh[] = [];
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.ShaderMaterial)) return;
      const code = o.material.vertexShader + o.material.fragmentShader;
      if (TWINS.has(code)) return;
      TWINS.set(code, o.material.clone());
      own.push(o);
    });
    for (const o of own) {
      const paint = o.material as THREE.ShaderMaterial;
      o.material = TWINS.get(paint.vertexShader + paint.fragmentShader)!;
      this.renderer.compile(o, this.camera, this.within ?? this.scene);
      o.material = paint;
    }
  }

  /** Hands everything that is drawn in crowds to them, once everyone stands where they should. */
  private gather(sparing: boolean) {
    this.view.setFromProjectionMatrix(m4.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    for (const { root, around } of this.plots) root.visible = !sparing || this.view.intersectsSphere(reach.set(around.center, around.radius + SHADES));
    const skip = (o: THREE.Object3D) => { o.visible = false; this.left.push(o); };
    // Shadows of those just outside the picture still reach into it. Wardens stay in any case, because what they do can reach far.
    const near = (d: Drawn) => this.view.intersectsSphere(reach.set(d.root.position, 12));
    for (const d of this.units.values()) if (!d.ring && d.root.visible && !near(d)) skip(d.root);
    // Whoever is out of sight can wait until they come back.
    for (const o of this.scene.children) if (o.visible) o.updateMatrixWorld();
    const bar = (b: Bar) => {
      if (!b.group.visible) return;
      this.crowd.add(b.back);
      if (b.pieces) for (const p of b.pieces.shown) this.crowd.add(p.mesh, p.tint);
      else this.crowd.add(b.fill, b.tint);
    };
    // How many of the screen's pixels something one unit high covers in the middle of the picture.
    const pixels = (innerHeight * devicePixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.zoom);
    const { detail, lazy } = this.quality;
    const simplify = (d: Drawn) => {
      if (d.shaded === lazy) this.shade(d, !lazy);
      const high = (d.ring ? HERO_TOP : 2.6) * pixels * detail;
      const [near, middle] = d.ring ? [450, 115] : [150, 45];
      // While everything is prepared before a match, every version gets its turn.
      d.troop?.simplify(this.borrowed ? (this.frames % 3) as 0 | 1 | 2 : high > near ? 0 : high > middle ? 1 : 2);
    };
    for (const f of this.fallen) simplify(f.d);
    crowd.count = this.fallen.length;
    for (const d of this.units.values()) {
      if (!d.root.visible || !near(d)) continue;
      crowd.count++;
      simplify(d);
      if (!d.ghost) d.troop?.enlist(this.army);
      if (!d.ghost) for (const m of d.parts) this.crowd.add(m);
      bar(d.bar);
      d.marks.gather(this.crowd);
      // Nearly all soldiers are drawn by the crowds alone.
      if (!d.ring && !shows(d.root)) skip(d.root);
    }
    for (const m of this.buildings.values()) bar(m.bar);
    this.magic.crowd(this.crowd);
    this.crowd.done(!lazy);
    this.army.done(!lazy);
  }

  /**
   * Shadows that only follow every other frame are a step behind whoever moves. On the ground nobody sees that, but on their
   * own bodies the shade jumped back and forth with every frame. So as long as shadows are lazy, none fall on them.
   */
  private shade(d: Drawn, on: boolean) {
    d.shaded = on;
    d.root.traverse((o) => {
      if (on) { if (o.userData.lit) o.receiveShadow = true; }
      else if (o.receiveShadow) { o.userData.lit = true; o.receiveShadow = false; }
    });
  }

  /** Give up some of the picture if this computer can't keep about 55 frames a second. */
  private keepUp(dt: number) {
    if (dt >= 0.1) return; // a hiccup, such as another tab loading
    this.frameTime += (dt - this.frameTime) * (1 - Math.exp(-dt / 0.7));
    this.slowFor = this.frameTime > 1 / 55 ? this.slowFor + dt : 0;
    if (this.slowFor < 1.5) return;
    this.slowFor = 0;
    if (this.fewer) {
      // If fewer pixels made next to no difference, something else is slow, and the picture may as well be sharp.
      if (this.frameTime > this.fewer.took * 0.92) { this.use({ ...this.quality, sharpness: this.fewer.from.sharpness }); this.fewer = null; this.settled = true; return; }
      this.fewer = null;
    }
    const next = QUALITY[QUALITY.findIndex((q) => q.detail === this.quality.detail) + 1];
    if (!next || this.settled) return;
    if (next.sharpness < this.quality.sharpness) this.fewer = { took: this.frameTime, from: this.quality };
    this.use(next);
  }

  private use(q: typeof QUALITY[number]) {
    this.quality = q;
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== q.shadows) {
      shadow.mapSize.setScalar(q.shadows);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.resize();
  }

  /** How much of the scenery the card still has to be given. */
  get waiting() { return this.unseen.length; }

  /** Waits until the graphics card has done all it was asked to. */
  settle() {
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  /** Point the camera at the focus. Follow the hero by moving the focus before render(). */
  aimCamera() {
    const { x, z } = this.focus;
    this.camera.position.set(x, Math.sin(TILT) * this.zoom, z + Math.cos(TILT) * this.zoom);
    this.camera.lookAt(x, 0, z);
    this.camera.updateMatrixWorld();
    const reach = this.zoom * 0.95;
    const c = this.sun.shadow.camera;
    if (c.right !== reach) {
      c.left = c.bottom = -reach;
      c.right = c.top = reach;
      c.near = 1;
      c.far = 220;
      c.updateProjectionMatrix();
    }
    // Go in steps of exactly one dot of the shadow map, or shadow edges would shimmer while scrolling.
    const dot = (2 * reach) / this.sun.shadow.mapSize.x;
    const at = this.sun.target.position.set(x, 0, z - 4);
    for (const way of ACROSS) { const far = at.dot(way); at.addScaledVector(way, Math.round(far / dot) * dot - far); }
    this.sun.position.copy(at).add(SUN);
  }

  /** Flower people sprout out of the ground, sway like jelly, and spin with a shower of petals to strike. */
  private wobble(u: Unit, d: Drawn, time: number, dt: number, moving: boolean) {
    const body = d.figure.children[0];
    d.age += dt;
    const beat = time * (moving ? 11 : 4) + u.id * 1.7;
    const [much, squash] = [moving ? 0.24 : 0.1, 0.07 * Math.sin(beat * 2)];
    const spin = d.swing < SPIN ? d.swing / SPIN : 1;
    // Quick at first, then settling.
    body.rotation.set(Math.cos(beat) * much * 0.5, spin < 1 ? (1 - (1 - spin) ** 2) * Math.PI * 4 : 0, Math.sin(beat) * much);
    const up = Math.min(1, d.age / 0.35);
    const grown = up < 1 ? up * 1.2 : 1 + 0.2 * Math.max(0, 1 - (d.age - 0.35) / 0.2) * Math.cos((d.age - 0.35) * 20);
    body.scale.set(grown * (1 - squash), grown * (1 + squash), grown * (1 - squash)).multiplyScalar(1.25);
    // Little steps, and off the ground with both feet while it spins.
    for (const leg of body.children) if (leg.name) leg.rotation.x = spin < 1 ? 0.5 : moving ? Math.sin(beat + (leg.name === 'legl' ? Math.PI : 0)) * 0.9 : 0;
    if (!d.root.visible) return;
    const at = d.root.position;
    if (d.age === dt) this.fire.burst(at, 0.5, 14, 5, { size: 0.28, life: 0.6, ramp: 'petal', lift: -3 });
    for (let n = spin < 0.8 ? d.petals.take(90, dt) : 0; n > 0; n--) {
      const a = Math.random() * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      this.fire.toss(at.x + x * 1.1, 1.9 + jitter(0.3), at.z + z * 1.1, x * 3.5 - z * 3, 0.8 + jitter(0.8), z * 3.5 + x * 3, { size: 0.22, life: 0.7, ramp: 'petal', lift: -3 });
    }
  }

  /** What someone with details of their own can notice around them. */
  private surroundings(state: GameState, u: Unit): Around {
    const p = state.players.find((q) => q.heroId === u.id)!;
    let foe: Around['foe'] = null;
    let scent = false;
    for (const o of state.units) {
      if (o.team === u.team || !isAlive(o) || !this.sight.sees(o)) continue;
      const far = Math.hypot(o.x - u.x, o.z - u.z);
      if (far < 26 && (!foe || far < foe.far)) foe = { x: o.x, z: o.z, far };
      if (far < 18 && o.hp / o.maxHp < 0.35) scent = true;
    }
    const prey = u.order.kind === 'attack' ? unitById(state, u.order.target) : undefined;
    return {
      foe, scent, mine: u.owner === this.me, prey: prey ? prey.hp / prey.maxHp : 1, mana: p.mana / maxMana(p),
      ready: (['q', 'w', 'e', 'r'] as const).map((k) => p.spells[k] > 0 && p.cooldowns[k] <= 0 && p.mana >= manaFor(p, abilityOf(p, k)!, p.spells[k])),
      hidden: grassAt(u) > 0 || 'hidden' in u.fx, wild: 'frenzy' in u.fx && 'leech' in u.fx && 'speed' in u.fx,
    };
  }

  private poseUnit(state: GameState, u: Unit, d: Drawn, time: number, blend: number, dt: number) {
    const near = d.troop?.toil?.near ?? 0;
    const x = d.from.x + (d.to.x - d.from.x) * blend + Math.sin(u.facing) * near;
    const z = d.from.z + (d.to.z - d.from.z) * blend + Math.cos(u.facing) * near;
    if (d.down !== null) d.down += dt;
    d.root.position.set(x, d.down === null ? (u.kind === 'lookout' ? WALKWAY : 0) : -Math.max(0, d.down - (d.troop?.lies ?? FALL_SECONDS) + 0.6) * 5, z);
    const lift = d.down === null ? this.magic.lifts(u, dt) : 0;
    d.root.position.y += lift;
    if (d.ring) { d.ring.visible = d.down === null; d.ring.position.y = 0.07 - lift; }
    d.root.visible = d.down === null ? isAlive(u) && d.seen : d.down < (d.troop?.lies ?? FALL_SECONDS);
    let turn = u.facing - d.figure.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    d.figure.rotation.y += turn * Math.min(1, dt * 14);

    const moving = Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) > 0.02;
    d.troop?.toil?.see(u, moving, dt);
    // Nobody can tell what a soldier far outside the picture is doing.
    if (d.troop && d.root.visible && Math.hypot(x - this.focus.x, z - this.focus.z) < this.zoom * 1.3) {
      d.troop.move(dt, moving, Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) * TICK_RATE);
      const hop = d.troop.hops(dt, x, z, (d.to.x - d.from.x) * TICK_RATE, (d.to.z - d.from.z) * TICK_RATE, moving);
      if (hop) { d.figure.position.x = hop.x; d.figure.position.z = hop.z; }
      if (d.down === null && !('hidden' in u.fx)) d.troop.burn(dt, this.fire, this.blood, this.prints, u.fx, moving);
    }
    d.troop?.soften(u.fx);
    if (d.troop?.shadow) d.troop.shadow.unseen = 'hidden' in u.fx;
    d.troop?.worn(u.hp / u.maxHp);
    d.figure.position.y = d.aloft ? d.aloft : moving && !d.troop && !d.pup ? Math.abs(Math.sin(time * 0.55 + u.id)) * 0.22 : 0;
    const tip = this.magic.tips(u, dt);
    d.figure.rotation.order = 'YXZ'; // so that they tip over the way they look
    d.figure.rotation.x = tip * 1.5;
    if (tip) d.figure.position.y += Math.abs(tip) * (u.kind === 'hero' ? 1.1 : 0.45);
    d.swing += dt;
    d.arm.rotation.x = u.working
      ? Math.sin(time * 0.45) * 0.7
      : d.swing < 0.35 ? Math.sin((d.swing / 0.35) * Math.PI) * 1.5 : 0;
    if (u.kind in KNACKS && d.root.visible && Math.hypot(x - this.focus.x, z - this.focus.z) < this.zoom * 1.3
      && this.knacks.sheds(u, d.petals, dt, moving, (px, py, pz) => this.onBody(d, px, py, pz), d.troop?.muzzle() ?? null)) d.troop?.drum();
    if (d.pup && d.root.visible) d.pup.move(dt, moving ? Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) * TICK_RATE : 0);
    if (u.kind === 'carnation') this.wobble(u, d, time / TICK_RATE, dt, moving);
    d.flash = Math.max(0, d.flash - dt * 6);
    const size = u.kind === 'hero' ? HERO.scale : isBoss(u.kind) ? BOSSES[u.kind].scale : u.kind === 'lookout' ? 1.35 : 1;
    d.figure.scale.setScalar(size * (1 + d.flash * 0.12) * (d.troop?.size ?? 1));
    d.marks.show(u, time / TICK_RATE, size * 0.95, d.troop?.wolfman?.wild ? WILD : d.troop?.vampire ? DRENCHED : d.troop?.brawler?.raging ? RAGING : d.troop?.brawler ? BLEEDING : d.troop?.gunner ? PRIMED : d.troop?.burns ? [d.troop.burns] : undefined, () => this.magic.covers(u.id));
    this.haunt(d, 'hidden' in u.fx && d.down === null);

    if (d.sack) {
      d.sack.visible = !!u.carry && u.carry.amount >= 1;
      if (u.carry) ((d.sack.userData.paint ?? d.sack.material) as THREE.MeshStandardMaterial).color.setHex(RES_COLOR[u.carry.res]);
    }
    if (d.aura) {
      const buff = (Object.keys(u.buffs) as BuffKind[])[0];
      d.aura.visible = !!buff;
      if (buff) (d.aura.material as THREE.MeshBasicMaterial).color.setHex(BUFFS[buff].color);
    }
    if (d.beam) {
      d.beam.visible = u.recall > 0;
      d.beam.scale.y = 1 + 9 * (1 - u.recall / recallOf(state.players[u.owner!]));
    }
    const share = u.hp / u.maxHp;
    d.bar.group.visible = d.down === null && (u.kind === 'hero' || share < 1);
    if (d.troop?.seraph || d.troop?.bomber || d.troop?.vampire) d.bar.group.position.y = HERO_TOP + d.troop.high + d.troop.lift;
    d.bar.group.quaternion.copy(this.camera.quaternion);
    if (d.bar.pieces) d.bar.pieces.set(u.hp, u.maxHp, u.fx.plate?.power ?? 0, u.fx.shield?.power ?? 0);
    else d.bar.set(share);
  }

  groundAt(clientX: number, clientY: number): Point | null {
    this.ray.setFromCamera(
      new THREE.Vector2((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2), this.camera);
    const at = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return at && { x: at.x, z: at.z };
  }

  /** Who is under the pointer, see under.ts. Only enemies, unless asked for others. */
  unitAt(clientX: number, clientY: number, wanted: (id: number, theirs: boolean) => boolean = (_, theirs) => theirs): { id: number; far: number } | null {
    this.ray.setFromCamera(new THREE.Vector2((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2), this.camera);
    const there: Target[] = [];
    for (const [id, d] of this.units) {
      if (!d.root.visible || d.down !== null || !wanted(id, !!d.root.userData.pick)) continue;
      there.push({ id, x: d.root.position.x, z: d.root.position.z, radius: d.radius, high: d.aloft + d.high, low: d.aloft, warden: d.warden, small: d.small });
    }
    return unitUnder(this.ray.ray.origin, this.ray.ray.direction, there);
  }

  pick(clientX: number, clientY: number): Pick | null {
    const unit = this.unitAt(clientX, clientY);
    const things: THREE.Object3D[] = this.nodes.map((n) => n.root);
    for (const b of this.buildings.values()) things.push(b.body);
    // Only your own serves you.
    const shop = this.shops.find((p) => p.team === this.team)!.root;
    shop.userData.pick = { kind: 'shop' } satisfies Pick;
    things.push(shop);
    for (const hit of this.ray.intersectObjects(things, true)) {
      if (unit && hit.distance > unit.far - 3) break; // whoever stands in front of it, or in it
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
        if (o.userData.pick) return o.userData.pick as Pick;
      }
    }
    if (unit) return { kind: 'unit', id: unit.id };
    const at = this.groundAt(clientX, clientY);
    return at && { kind: 'ground', x: at.x, z: at.z };
  }

  showHover(p: Pick | null, state: GameState) {
    const at = p?.kind === 'node' ? NODES[p.id] : p?.kind === 'shop' ? shopOf(this.team) : p && p.kind !== 'ground' ? this.position(p.id) : null;
    this.hover.visible = !!at;
    if (!at || !p) return;
    if (p.kind === 'ground') return;
    const unit = p.kind === 'unit' ? unitById(state, p.id) : undefined;
    const building = p.kind === 'building' ? buildingById(state, p.id) : undefined;
    const friendly = building?.team === this.team || (!!building && isUnclaimed(building));
    const size = p.kind === 'shop' ? SHOP_RADIUS + 1.6 : p.kind === 'node' ? NODES[p.id].radius + 1 : building ? BUILDINGS[building.kind].radius + 1.2 : unit ? statsOf(unit).radius + 0.7 : 1.3;
    this.hover.position.set(at.x, 0.08, at.z);
    this.hover.scale.setScalar(size);
    (this.hover.material as THREE.MeshBasicMaterial).color.setHex(
      p.kind === 'node' ? RES_COLOR[NODES[p.id].res] : friendly || p.kind === 'shop' ? 0x8dff9a : 0xff5a4a);
  }

  mark(p: Point, color: number) {
    this.markerAge = 0;
    this.marker.position.set(p.x, 0.1, p.z);
    this.marker.material.color.setHex(color);
  }

  toScreen(p: Point, height = 0) {
    const v = new THREE.Vector3(p.x, height, p.z).project(this.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }
}
