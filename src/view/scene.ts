// Draws the game state. It reads the state and never changes it.

import * as THREE from 'three';
import { BUFFS, BUILDINGS, HERO, METEOR, OGRE, RECALL_SECONDS, SPELLS, type BuffKind, type BuildingKind } from '../sim/balance';
import { FOUNTAINS, HALF, NODES, TOWER_SPOTS, towerSpot, type Point, type Team } from '../sim/map';
import { buildingById, isAlive, maxHpOf, placementProblem, statsOf, unitById, type GameEvent, type GameState, type Unit } from '../sim/game';
import { RES_COLOR, buildingModel, fountainModel, mat, nodeModel, unitModel, type BuildingModel, type UnitModel } from './models';
import type { TeamSight } from './sight';
import type { Terrain } from './terrain';

export type Pick = { kind: 'unit'; id: number } | { kind: 'building'; id: number } | { kind: 'node'; id: number } | { kind: 'ground'; x: number; z: number };

const TILT = 0.98; // radians above the horizon
interface Drawn extends UnitModel { from: Point; to: Point; swing: number; flash: number; aura: THREE.Mesh | null; beam: THREE.Mesh | null; seen: boolean }
interface Shot { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; age: number; life: number }
interface Puff { mesh: THREE.Mesh; age: number }
/** A short spell effect. `show` is given how far along it is, 0 to 1. */
interface Flash { root: THREE.Object3D; paint: THREE.MeshBasicMaterial; age: number; life: number; show(t: number): void }
interface Falling { ring: THREE.Mesh; fill: THREE.Mesh; rock: THREE.Mesh; left: number }

