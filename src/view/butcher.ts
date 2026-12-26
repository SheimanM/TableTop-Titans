// Hookmaw: a mouth across his belly that breathes, licks its lips, drools, bites and pours out poison, and a hook that leaves the hand on a chain.
import * as THREE from 'three';
import { cutOut, type Blood } from './brawler';
import { Drip, jitter, type Fire } from './fire';
import { mat } from './models';
import { hues, pick, sendFirst, Swarm } from './swarm';

const { clamp, smoothstep } = THREE.MathUtils;

/** A place in his model's file, where z points up, as three.js sees it. */
const spotOf = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
/** From hookmaw.py: the middle of the mouth, half its height, and half its width when it stands a little open. */
const [MIDDLE, HALF, WIDE] = [1.045, 0.34, 0.185];
/** The joints of the tongue as modeled, from the root to the tip that hangs out over the lower lip. */
const TONGUE = [[0, -0.13, 0.96], [0, -0.21, 0.945], [0, -0.29, 0.905], [0, -0.365, 0.84], [0, -0.415, 0.765], [0.008, -0.435, 0.685], [0.016, -0.432, 0.605], [0.018, -0.42, 0.53]].map(([x, y, z]) => spotOf(x, y, z));
const LAST = TONGUE.length - 1;
/** How far the lips swing on their hinges when the mouth is wide open, and when it snaps shut. */
const [OPENS, SHUTS] = [0.36, 0.26];
/** Seconds into Savor at which the tongue starts and ends its round, and how long the lick takes in all. */
const [LICKS, LICKED] = [0.15, 1.35];
/** Seconds into Feast at which he bites. The same as in wardens.ts. */
const BITES = [0.36, 0.72, 1.08, 1.44];
/** Seconds a bite needs to open up, and to let go again. */
/** How long he chews, and how fast: four bites. */
const CHEWS = 1.7;
const CHEWING = (Math.PI * 8) / CHEWS;
const [GAPES, LETS] = [0.2, 0.1];

const POISON = hues(0xe6ffb0, 0xb8ff70, 0x8ae050, 0x5cc040, 0x3a9440);
const FUMES = hues(0x7ab83a, 0x5a9a34, 0x9acc4a);
export const SPIT = { wet: 0xe4f0d2, lands: 0xc2d4b4, dries: 0x9aac8c };

const [spot, way, out, side, tip, bend] = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
const turned = new THREE.Quaternion();
const path = TONGUE.map(() => new THREE.Vector3());

