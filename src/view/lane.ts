// The battle behind the menu: a short piece of a lane where the two sides keep marching into each other, with two wardens dueling in their midst.
// Who fights whom is decided in skirmish.ts and duel.ts. The soldiers come first, because their models are small, and the wardens join them when they are ready.

import * as THREE from 'three';
import { TICK_RATE } from '../sim/balance';
import { WARDEN_IDS, type WardenId } from '../sim/wardens';
import { Army } from './army';
import { Bout } from './bout';
import { STAGE } from './duel';
import { arrow } from './ranger';
import { HALF } from '../sim/map';
import { LAND, crown, groundPaint, loadLand, wrap } from './land';
import { buildingModel } from './models';
import { PLAN } from './paint';
import { loadBuildings } from './painted-buildings';
import { seeAll } from './sight';
import { SIDES, Skirmish, WIDE, bend, type Fighter, type Foe, type Kind, type Side } from './skirmish';
import { Smooth } from './smooth';
import { SUN } from './terrain';
import { Troop3D, crowd, isGuard, loadTroops, soldierLook, type LookId } from './troops';

/** Who can turn up on either side. All of them fight up close, or with a bow. */
const POOLS: Record<Side, readonly Kind[]> = {
  good: ['footman', 'spearman', 'archer', 'cavalry'],
  evil: ['footman', 'spearman', 'archer', 'cavalry', 'goblin', 'brute', 'raider', 'wolfrider', 'stalker', 'mauler'],
};
/** How many kinds of each side are brought in for one visit. */
const KINDS: Record<Side, number> = { good: 3, evil: 4 };
const lookOf = (k: Kind, side: Side): LookId => (isGuard(k) ? k : soldierLook(k, side));
/** How much room a warden takes among the soldiers. */
const STOUT = 1.6;
const SINKS = 0.6;
/** How wide the menu is. It and the space to its left are in hud.css. */
const MENU = 480;
const [GROUND_X, GROUND_Z] = [150, 84];

interface Flying { mesh: THREE.Group; from: THREE.Vector3; foe: Foe; age: number; life: number }

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const shuffled = <T>(all: readonly T[]) => all.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
/** How far the ground is from being a trail, from 0 in the middle to 1 in the woods. */
const wildness = (x: number, z: number) => Math.min(1, Math.max(0, (Math.abs(z - bend(x)) - WIDE) / 9));
const height = (x: number, z: number) => { const w = wildness(x, z); return w * w * (3 - 2 * w) * (2.6 + Math.sin(x * 0.31) * 0.5 + Math.sin(z * 0.37 + x * 0.11) * 0.5); };

export class Lane {
  private scene = new THREE.Scene();
  /** Everything but the wardens, around the place on the map where they duel. */
  private home = new THREE.Group();
  private camera = new THREE.PerspectiveCamera(34, 1, 1, 260);
  private smooth = new Smooth();
  private army = new Army(this.scene);
  private sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
  private rules = new Skirmish();
  private troops = new Map<Fighter, Troop3D>();
  private bout: Bout | null = null;
  private readonly wardens = shuffled(WARDEN_IDS).slice(0, 2) as [WardenId, WardenId];
  private flying: Flying[] = [];
  private made = 0;
  /** Nothing is shown until the card is ready for it, or the menu would stutter. */
  private ready = false;
  private away = false;
  /** Seconds a picture takes, and how much smoothing that leaves room for. */
  private took = 1 / 60;
  private seen = 0;
  private samples = 4;

  constructor(readonly renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    s.background = new THREE.Color(0x1b1512);
    s.fog = new THREE.Fog(0x1b1512, 75, 130);
    s.add(new THREE.HemisphereLight(0xdfeaff, 0x5a4a3c, 1.7), this.sun, this.sun.target, this.home);
    s.matrixWorldAutoUpdate = false; // settle() does it
    this.home.position.set(STAGE.x, 0, STAGE.z);
    this.sun.target.position.copy(this.home.position);
    this.sun.position.copy(SUN).add(this.home.position);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(2048);
    this.sun.shadow.radius = 2;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    Object.assign(this.sun.shadow.camera, { left: -48, right: 48, top: 34, bottom: -34, near: 10, far: 190 });
    this.home.add(ground(), woods());
    this.resize();
    void this.fill();
  }

  /** Brings in the fighters, one kind at a time, and lets the first ones begin as soon as there are two sides. */
  private async fill() {
    const wanted = { good: shuffled(POOLS.good).slice(0, KINDS.good), evil: shuffled(POOLS.evil).slice(0, KINDS.evil) };
    try {
      for (let i = 0; i < Math.max(KINDS.good, KINDS.evil); i++) {
        for (const side of SIDES) {
          const kind = wanted[side][i];
          if (!kind) continue;
          while (this.away) await breathe(250); // a match comes first
          await loadTroops([lookOf(kind, side)]);
          this.rules.here[side].push(kind);
          await breathe();
        }
        if (i) continue;
        await this.begin();
        await this.invite().catch(() => {}); // the soldiers can do without them
      }
    } catch { /* without models the menu stands in front of an empty lane */ }
  }

