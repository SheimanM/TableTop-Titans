// What is left where Pim's bottle breaks: a puddle of small flames that go out one by one.
import * as THREE from 'three';
import { hues, pick, Swarm } from './swarm';

const LOW = hues(0xffb42a, 0xff8a1a, 0xff6a12, 0xff9a20);
const TONGUE = hues(0xfff6c0, 0xffe070, 0xffd23a, 0xffb02a);
/** What flames cool down to on their way up. */
const COOLS = hues(0xe0380a, 0xc82808, 0xf05010);
const EMBER = hues(0xffe08a, 0xffb03a);
const GLASS = hues(0xc87a2a, 0xe0a050, 0xffe0a0, 0x9a5a1a);
/** How many places burn at first, and how long the fire takes to run out from the middle to the rim. */
const SPOTS = 150;
const SPREADS = 0.28;
const round = () => Math.random() * Math.PI * 2;

export class Puddle {
  readonly root = new THREE.Group();
  private flames = new Swarm(1000, false, new THREE.OctahedronGeometry(1, 0).scale(0.8, 2.1, 0.8));
  private wet: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Where it burns, how far out that is, and at which share of its time each of them goes out. */
  private spots: Array<{ x: number; z: number; out: number; ends: number }> = [];
  private age = 0;

  /** `unit` is the size of things compared to the board, for the studio. */
  constructor(private radius: number, private seconds: number, private unit = 1) {
    // Spilled, so its rim is uneven.
    const [a, b, c] = [round(), round(), round()];
    const rim = (t: number) => 0.86 + 0.07 * Math.sin(2 * t + a) + 0.05 * Math.sin(3 * t + b) + 0.04 * Math.sin(5 * t + c);
    const shape = new THREE.Shape(Array.from({ length: 40 }, (_, i) => { const t = (i / 40) * Math.PI * 2; return new THREE.Vector2(Math.cos(t) * rim(t) * radius, -Math.sin(t) * rim(t) * radius); }));
    this.wet = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a1206, transparent: true, opacity: 0, depthWrite: false }));
    this.wet.position.y = 0.14 * unit;
    this.wet.raycast = () => {};
    for (let i = 0; i < SPOTS; i++) {
      const [t, out] = [i * 2.39996, Math.sqrt((i + 0.5) / SPOTS)];
      const r = out * rim(t) * radius;
      // Few go out at first, and the last ones only at the very end.
      this.spots.push({ x: Math.cos(t) * r, z: Math.sin(t) * r, out, ends: 0.12 + 0.88 * Math.random() ** 0.85 });
    }
    this.root.add(this.wet, this.flames.mesh);
  }

  /** The bottle breaks: glass flies, and the fire splashes outwards. Call once the root is where it belongs. */
  splash() {
    this.root.updateWorldMatrix(true, false);
    const { x, y, z } = this.root.getWorldPosition(new THREE.Vector3());
    const { radius, unit } = this;
    for (let i = 0; i < 70; i++) {
      const [a, out, up] = [round(), radius * (0.35 + 0.6 * Math.random()), (0.8 + 1.8 * Math.random()) * unit];
      this.flames.send((k, at) => at.set(x + Math.cos(a) * out * k, y + 0.3 * unit + 4 * up * k * (1 - k), z + Math.sin(a) * out * k), 0.3 + 0.2 * Math.random(), (0.12 + 0.12 * Math.random()) * unit, pick(TONGUE), pick(COOLS));
    }
    for (let i = 0; i < 26; i++) {
      const [a, out, up] = [round(), radius * (0.2 + 0.6 * Math.random()), (1 + 2 * Math.random()) * unit];
      this.flames.send((k, at) => at.set(x + Math.cos(a) * out * k, y + 0.3 * unit + 4 * up * k * (1 - k), z + Math.sin(a) * out * k), 0.45 + 0.25 * Math.random(), (0.09 + 0.07 * Math.random()) * unit, pick(GLASS));
    }
  }

  move(dt: number) {
    this.age += dt;
    const { unit } = this;
    const k = this.age / this.seconds;
    this.wet.material.opacity = 0.5 * Math.min(1, this.age / 0.2) * Math.max(0, 1 - k) ** 0.6;
    this.wet.scale.setScalar(Math.min(1, 0.25 + (0.75 * this.age) / SPREADS));
    const burning = this.spots.filter((s) => s.ends > k && this.age > s.out * SPREADS);
    if (burning.length) {
      this.root.updateWorldMatrix(true, false);
      const { x, y, z } = this.root.getWorldPosition(new THREE.Vector3());
      const off = () => (Math.random() - 0.5) * 0.7 * unit;
      const send = (what: string, each: number, high: () => number, life: number, big: () => number, colors: THREE.Color[], cools?: THREE.Color[]) => {
        for (let n = this.flames.take(what, each * burning.length, dt); n > 0; n--) {
          const s = pick(burning);
          const [px, pz, up, sway, beat] = [x + s.x + off(), z + s.z + off(), high() * unit, off() * 0.4, round()];
          this.flames.send((t, at) => at.set(px + sway * t + Math.sin(beat + t * 7) * 0.07 * unit, y + 0.16 * unit + up * t, pz + Math.cos(beat + t * 6) * 0.07 * unit), life * (0.75 + 0.5 * Math.random()), big() * unit, pick(colors), cools && pick(cools));
        }
      };
      send('low', 4.6, () => 0.15, 0.6, () => 0.13 + 0.09 * Math.random(), LOW, COOLS);
      send('tongue', 3.8, () => 0.8 + 1.3 * Math.random(), 0.55, () => 0.1 + 0.1 * Math.random(), TONGUE, COOLS);
      send('ember', 0.16, () => 2 + 1.6 * Math.random(), 1, () => 0.06 + 0.04 * Math.random(), EMBER);
    }
    this.flames.move(dt);
  }

  dispose() { this.wet.geometry.dispose(); this.wet.material.dispose(); this.flames.dispose(); }
}