export class Butcher {
  /** The hook is out on its chain, so the hand holds nothing. */
  out = false;
  /** He has to pull in what he threw. */
  hauls = false;
  /** Seconds that poison goes on pouring out. */
  spill = 0;
  down = false;
  /** Seconds left of a belch. */
  private belch = 0;
  /** How far the mouth gapes as he ends, if something else than usual. */
  gapes: number | null = null;
  /** Seconds left of swallowing someone whole. */
  gulps = 0;
  /** Seconds left of chewing what he has swallowed. */
  chews = 0;
  private spell: string | null = null;
  private since = 99;
  private age = Math.random() * 9;
  private open = 0;
  private lick = 0;
  private inside = 1;
  private drools = false;
  private bitten = 0;
  private poison = new Swarm(520);
  private fumes = new Swarm(70, false, new THREE.IcosahedronGeometry(1, 1), 0.26);
  private drip = new Drip();
  private spine: THREE.Object3D;
  private chain: THREE.Object3D;
  private lips: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; way: number }>;
  private tongue: Array<{ bone: THREE.Object3D; at: THREE.Vector3; rest: THREE.Quaternion; along: THREE.Vector3 }>;
  /** From places in his model to places on the spine, and the turn that goes with it. */
  private home = new THREE.Matrix4();
  private homeTurn = new THREE.Quaternion();
  /** Which way up is, on the spine. */
  private up: THREE.Vector3;
  /** Turns the hook from how it hangs to how it flies. */
  private flies = new THREE.Quaternion();
  private feet: Array<{ bone: THREE.Object3D; lifted: boolean }>;

  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, private paint: THREE.Material) {
    const bone = (n: string) => body.getObjectByName(n)!;
    body.updateWorldMatrix(true, true);
    this.spine = bone('spine');
    this.chain = bone('chain');
    const whole = new THREE.Matrix4().copy(body.matrixWorld).invert();
    this.home.multiplyMatrices(whole, this.spine.matrixWorld).invert();
    this.home.decompose(spot, this.homeTurn, way);
    this.up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.homeTurn);
    this.lips = [['lipl', 1], ['lipr', -1]].map(([n, k]) => ({ bone: bone(n as string), rest: bone(n as string).quaternion.clone(), way: k as number }));
    const places = TONGUE.map((p) => p.clone().applyMatrix4(this.home));
    this.tongue = places.map((at, i) => ({ bone: bone(`t${i}`), at, rest: bone(`t${i}`).quaternion.clone(), along: along(places, i, new THREE.Vector3()) }));
    new THREE.Matrix4().multiplyMatrices(whole, bone('hook').matrixWorld).decompose(spot, turned, way);
    this.flies.setFromAxisAngle(spot.set(1, 0, 0), -Math.PI / 2).premultiply(DOWNWARD).multiply(turned);
    this.feet = ['footl', 'footr'].map((n) => ({ bone: bone(n), lifted: false }));
    body.add(this.poison.mesh, this.fumes.mesh);
  }

  cast(slot: string) { this.spell = slot; this.since = 0; this.bitten = 0; }

  calm() {
    this.out = this.hauls = this.drools = this.down = false;
    this.spell = null;
    this.spill = this.open = this.lick = this.belch = 0;
    this.gapes = null;
    this.gulps = this.chews = 0;
    this.inside = 1;
    this.poison.clear();
    this.fumes.clear();
  }

  /** How far open the mouth should be, from below -1 when his lips meet to 1. */
  private gape(): number {
    if (this.down) return this.gapes ?? 0.55;
    if (this.spell === 'r' && this.since < BITES[BITES.length - 1] + 0.3) {
      let k = 0;
      for (const at of BITES) {
        const t = this.since - at;
        if (t < 0 && t > -GAPES) k = Math.max(k, smoothstep(t, -GAPES, -0.06) - smoothstep(t, -0.06, 0) * 2);
        else if (t >= 0 && t < LETS) k = -1 + t / LETS;
        if (t > -GAPES && t < LETS) return clamp(k, -1, 1);
      }
      return 0.6;
    }
    if (this.gulps > 0.12) return 1.1;
    if (this.gulps > 0) return -1;
    // Slow, with a hard bite each time, and his cheeks full.
    if (this.chews > 0) return -0.95 + 1.35 * Math.max(0, Math.sin((CHEWS - this.chews) * CHEWING)) ** 1.4;
    if (this.licking()) return 0.3;
    if (this.spill > 0) return 0.9 + 0.12 * Math.sin(this.age * 6.6) + jitter(0.03);
    if (this.drools) return 0.42 + 0.1 * Math.sin(this.age * 3);
    if (this.belch > 0) return 0.5 + 0.35 * Math.sin(this.belch * 40);
    // Otherwise all but shut, and it only stirs as he breathes.
    return -1.4 + 0.1 * Math.sin(this.age * 1.9);
  }
  /** The spit shows that the healing is still at work. */
  get drooling() { return this.drools || this.licking(); }
  private licking() { return this.spell === 'e' && this.since < LICKED + 0.15; }

  /** Call each frame after the moves. They never touch the lips and the tongue. */
  move(dt: number, down = false) {
    this.down = down;
    this.age += dt;
    this.since += dt;
    const full = this.gulps > 0;
    this.gulps = Math.max(0, this.gulps - dt);
    if (full && !this.gulps) this.chews = CHEWS;
    this.chews = down ? 0 : Math.max(0, this.chews - dt);
    if (down) this.spill = 0;
    this.spill = Math.max(0, this.spill - dt);
    this.belch = Math.max(0, this.belch - dt);
    const bites = this.spell === 'r' && this.since < BITES[BITES.length - 1] + 0.3 && !down;
    this.open += (this.gape() - this.open) * (bites ? Math.min(1, dt * 60) : 1 - Math.exp(-dt * 11));
    this.lick = clamp(this.lick + (this.licking() && this.since > 0.04 && !down ? dt : -dt) / 0.16, 0, 1);
    // The tongue only comes out when a spell or his death opens the mouth.
    const tongue = !bites && this.gulps <= 0 && this.chews <= 0 && (this.licking() || this.spill > 0 || this.drools || down);
    this.inside = clamp(this.inside + (tongue ? -dt : dt) / 0.12, 0, 1);
    for (const { bone, rest, way: k } of this.lips) bone.quaternion.setFromAxisAngle(this.up, k * this.open * (this.open > 0 ? OPENS : SHUTS)).multiply(rest);
    this.curl();
    this.chain.scale.setScalar(this.out ? 0.001 : 1);
    this.pour(dt);
  }

  private curl() {
    const swing = this.spill > 0 ? 0.075 : this.drools ? 0.05 : 0.03;
    const wag = Math.sin(this.age * (this.spill > 0 ? 7 : 2.1));
    // Once round the lips, starting and ending at the bottom.
    const round = smoothstep(this.since, LICKS, LICKED) * Math.PI * 2.1;
    const [x, z] = [-Math.sin(round), -Math.cos(round)];
    tip.copy(spotOf(x * (WIDE + 0.085 + this.open * 0.2), -(0.5 - 0.12 * z * z), MIDDLE + z * (HALF + 0.05)));
    bend.copy(spotOf(x * 0.05, -0.56, MIDDLE + z * 0.12));
    TONGUE.forEach((rest, i) => {
      const t = i / LAST;
      const p = path[i].copy(rest);
      p.x += swing * wag * t * t;
      p.z += (this.spill > 0 ? 0.05 : 0.015) * Math.sin(this.age * 3.1 - t * 2) * t;
      if (this.down) p.x += 0.14 * t * t;
      if (this.lick > 0) {
        const near = 1 - t;
        spot.copy(TONGUE[0]).multiplyScalar(near * near).addScaledVector(bend, 2 * near * t).addScaledVector(tip, t * t);
        p.lerp(spot, smoothstep(this.lick, 0, 1));
      }
      // Drawn back behind the teeth while they are closed or about to bite.
      if (this.inside > 0) p.lerp(spot.copy(spotOf(0.05 * Math.sin(t * 5), -0.13 - 0.12 * t, 0.96 + 0.06 * Math.sin(t * 3))), smoothstep(this.inside, 0, 1));
      p.applyMatrix4(this.home);
    });
    this.tongue.forEach(({ bone, rest, along: was }, i) => {
      bone.position.copy(path[i]);
      bone.quaternion.setFromUnitVectors(was, along(path, i, way)).multiply(rest);
    });
  }

  /** A place in his model on the board. */
  private place(x: number, y: number, z: number, to = new THREE.Vector3()) { return this.spine.localToWorld(to.copy(spotOf(x, y, z)).applyMatrix4(this.home)); }
  private get big() { return this.body.getWorldScale(size).x; }

  /** What he ate does not agree with him: one green cloud that rolls out ahead and hangs there. */
  burp() {
    this.belch = 0.34;
    const s = this.big;
    const from = this.place(0, -0.3, MIDDLE, new THREE.Vector3());
    const ahead = this.place(0, -0.9, MIDDLE, new THREE.Vector3()).sub(from).setY(0).normalize();
    for (let i = 0; i < 130; i++) {
      const cloud = i < 46;
      const [a, r, far, up, wait] = [Math.random() * Math.PI * 2, 0.34 * Math.sqrt(Math.random()) * s, (0.35 + 0.6 * Math.random()) * s, (0.05 + 0.35 * Math.random()) * s, 0.16 * Math.random()];
      (cloud ? this.fumes : this.poison).send((k, to) => {
        const t = Math.max(0, k - wait);
        const o = 1 - (1 - t) ** 3;
        to.copy(from).addScaledVector(ahead, far * o);
        to.x += Math.cos(a) * r * o * -ahead.z; to.z += Math.cos(a) * r * o * ahead.x; to.y += Math.sin(a) * r * o * 0.8 + up * t * t;
      }, cloud ? 0.9 + 0.7 * Math.random() : 0.4 + 0.5 * Math.random(), (cloud ? 0.06 + 0.07 * Math.random() : 0.01 + 0.014 * Math.random()) * s, pick(cloud ? FUMES : POISON));
    }
  }

  /** Poison that wells up in the belly, falls out over the lower lip and spreads along the ground. */
  private pour(dt: number) {
    if (this.spill > 0 && this.open > 0.4) {
      const s = this.big;
      this.place(0, -0.2, MIDDLE, spot);
      this.place(0, -0.7, MIDDLE - 0.02, out).sub(spot).normalize();
      side.set(out.z, 0, -out.x).normalize();
      const floor = 0.03 * s;
      const send = (swarm: Swarm, life: number, wide: number, color: THREE.Color, push: number) => {
        const from = this.place(jitter(0.13), -0.3, MIDDLE + jitter(0.24));
        const go = new THREE.Vector3().copy(out).multiplyScalar(s * push * (0.6 + Math.random() * 0.7)).addScaledVector(side, jitter(0.8) * s * push);
        go.y = s * (0.1 + jitter(0.3));
        const slows = 1.2 + Math.random();
        swarm.send((k, to) => {
          const t = k * life;
          const far = (1 - Math.exp(-slows * t)) / slows;
          to.copy(from).addScaledVector(go, far);
          to.y = Math.max(floor * (1 + k * 3), from.y + go.y * t - 1.5 * s * t * t);
        }, life, wide * s, color);
      };
      // It comes in gushes, with each heave of his body.
      const gush = 0.7 + 0.6 * Math.max(0, Math.sin(this.age * 6.6));
      for (let n = this.poison.take('pour', 300 * gush, dt); n > 0; n--) send(this.poison, 1 + Math.random() * 0.5, 0.013 + Math.random() * 0.02, pick(POISON), 0.95);
      for (let n = this.fumes.take('fumes', 34 * gush, dt); n > 0; n--) send(this.fumes, 1.1 + Math.random() * 0.5, 0.075 + Math.random() * 0.06, pick(FUMES), 0.8);
    }
    this.poison.move(dt);
    this.fumes.move(dt);
  }

  /** What drops off him: spit while he savors, blood when he bites. `drools` is whether the spell is still at work. */
  drops(dt: number, blood: Blood, drools: boolean) {
    this.drools = drools;
    const s = this.big;
    if (drools || this.licking()) {
      for (let n = this.drip.take(this.licking() ? 26 : 52, dt); n > 0; n--) {
        const k = Math.random();
        // Off the tip of the tongue, off the lower lip, and some that is flung about by the lick.
        if (k < 0.45) this.tongue[LAST].bone.getWorldPosition(spot);
        else { const x = jitter(0.12); this.place(x, -0.43, MIDDLE - HALF * Math.sqrt(1 - (x / WIDE) ** 2) - 0.01, spot); }
        blood.drip(spot, jitter(0.04) * s, -0.05 * s, jitter(0.04) * s, (0.018 + 0.016 * Math.random()) * s, SPIT);
      }
    }
    // Crumbs and spit fly with each bite.
    if (this.chews > 0 && Math.sin((CHEWS - this.chews) * CHEWING) < -0.2) for (let n = this.drip.take(70, dt); n > 0; n--) {
      this.place(jitter(0.12), -0.44, MIDDLE - 0.1 + jitter(0.12), spot);
      blood.drip(spot, jitter(0.35) * s, 0.25 * s * Math.random(), jitter(0.35) * s, (0.012 + 0.014 * Math.random()) * s, n % 3 ? SPIT : undefined);
    }
    if (this.spell !== 'r') return;
    while (this.bitten < BITES.length && this.since >= BITES[this.bitten]) {
      this.bitten++;
      this.place(0, -0.2, MIDDLE, spot);
      this.place(0, -0.75, MIDDLE, out).sub(spot).normalize();
      for (let i = 0; i < 34; i++) {
        this.place(jitter(0.1), -0.5, MIDDLE + jitter(0.28), spot);
        const v = (0.3 + Math.random() * 0.9) * s;
        blood.drip(spot, (out.x * 0.5 + jitter(0.8)) * v, (0.4 + Math.random() * 1.1) * s, (out.z * 0.5 + jitter(0.8)) * v, 0.021 * s);
      }
    }
  }

  /** Dust from under his feet as his weight comes down on them. */
  tread(fire: Fire, moving: boolean) {
    const s = this.big;
    for (const f of this.feet) {
      f.bone.getWorldPosition(spot);
      const high = (spot.y - this.body.getWorldPosition(way).y) / s;
      if (high > 0.17) f.lifted = true;
      else if (f.lifted && high < 0.125) {
        f.lifted = false;
        if (moving) for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2;
          fire.toss(spot.x + Math.cos(a) * 0.6, 0.3, spot.z + Math.sin(a) * 0.6, Math.cos(a) * 3.4, 1 + Math.random(), Math.sin(a) * 3.4, { size: 0.36, life: 0.45, ramp: 'dust', lift: 0.5 });
        }
      }
    }
  }

  /** The fist that holds the chain. */
  hand(to = new THREE.Vector3()) { return this.chain.getWorldPosition(to); }

  /** The hook, to be thrown: it hangs on the chain by the middle of this and points along +z. Shape and paint belong to him, so don't dispose of them. */
  loose(): THREE.Group {
    const root = new THREE.Group();
    const m = new THREE.Mesh(cutOut(this.skin, 'hook').shape, this.paint);
    m.quaternion.copy(this.flies);
    m.scale.setScalar(this.big);
    m.castShadow = true;
    m.userData.kept = true;
    root.add(m);
    return root;
  }

  dispose() { this.poison.dispose(); this.fumes.dispose(); }
}
const size = new THREE.Vector3();