  private async begin() {
    await Promise.all([loadLand(), loadBuildings(['b-tower-good', 'b-tower-evil'])]);
    for (const [team, x] of [['good', -33], ['evil', 33]] as const) {
      const { root, bar } = buildingModel('tower', team);
      bar.group.visible = false;
      root.position.set(x, 0, bend(x) - WIDE - 3.5);
      this.home.add(root);
    }
    this.rules.begin();
    seeAll();
    this.step(0.01);
    this.settle();
    for (const t of this.troops.values()) { t.simplify(0); t.enlist(this.army); }
    this.army.done(true);
    await this.renderer.compileAsync(this.scene, this.camera);
    for (const t of this.troops.values()) t.restore();
    this.ready = true;
  }

  /** Brings the two wardens, who have a good deal more to load. */
  private async invite() {
    for (const id of this.wardens) {
      while (this.away) await breathe(250);
      await loadTroops([id]);
      await breathe();
    }
    while (this.away) await breathe(250);
    this.bout = new Bout(this.renderer, this.scene, this.wardens, () => new THREE.Color(0x8a7a5c));
  }

  /** Puts everyone but the wardens where they should be. Those see to themselves. */
  private settle() { for (const o of this.scene.children) if (!(o as THREE.Scene).isScene) o.updateMatrixWorld(); }

  private step(dt: number) {
    const { rules } = this;
    rules.step(dt);
    for (const f of rules.fighters) {
      let troop = this.troops.get(f);
      if (!troop) { this.troops.set(f, (troop = new Troop3D(lookOf(f.kind, f.side), f.side, this.made++))); this.home.add(troop.root); }
      if (f.down !== null) {
        if (!this.lying.has(f)) { this.lying.add(f); troop.fall(); }
        troop.move(dt, false);
        continue;
      }
      const ranged = !!troop.muzzle(spot);
      if (f.struck) {
        troop.strike(ranged);
        if (ranged) this.loose(f, this.home.worldToLocal(spot.clone()));
      } else if (f.foe && !f.speed) troop.prepare(f.wait, false);
      troop.move(dt, f.speed > 0, f.speed);
    }
    for (const a of this.flying) {
      a.age += dt;
      const part = Math.min(1, a.age / a.life);
      spot.set(a.foe.x, 1.7, a.foe.z);
      a.mesh.position.lerpVectors(a.from, spot, part);
      a.mesh.position.y += Math.sin(part * Math.PI) * 1.4;
      a.mesh.lookAt(spot.add(this.home.position));
    }
    this.flying = this.flying.filter((a) => a.age < a.life || (this.home.remove(a.mesh), false));
    rules.fighters = rules.fighters.filter((f) => {
      const troop = this.troops.get(f)!;
      if (f.down !== null && f.down > troop.lies) {
        this.home.remove(troop.root);
        troop.dispose();
        this.troops.delete(f);
        return false;
      }
      // They sink into the ground.
      troop.root.position.set(f.x, f.down === null ? 0 : -Math.max(0, f.down - troop.lies + SINKS) * 5, f.z);
      troop.root.rotation.y = f.facing;
      return true;
    });
  }
  private lying = new WeakSet<Fighter>();

  private loose(f: Fighter, from: THREE.Vector3) {
    const mesh = arrow();
    this.home.add(mesh);
    this.flying.push({ mesh, from, foe: f.foe!, age: 0, life: Math.hypot(f.foe!.x - f.x, f.foe!.z - f.z) / 38 });
  }

  /** The wardens fight on, and whoever stands too close to them feels it. */
  private fight(dt: number) {
    const { bout, rules } = this;
    if (!bout) return;
    if (!bout.shows) return bout.rehearse(this.camera, [this.home, ...this.scene.children.filter((o) => (o as THREE.Mesh).isMesh)]);
    for (const e of bout.move(dt, this.camera)) rules.sweep(e.side, e.x - STAGE.x, e.z - STAGE.z, e.radius, e.damage);
    rules.giants = bout.places.map((u, i) => ({ side: SIDES[i], x: u.x - STAGE.x, z: u.z - STAGE.z, radius: STOUT, hp: Infinity, down: null }));
  }

  draw(dt: number) {
    if (this.away) { this.away = false; this.resize(); }
    if (!this.ready) return;
    this.pace(dt);
    seeAll();
    const { renderer, bout } = this;
    this.fight(Math.min(0.1, dt));
    this.step(Math.max(0.001, Math.min(1 / TICK_RATE, dt)));
    this.settle();
    const level = innerHeight * renderer.getPixelRatio() > 1300 ? 0 : 1;
    crowd.count = this.troops.size;
    for (const t of this.troops.values()) { t.simplify(level); t.enlist(this.army); }
    this.army.done(true);
    renderer.shadowMap.autoUpdate = true;
    renderer.info.reset();
    this.smooth.draw(renderer, this.scene, this.camera, this.samples);
    for (const t of this.troops.values()) t.restore();
    if (bout?.shows) bout.rest();
    renderer.domElement.classList.add('on');
  }