const SHOT = new THREE.IcosahedronGeometry(1, 1);
const ARROW = new THREE.MeshBasicMaterial({ color: 0xf3e3b8 });
const METEOR_ROCK = new THREE.MeshBasicMaterial({ color: 0xff8a3a });
const glass = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const BOLT = new THREE.MeshBasicMaterial({ color: 0xffd45a });

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 500);
  /** The point on the ground the camera looks at. */
  readonly focus: Point = { x: 0, z: 0 };
  zoom = 62;
  private scene = new THREE.Scene();
  private sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
  private units = new Map<number, Drawn>();
  private nodes = NODES.map((n) => nodeModel(n));
  private marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private markerAge = 9;
  private hover: THREE.Mesh;
  private chosen: THREE.Mesh;
  private buildings = new Map<number, BuildingModel>();
  private ghost: { kind: BuildingKind; root: THREE.Group; paint: THREE.MeshBasicMaterial } | null = null;
  private shots: Shot[] = [];
  private puffs: Puff[] = [];
  private flashes: Flash[] = [];
  private falling = new Map<number, Falling>();
  private pools = (['good', 'evil'] as const).map((t) => ({ ...fountainModel(t), at: FOUNTAINS[t] }));
  private spots: THREE.Mesh[] = [];
  private me = 0;
  private team: Team = 'good';
  private ray = new THREE.Raycaster();

  constructor(canvas: HTMLCanvasElement, terrain: Terrain, private sight: TeamSight) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    const s = this.scene;
    s.background = new THREE.Color(0x1b1512);
    s.add(new THREE.HemisphereLight(0xdfeaff, 0x5a4a3c, 1.7), this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;

    s.add(terrain.group);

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
    });

    for (const p of this.pools) {
      p.root.position.set(p.at.x, 0, p.at.z);
      s.add(p.root);
    }
    // Rings over the free stone circles, shown while a tower is being placed.
    for (const p of TOWER_SPOTS) {
      const m = new THREE.Mesh(new THREE.RingGeometry(p.radius - 0.7, p.radius, 48).rotateX(-Math.PI / 2), glass(0x6dff8a, 0.85));
      m.position.set(p.x, 0.12, p.z);
      m.visible = false;
      this.spots.push(m);
      s.add(m);
    }

    const ring = (inner: number, color: number) => new THREE.Mesh(
      new THREE.RingGeometry(inner, 1, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.marker = ring(0.72, 0xffffff);
    this.hover = ring(0.86, 0xffffff);
    this.chosen = ring(0.92, 0xffffff);
    this.marker.visible = this.hover.visible = this.chosen.visible = false;
    s.add(this.marker, this.hover, this.chosen);
    this.resize();
  }

  /** Clear the board for a match seen by this player. */
  play(me: number, team: Team) {
    this.me = me;
    this.team = team;
    this.focus.x = FOUNTAINS[team].x;
    this.focus.z = FOUNTAINS[team].z;
    this.showGhost(null);
    for (const d of this.units.values()) this.scene.remove(d.root);
    for (const m of this.buildings.values()) this.scene.remove(m.root);
    for (const f of this.falling.values()) this.scene.remove(f.ring, f.fill, f.rock);
    this.units.clear();
    this.buildings.clear();
    this.falling.clear();
  }

  resize() {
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
        d = { ...unitModel(u), from: { x: u.x, z: u.z }, to: { x: u.x, z: u.z }, swing: 9, flash: 0, aura: null, beam: null, seen: false };
        if (u.kind === 'hero') this.addAura(u, d);
        if (u.team !== this.team) d.root.userData.pick = { kind: 'unit', id: u.id } satisfies Pick;
        this.units.set(u.id, d);
        this.scene.add(d.root);
      }
      const visible = this.sight.sees(u);
      // Returning to life at base, or coming out of the fog.
      const jumped = Math.hypot(u.x - d.to.x, u.z - d.to.z) > 8 || (visible && !d.seen);
      d.seen = visible;
      d.from = jumped ? { x: u.x, z: u.z } : d.to;
      d.to = { x: u.x, z: u.z };
    }
    for (const [id, d] of this.units) {
      if (seen.has(id)) continue;
      this.scene.remove(d.root);
      this.units.delete(id);
    }
    for (const b of this.sight.known.values()) {
      if (this.buildings.has(b.id)) continue;
      const m = buildingModel(b.kind, b.team);
      m.root.position.set(b.x, 0, b.z);
      m.root.userData.pick = { kind: 'building', id: b.id } satisfies Pick;
      this.buildings.set(b.id, m);
      this.scene.add(m.root);
    }
    for (const [id, m] of this.buildings) {
      if (this.sight.known.has(id)) continue;
      this.scene.remove(m.root);
      this.buildings.delete(id);
    }
    for (const e of state.events) {
      if ('x' in e && !this.sight.seesAt(e)) continue;
      if (e.type === 'death') this.puff(e, e.kind in BUILDINGS ? 5 : e.kind === 'hero' ? 2.4 : 1.1);
      if (e.type === 'cast') this.showCast(state, e);
      if (e.type === 'meteor') this.burst(e, METEOR.radius);
      const hero = 'player' in e ? this.units.get(state.players[e.player].heroId) : undefined;
      if (e.type === 'level' && hero?.seen) this.pillar(this.position(state.players[e.player].heroId), 0xffe27a);
      if (e.type === 'recalled' && hero?.seen) this.pillar(unitById(state, state.players[e.player].heroId)!, 0x7fe6ff);
      if (e.type !== 'hit') continue;
      const by = this.units.get(e.by);
      if (by) by.swing = 0;
      const hurt = this.units.get(e.target);
      if (hurt) hurt.flash = 1;
      if (e.ranged && (hurt?.seen ?? this.sight.known.has(e.target))) this.shoot(e.by, e.target);
    }
    for (const m of state.meteors) {
      let f = this.falling.get(m.id);
      if (!f) this.falling.set(m.id, (f = this.addMeteor(m)));
      f.left = m.left;
      f.ring.visible = f.fill.visible = f.rock.visible = this.sight.seesAt(m);
    }
    for (const [id, f] of this.falling) {
      if (state.meteors.some((m) => m.id === id)) continue;
      this.scene.remove(f.ring, f.fill, f.rock);
      this.falling.delete(id);
    }
    this.sight.nodes.forEach((amount, i) => {
      this.nodes[i].full.visible = amount > 0;
      this.nodes[i].spent.visible = amount <= 0;
    });
  }

  /** A ring under each hero: white for yours, team color for others, and a glow in the color of a buff. */
  private addAura(u: Unit, d: Drawn) {
    const mine = u.owner === this.me;
    const color = mine ? 0xffffff : u.team === 'good' ? 0x6fa4ff : 0xff6a5a;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(mine ? 2.1 : 2.2, 2.5, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    ring.position.y = 0.07;
    d.aura = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false }),
    );
    d.aura.position.y = 0.05;
    d.aura.visible = false;
    d.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 1, 24, 1, true).translate(0, 0.5, 0), glass(0x7fe6ff, 0.35));
    d.beam.visible = false;
    d.root.add(ring, d.aura, d.beam);
  }

  /** The red circle on the ground and the meteor above it. */
  private addMeteor(at: Point): Falling {
    const ring = new THREE.Mesh(new THREE.RingGeometry(METEOR.radius - 0.35, METEOR.radius, 48).rotateX(-Math.PI / 2), glass(0xff3a2a, 0.95));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(METEOR.radius, 48).rotateX(-Math.PI / 2), glass(0xff3a2a, 0.35));
    const rock = new THREE.Mesh(SHOT, METEOR_ROCK);
    rock.scale.setScalar(1.8);
    ring.position.set(at.x, 0.13, at.z);
    fill.position.set(at.x, 0.11, at.z);
    rock.position.set(at.x, 60, at.z);
    this.scene.add(ring, fill, rock);
    return { ring, fill, rock, left: METEOR.delay };
  }

  private flash(root: THREE.Object3D, paint: THREE.MeshBasicMaterial, life: number, show: (t: number) => void) {
    show(0);
    this.flashes.push({ root, paint, age: 0, life, show });
    this.scene.add(root);
  }

  private burst(at: Point, size: number) {
    const paint = glass(0xffa040, 0.9);
    const mesh = new THREE.Mesh(SHOT, paint);
    mesh.position.set(at.x, 0.5, at.z);
    this.flash(mesh, paint, 0.45, (t) => {
      mesh.scale.set(size * (0.4 + 0.6 * t), size * 0.6 * (0.4 + 0.6 * t), size * (0.4 + 0.6 * t));
      paint.opacity = 0.85 * (1 - t);
    });
  }

  private pillar(at: Point | null, color: number) {
    if (!at) return;
    const paint = glass(color, 0.6);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 14, 24, 1, true), paint);
    mesh.position.set(at.x, 7, at.z);
    this.flash(mesh, paint, 0.9, (t) => {
      mesh.scale.set(1 + t * 0.5, 1, 1 + t * 0.5);
      paint.opacity = 0.6 * (1 - t);
    });
  }

  private showCast(state: GameState, e: Extract<GameEvent, { type: 'cast' }>) {
    const friendly = state.players[e.player].team === this.team;
    const caster = this.units.get(state.players[e.player].heroId);
    if (caster) caster.swing = 0;
    const paint = glass(friendly ? 0xcfe6ff : 0xffb09a, 0.8);
    const root = new THREE.Group();
    root.position.set(e.x, 1.6, e.z);
    root.rotation.y = e.facing; // +z points ahead
    const add = (geo: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(geo, paint);
      root.add(m);
      return m;
    };
    if (e.spell === 'cleave') {
      const arc = SPELLS.cleave.arc;
      const m = add(new THREE.RingGeometry(e.reach * 0.45, e.reach, 32, 1, -Math.PI / 2 - arc / 2, arc).rotateX(-Math.PI / 2));
      this.flash(root, paint, 0.3, (t) => {
        m.scale.setScalar(0.6 + 0.4 * Math.min(1, t * 2));
        paint.opacity = 0.8 * (1 - t);
      });
    } else if (e.spell === 'thrust') {
      const m = add(new THREE.ConeGeometry(SPELLS.thrust.width / 2, 1, 4).rotateX(Math.PI / 2).translate(0, 0, 0.5));
      this.flash(root, paint, 0.3, (t) => {
        m.scale.set(1, 0.4, e.reach * Math.min(1, 0.3 + t * 2.5));
        paint.opacity = 0.85 * (1 - t);
      });
    } else if (e.spell === 'dash') {
      const m = add(new THREE.PlaneGeometry(2.6, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5));
      this.flash(root, paint, 0.4, (t) => {
        m.scale.z = e.reach * Math.min(1, t * 2);
        paint.opacity = 0.5 * (1 - t);
      });
    } else {
      paint.color.setHex(0xff3a3a);
      root.position.set(e.to.x, 0, e.to.z);
      const blade = add(new THREE.ConeGeometry(1.3, 9, 4).rotateX(Math.PI));
      this.flash(root, paint, 0.55, (t) => {
        blade.position.y = 4.5 + 10 * Math.max(0, 1 - t * 3);
        paint.opacity = 0.9 * (1 - t);
      });
    }
  }

  private shoot(by: number, target: number) {
    const from = this.buildings.get(by);
    const archer = this.units.get(by);
    const to = this.units.get(target)?.root.position ?? this.buildings.get(target)?.root.position;
    const start = from?.root.position ?? archer?.root.position;
    if (!start || !to) return;
    const mesh = new THREE.Mesh(SHOT, from ? BOLT : ARROW);
    const shot = { mesh, from: start.clone().setY(from ? from.height * 0.75 : 1.4), to: to.clone().setY(1.3), age: 0, life: 0 };
    shot.life = Math.max(0.12, shot.from.distanceTo(shot.to) / 55);
    mesh.scale.setScalar(from ? 0.4 : 0.2);
    mesh.position.copy(shot.from);
    this.shots.push(shot);
    this.scene.add(mesh);
  }

  private puff(at: Point, size: number) {
    const mesh = new THREE.Mesh(SHOT, new THREE.MeshBasicMaterial({ color: 0xd8cbb4, transparent: true }));
    mesh.position.set(at.x, size * 0.6, at.z);
    mesh.userData.size = size;
    this.puffs.push({ mesh, age: 0 });
    this.scene.add(mesh);
  }

  private moveEffects(dt: number) {
    for (const f of this.falling.values()) {
      f.left = Math.max(0, f.left - dt);
      const t = 1 - f.left / METEOR.delay;
      f.fill.scale.setScalar(Math.max(0.05, t));
      f.rock.position.y = 1 + 60 * (1 - t);
    }
    this.flashes = this.flashes.filter((f) => {
      f.age += dt;
      f.show(Math.min(1, f.age / f.life));
      if (f.age < f.life) return true;
      this.scene.remove(f.root);
      f.paint.dispose();
      f.root.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry !== SHOT) o.geometry.dispose(); });
      return false;
    });
    for (const p of this.pools) (p.water.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.12 * Math.sin(performance.now() / 500);
    this.shots = this.shots.filter((s) => {
      s.age += dt;
      s.mesh.position.lerpVectors(s.from, s.to, Math.min(1, s.age / s.life));
      if (s.age < s.life) return true;
      this.scene.remove(s.mesh);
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
      this.scene.remove(this.ghost.root);
      this.ghost = null;
    }
    if (!kind) return;
    if (!this.ghost) {
      const m = buildingModel(kind, this.team);
      const paint = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
      m.bar.group.visible = false;
      m.body.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = paint; o.castShadow = false; } });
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
    // Towers snap to the middle of the circle under the pointer.
    const stand = at && kind === 'tower' ? towerSpot(at) ?? at : at;
    if (stand) this.ghost.root.position.set(stand.x, 0, stand.z);
    this.ghost.paint.color.setHex(fits ? 0x6dff8a : 0xff5a4a);
  }

  /** Light up the stone circles that can take a tower. */
  showSpots(state: GameState, on: boolean) {
    this.spots.forEach((m, i) => { m.visible = on && !placementProblem(state, this.team, 'tower', TOWER_SPOTS[i]); });
  }

  position(id: number): Point | null {
    const d = this.units.get(id) ?? this.buildings.get(id);
    return d ? { x: d.root.position.x, z: d.root.position.z } : null;
  }

  /** `blend` is how far we are between the last game step and the next, 0 to 1. */
  render(state: GameState, blend: number, dt: number, selected: number | null) {
    this.sight.fade(dt);
    for (const u of state.units) if (this.units.has(u.id)) this.poseUnit(u, this.units.get(u.id)!, state.tick + blend, blend, dt);
    for (let i = 0; i < NODES.length; i++) {
      // Nodes shrink a little as they run low.
      const share = this.sight.nodes[i] / NODES[i].amount;
      this.nodes[i].full.scale.setScalar(0.7 + 0.3 * share);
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
    this.moveEffects(dt);

    this.markerAge += dt;
    this.marker.visible = this.markerAge < 0.5;
    this.marker.scale.setScalar(1.6 * (1 - this.markerAge * 1.4) + 0.2);
    this.marker.material.opacity = 1 - this.markerAge * 2;
    this.aimCamera();
    this.renderer.render(this.scene, this.camera);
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
    // Snap to whole units so shadow edges don't shimmer while scrolling.
    this.sun.target.position.set(Math.round(x), 0, Math.round(z) - 4);
    this.sun.position.set(Math.round(x) - 45, 85, Math.round(z) + 26);
  }

  private poseUnit(u: Unit, d: Drawn, time: number, blend: number, dt: number) {
    const x = d.from.x + (d.to.x - d.from.x) * blend;
    const z = d.from.z + (d.to.z - d.from.z) * blend;
    d.root.position.set(x, 0, z);
    d.root.visible = isAlive(u) && d.seen;
    let turn = u.facing - d.figure.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    d.figure.rotation.y += turn * Math.min(1, dt * 14);

    const moving = Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) > 0.02;
    d.figure.position.y = moving ? Math.abs(Math.sin(time * 0.55 + u.id)) * 0.22 : 0;
    d.swing += dt;
    d.arm.rotation.x = u.working
      ? Math.sin(time * 0.45) * 0.7
      : d.swing < 0.35 ? Math.sin((d.swing / 0.35) * Math.PI) * 1.5 : 0;
    d.flash = Math.max(0, d.flash - dt * 6);
    d.figure.scale.setScalar((u.kind === 'hero' ? HERO.scale : u.kind === 'ogre' ? OGRE.scale : 1) * (1 + d.flash * 0.12));

    if (d.sack) {
      d.sack.visible = !!u.carry && u.carry.amount >= 1;
      if (u.carry) (d.sack.material as THREE.MeshStandardMaterial).color.setHex(RES_COLOR[u.carry.res]);
    }
    if (d.aura) {
      const buff = (Object.keys(u.buffs) as BuffKind[])[0];
      d.aura.visible = !!buff;
      if (buff) (d.aura.material as THREE.MeshBasicMaterial).color.setHex(BUFFS[buff].color);
    }
    if (d.beam) {
      d.beam.visible = u.recall > 0;
      d.beam.scale.y = 1 + 9 * (1 - u.recall / RECALL_SECONDS);
    }
    const share = u.hp / u.maxHp;
    d.bar.group.visible = u.kind === 'hero' || share < 1;
    d.bar.group.quaternion.copy(this.camera.quaternion);
    d.bar.set(share);
  }

  groundAt(clientX: number, clientY: number): Point | null {
    this.ray.setFromCamera(
      new THREE.Vector2((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2), this.camera);
    const at = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return at && { x: at.x, z: at.z };
  }

  pick(clientX: number, clientY: number): Pick | null {
    this.ray.setFromCamera(
      new THREE.Vector2((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2), this.camera);
    const things: THREE.Object3D[] = this.nodes.map((n) => n.root);
    for (const b of this.buildings.values()) things.push(b.body);
    for (const d of this.units.values()) if (d.root.userData.pick && d.root.visible) things.push(d.figure);
    for (const hit of this.ray.intersectObjects(things, true)) {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
        if (o.userData.pick) return o.userData.pick as Pick;
      }
    }
    const at = this.groundAt(clientX, clientY);
    if (!at) return null;
    // Be forgiving about clicks that land just beside an enemy.
    for (const [id, d] of this.units) {
      if (d.root.userData.pick && d.root.visible && Math.hypot(d.to.x - at.x, d.to.z - at.z) < 1.4) return { kind: 'unit', id };
    }
    return { kind: 'ground', x: at.x, z: at.z };
  }

  showHover(p: Pick | null, state: GameState) {
    const at = p?.kind === 'node' ? NODES[p.id] : p && p.kind !== 'ground' ? this.position(p.id) : null;
    this.hover.visible = !!at;
    if (!at || !p) return;
    if (p.kind === 'ground') return;
    const unit = p.kind === 'unit' ? unitById(state, p.id) : undefined;
    const building = p.kind === 'building' ? buildingById(state, p.id) : undefined;
    const friendly = building?.team === this.team;
    const size = p.kind === 'node' ? NODES[p.id].radius + 1 : building ? BUILDINGS[building.kind].radius + 1.2 : unit ? statsOf(unit).radius + 0.7 : 1.3;
    this.hover.position.set(at.x, 0.08, at.z);
    this.hover.scale.setScalar(size);
    (this.hover.material as THREE.MeshBasicMaterial).color.setHex(
      p.kind === 'node' ? RES_COLOR[NODES[p.id].res] : friendly ? 0x8dff9a : 0xff5a4a);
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