/** Which way a row of places runs at one of them. */
function along(places: THREE.Vector3[], i: number, to: THREE.Vector3) {
  return to.copy(places[Math.min(i + 1, places.length - 1)]).sub(places[Math.max(i - 1, 0)]).normalize();
}

/** Rolls the hook over in flight, so that its point is at the bottom. */
const DOWNWARD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
/** The most links in one chain. */
const MOST = 120;
const LINK = new THREE.TorusGeometry(0.027, 0.0095, 5, 8).scale(1, 1.55, 1);
const [pose, wide] = [new THREE.Matrix4(), new THREE.Vector3()];
const [a, b, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const UP = new THREE.Vector3(0, 1, 0);
const roll = new THREE.Quaternion();

/** A chain between two places on the board. `big` is the size of the one who holds it. */
export class Links {
  readonly mesh = new THREE.InstancedMesh(LINK, mat(0x77706a), MOST);
  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.userData.kept = true;
    this.mesh.count = 0;
  }
  /** `sag` is how far it hangs down in the middle. */
  lay(from: THREE.Vector3, to: THREE.Vector3, sag: number, big: number) {
    const far = from.distanceTo(to);
    const n = Math.min(MOST, Math.max(1, Math.ceil(far / (0.062 * big))));
    const on = (t: number, p: THREE.Vector3) => { p.lerpVectors(from, to, t); p.y = Math.max(0.15, p.y - sag * 4 * t * (1 - t)); return p; };
    // A very long chain is drawn with longer links rather than with gaps.
    const long = Math.max(1, far / n / (0.062 * big));
    for (let i = 0; i < n; i++) {
      on(i / n, a);
      on((i + 1) / n, b);
      turned.setFromUnitVectors(UP, dir.subVectors(b, a).normalize());
      if (i % 2) turned.multiply(roll.setFromAxisAngle(UP, Math.PI / 2));
      this.mesh.setMatrixAt(i, pose.compose(a.lerp(b, 0.5), turned, wide.set(big, big * long, big)));
    }
    this.mesh.count = n;
    sendFirst(this.mesh.instanceMatrix, n * 16);
  }
}

/** Moves the hook of someone through a whole throw or a bite. Its root has places on the board. */
export class Cast {
  readonly root = new THREE.Group();
  readonly hook: THREE.Group;
  private links = new Links();
  constructor(private by: Butcher, private big: number) {
    this.hook = by.loose();
    this.root.add(this.hook, this.links.mesh);
    by.out = true;
  }
  /** Puts the hook somewhere, pointing away from the hand, with the chain behind it. */
  at(place: THREE.Vector3, sag: number) {
    this.by.hand(tip);
    this.hook.position.copy(place);
    way.subVectors(place, tip);
    const flat = Math.hypot(way.x, way.z);
    if (flat > 0.05) this.hook.rotation.set(-Math.atan2(way.y, flat) * 0.6, Math.atan2(way.x, way.z), 0, 'YXZ');
    this.links.lay(tip, place, sag, this.big);
  }
  /** Back in the fist. */
  done() { this.by.out = false; }
}