  /** A slow computer gets a simpler picture. */
  private pace(dt: number) {
    this.took += (dt - this.took) * 0.04;
    if (++this.seen < 90 || this.took < 1 / 40) return;
    this.seen = 0;
    if (this.samples) this.samples = 0;
    else if (this.sharp > 0.5) { this.sharp -= 0.25; this.resize(); }
  }
  private sharp = 1;

  /** Makes room for a match. The next picture takes it back. */
  free() {
    this.away = true;
    this.smooth.free();
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.renderer.domElement.classList.remove('on');
  }

  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * this.sharp);
    this.renderer.setSize(innerWidth, innerHeight);
    const shape = innerWidth / innerHeight;
    this.camera.aspect = shape;
    // The menu stands on the left of a wide screen, so the middle of the fight is to the right of it.
    if (innerWidth >= 1000) this.camera.setViewOffset(innerWidth, innerHeight, -(MENU + Math.min(130, Math.max(24, innerWidth * 0.06))) / 2, 0, innerWidth, innerHeight);
    else this.camera.clearViewOffset();
    this.camera.position.set(STAGE.x, 21, STAGE.z + 36);
    this.camera.lookAt(STAGE.x, 0, STAGE.z - 1);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
}

const spot = new THREE.Vector3();
const breathe = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** The trail between two slopes, green on Good's side and purple on Evil's. */
function ground(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(GROUND_X, GROUND_Z, GROUND_X / 1.5, GROUND_Z / 1.5).rotateX(-Math.PI / 2);
  const at = geo.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [x, z] = [at.getX(i) + (hash(i) - 0.5) * 0.7, at.getZ(i) + (hash(i + 0.5) - 0.5) * 0.7];
    at.setXYZ(i, x, height(x, z) + hash(i + 0.2) * 0.12, z);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, groundPaint(plan()));
  m.receiveShadow = true;
  return m;
}

/** What lies where on it, in the way of planGround(). */
function plan(): Uint8Array<ArrayBuffer> {
  const lay = new Uint8Array(PLAN * PLAN * 8);
  const spot = (v: number, stage: number) => Math.round(((v + stage + HALF) / (HALF * 2)) * PLAN);
  for (let j = spot(-GROUND_Z / 2 - 2, STAGE.z); j < spot(GROUND_Z / 2 + 2, STAGE.z); j++) {
    for (let i = spot(-GROUND_X / 2 - 2, STAGE.x); i < spot(GROUND_X / 2 + 2, STAGE.x); i++) {
      const [x, z] = [((i + 0.5) / PLAN) * HALF * 2 - HALF - STAGE.x, ((j + 0.5) / PLAN) * HALF * 2 - HALF - STAGE.z];
      const wobble = Math.sin(x * 0.55 + Math.sin(z * 0.4) * 2) + Math.sin(z * 0.7 + x * 0.23);
      const off = Math.abs(z - bend(x)) + wobble * 0.6;
      const k = (j * PLAN + i) * 4;
      lay[k] = 255 * (1 - THREE.MathUtils.smoothstep(off, WIDE - 2, WIDE + 1));
      lay[k + 3] = 255 * THREE.MathUtils.smoothstep(off, WIDE + 3, WIDE + 7);
      lay.set([255, 255 * THREE.MathUtils.smoothstep(x + wobble, -5, 5), 0, 128 + wobble * 8], PLAN * PLAN * 4 + k);
    }
  }
  return lay;
}

/** The dark thickets of the board on both slopes. */
function woods(): THREE.Group {
  const [all, at, turn, size] = [[] as THREE.Matrix4[], new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  const evils: boolean[] = [];
  const tints: THREE.Color[] = [];
  for (let z = -GROUND_Z / 2, n = 0; z < GROUND_Z / 2; z += 3.4) {
    for (let x = -GROUND_X / 2; x < GROUND_X / 2; x += 3.4, n++) {
      const [px, pz] = [x + hash(n) * 3.4, z + hash(n + 0.5) * 3.4];
      // None between the camera and the fight.
      if (wildness(px, pz) < 0.55 || pz > 17 || hash(n + 0.75) < 0.15) continue;
      const big = (1.3 + hash(n + 0.25) * 1.4) * (pz > 0 ? 0.62 : 1); // those in front look large enough as it is
      all.push(new THREE.Matrix4().compose(at.set(px, height(px, pz) + big * 0.35, pz), turn.setFromEuler(new THREE.Euler(0, n * 1.7, 0)), size.setScalar(big)));
      const evil = px > (hash(n + 0.6) - 0.5) * 14;
      evils.push(evil);
      tints.push(new THREE.Color(evil ? 0xb0a0c0 : 0x98b898).multiplyScalar(0.8 + hash(n + 0.1) * 0.45));
    }
  }
  const group = new THREE.Group();
  for (const side of [false, true]) {
    const some = all.map((_, i) => i).filter((i) => evils[i] === side);
    const mesh = new THREE.InstancedMesh(wrap(crown(side ? 5 : 2), 2.4), LAND.leaves[+side], some.length);
    some.forEach((k, i) => { mesh.setMatrixAt(i, all[k]); mesh.setColorAt(i, tints[k]); });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
