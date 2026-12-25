// Brannoc: sweeping cuts, a stab of light, the shove of a shield, the phantom sword that rises under his victim, and the burst of stars when it ends them.
import * as THREE from 'three';
import { cutOut, slash } from './brawler';
import { hues, pick, Swarm } from './swarm';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
/** The colors of the night sky, from its stars to its depths. */
const SKY = hues(0xffffff, 0xd8f4ff, 0x7fe0ff, 0x4a8cff, 0x7a4bff, 0xc85cff, 0xff6fd0, 0xffd98a);
const DEEP = hues(0x4a8cff, 0x7a4bff, 0xc85cff, 0xff6fd0, 0x7fe0ff);

const spot = new THREE.Vector3();
const way = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const round = () => Math.random() * Math.PI * 2;
const near = (n: number) => (Math.random() - 0.5) * 2 * n;

/** A short piece of show. `move` is given how long it has been going on and how long ago the last call was. */
export interface Act { root: THREE.Object3D; life: number; move(age: number, dt: number): void }

/** Light in one color. It isn't added to what is behind it, because on pale sand that would leave only white. */
const light = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, forceSinglePass: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

/** A shaft of light that thins out on its way up. */
function shaft(top: number, foot: number, high: number, color: number) {
  const geo = new THREE.CylinderGeometry(top, foot, high, 24, 6, true).translate(0, high / 2, 0);
  const { position } = geo.attributes;
  const c = new THREE.Color(color);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: position.count }, (_, i) => [c.r, c.g, c.b, (1 - position.getY(i) / high) ** 1.5]).flat(), 4));
  const paint = light(0xffffff);
  paint.vertexColors = true;
  return new THREE.Mesh(geo, paint);
}

// ---------------------------------------------------------------- a body made of the night sky

/** What the universe looks like in a shader: clouds at `p`, and stars that twinkle around `at`. */
const NOISE = /* glsl */ `
      float hashC(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noiseC(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hashC(i), hashC(i + vec3(1, 0, 0)), f.x), mix(hashC(i + vec3(0, 1, 0)), hashC(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hashC(i + vec3(0, 0, 1)), hashC(i + vec3(1, 0, 1)), f.x), mix(hashC(i + vec3(0, 1, 1)), hashC(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      vec3 universe(vec3 p, vec3 at, float time) {
        float a = noiseC(p) * 0.6 + noiseC(p * 2.3 + 4.0) * 0.4, b = noiseC(p * 1.4 + 9.0);
        vec3 c = mix(vec3(0.02, 0.01, 0.11), vec3(0.1, 0.14, 0.75), smoothstep(0.25, 0.6, a));
        c = mix(c, vec3(0.62, 0.12, 0.9), smoothstep(0.45, 0.75, b));
        c = mix(c, vec3(1.0, 0.3, 0.72), smoothstep(0.62, 0.8, a * 0.7 + b * 0.4));
        vec3 grid = at * 3.2; vec3 cell = floor(grid);
        float star = step(0.86, hashC(cell + 3.0)) * smoothstep(0.42, 0.0, length(fract(grid) - 0.5)) * (0.55 + 0.45 * sin(time * 9.0 + hashC(cell) * 40.0));
        c += vec3(1.0, 0.95, 0.85) * star * 1.7;
        return c;
      }`;

/** The place of Brannoc's purple (starV) in the wardens' color chart, by the order of PAL in wkit.py. */
const PURPLE = 23;
/** Which part of an armor scale each corner belongs to: how far across it, from -1 to 1, and how far down, from 0 to 1. Everything else he wears gets 9. */
function scales(skin: THREE.SkinnedMesh) {
  const geo = skin.geometry;
  if (geo.attributes.scaleAt) return;
  const { position, uv, skinIndex, skinWeight } = geo.attributes as Record<string, THREE.BufferAttribute>;
  const index = geo.index;
  // Behind the triangles that show come those for the shadow, see lod.ts.
  const count: number = geo.userData.shown ?? index?.count ?? position.count;
  const corner = (i: number) => (index ? index.getX(i) : i);
  const at = new Float32Array(position.count * 2).fill(9);
  // Corners in the same place hold a piece together.
  const parent: number[] = [];
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const places = new Map<string, number>();
  const place = (v: number) => {
    const key = `${position.getX(v).toFixed(5)} ${position.getY(v).toFixed(5)} ${position.getZ(v).toFixed(5)}`;
    if (!places.has(key)) { places.set(key, parent.length); parent.push(parent.length); }
    return places.get(key)!;
  };
  const tris: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const v = corner(i);
    if (Math.floor(uv.getX(v) * 32) + 32 * Math.floor(uv.getY(v) * 4) !== PURPLE) continue;
    tris.push(i);
    const [a, b, c] = [0, 1, 2].map((k) => root(place(corner(i + k))));
    parent[b] = a;
    parent[root(c)] = a;
  }
  const pieces = new Map<number, number[]>();
  for (const i of tris) { const r = root(place(corner(i))); (pieces.get(r) ?? pieces.set(r, []).get(r)!).push(i); }
  const [p, middle, out, down, across] = Array.from({ length: 5 }, () => new THREE.Vector3());
  for (const piece of pieces.values()) {
    if (piece.length !== SCALE_FACES) continue;
    const all = [...new Set(piece.flatMap((i) => [corner(i), corner(i + 1), corner(i + 2)]))];
    let most = 0;
    for (let k = 1; k < 4; k++) if (skinWeight.getComponent(all[0], k) > skinWeight.getComponent(all[0], most)) most = k;
    const bone = skin.skeleton.bones[skinIndex.getComponent(all[0], most)].name;
    middle.setScalar(0);
    for (const v of all) middle.add(p.fromBufferAttribute(position, v));
    middle.divideScalar(all.length);
    // The arms are held out to the sides in the pose the shape is stored in, so down a sleeve is outward.
    const sleeve = bone.startsWith('upperarm');
    if (sleeve) down.set(Math.sign(middle.x), 0, 0); else down.set(0, -1, 0);
    // The first six faces are the ones that show.
    out.setScalar(0);
    for (const i of piece.slice(0, 6)) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, corner(i + k)));
      out.add(b.sub(a).cross(c.sub(a)));
    }
    across.crossVectors(down, out).normalize();
    let [wide, top, foot] = [0, Infinity, -Infinity];
    for (const v of all) {
      p.fromBufferAttribute(position, v).sub(middle);
      wide = Math.max(wide, Math.abs(p.dot(across)));
      top = Math.min(top, p.dot(down));
      foot = Math.max(foot, p.dot(down));
    }
    for (const v of all) {
      p.fromBufferAttribute(position, v).sub(middle);
      at[v * 2] = p.dot(across) / wide;
      at[v * 2 + 1] = (p.dot(down) - top) / (foot - top);
    }
  }
  geo.setAttribute('scaleAt', new THREE.BufferAttribute(at, 2));
}
/** How many triangles one scale has, see scale_ in brannoc.py. */
const SCALE_FACES = 16;

/** The wardens' paint for him alone. Everything purple he wears is a window onto one night sky that stands still on the screen, so he moves and the pattern doesn't, as with the clothes in the cartoon Chowder. Light and shade fall on top of it, and each scale of his armor bulges. */
function starlit(base: THREE.Material) {
  const paint = base.clone();
  const dusk = { value: 0 };
  const comet = { value: new THREE.Vector3(0, 0, 0) };
  paint.onBeforeCompile = (shader, renderer) => {
    base.onBeforeCompile(shader, renderer);
    Object.assign(shader.uniforms, { dusk, comet });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFrom; attribute vec2 scaleAt; varying vec2 vScale; varying vec3 vScreen; varying float vFine;')
      // Its place on the screen, in halves of the screen's height either way.
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 midC = projectionMatrix * viewMatrix * (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(0.0, 3.6, 0.0, 0.0));\nvFrom = vec2(gl_Position.x * projectionMatrix[1][1] / projectionMatrix[0][0], gl_Position.y) / projectionMatrix[1][1] - vec2(midC.x * projectionMatrix[1][1] / projectionMatrix[0][0], midC.y) / projectionMatrix[1][1] * gl_Position.w / midC.w;\nvScale = scaleAt;\nvScreen = vec3(gl_Position.x * projectionMatrix[1][1] / projectionMatrix[0][0], gl_Position.y, gl_Position.w);\n// From far off the pattern is finer, in steps, so that it never slides while he walks.\nfloat off = -(viewMatrix * vec4(modelMatrix[3].xyz, 1.0)).z; vFine = off < 22.0 ? 15.0 : off < 60.0 ? 30.0 : 45.0;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float dusk; uniform vec3 comet; varying vec2 vFrom;\nvarying vec2 vScale; varying vec3 vScreen; varying float vFine;\n${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        bool starry = floor(vMapUv.x * 32.0) + 32.0 * floor(vMapUv.y * 4.0) == ${PURPLE}.0;
        bool scaly = starry && vScale.x < 2.0;
        vec3 night = vec3(0.0);
        float deep = 1.0; // how much light gets there
        if (starry) {
          vec3 sky = vec3(vScreen.xy / vScreen.z, 0.37);
          night = universe(sky * vFine, sky * vFine * 1.15, 0.0);
          if (dusk > 0.0) {
            // His stars go out one after the other, and then the sky behind them.
            vec3 grid = sky * vFine * 1.15 * 3.2, cell = floor(grid);
            float star = step(0.86, hashC(cell + 3.0)) * smoothstep(0.42, 0.0, length(fract(grid) - 0.5)) * (0.55 + 0.45 * sin(hashC(cell) * 40.0));
            night -= vec3(1.0, 0.95, 0.85) * star * 1.7 * smoothstep(0.0, 0.05, dusk * 1.35 - hashC(cell + 11.0));
            night = max(night, 0.0) * mix(1.0, 0.03, smoothstep(0.25, 1.0, dusk));
          }
          if (comet.z > 0.0) {
            // It comes from his right shoulder and goes down to his left hip, with a tail behind it.
            vec2 run = normalize(vec2(1.0, -0.9)), off = vFrom - comet.xy;
            float back = -dot(off, run), side = abs(dot(off, vec2(-run.y, run.x)));
            float tail = step(0.0, back) * exp(-back * 0.95) * smoothstep(0.2 * exp(-back * 0.5) + 0.05, 0.0, side);
            night += (vec3(0.75, 0.9, 1.0) * tail * 2.6 + vec3(1.0) * smoothstep(0.36, 0.0, length(off)) * 3.0) * comet.z;
          }
          // Dark where the row above lies over it and at the sides, bright along the lip.
          if (scaly) deep = mix(0.16, 1.0, smoothstep(0.12, 0.62, vScale.y)) * (1.0 - 0.6 * smoothstep(0.55, 1.0, abs(vScale.x)));
          diffuseColor.rgb = night * 0.42 * deep;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (scaly) {
          // A bump map without a picture: each scale is a dome with a ridge down its middle.
          float high = 1.0 - vScale.x * vScale.x * 0.75 + 0.35 * exp(-vScale.x * vScale.x * 30.0) - 0.8 * smoothstep(0.7, 1.0, vScale.y) * smoothstep(0.7, 1.0, vScale.y);
          vec3 eye = -vViewPosition, sx = dFdx(eye), sy = dFdy(eye), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - 0.11 * sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
        }`)
      .replace('#include <lights_physical_fragment>', `
        if (starry) {
          // It shines a little by itself, so that the sky stays a sky in the shade.
          float faces = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.35, 0.8, 0.5)));
          totalEmissiveRadiance = (night * mix(0.1, 0.62, faces * faces) + max(night - 0.95, 0.0) * 2.0) * deep;
          roughnessFactor = 0.42;
          if (scaly) totalEmissiveRadiance += (night * 0.5 + 0.12) * smoothstep(0.86, 0.97, vScale.y) * faces;
        }
        #include <lights_physical_fragment>`);
  };
  paint.customProgramCacheKey = () => `${base.customProgramCacheKey()} starlit`;
  return { paint, dusk, comet };
}

/** Paint that shows a drifting nebula with stars. It fits skinned bodies as well, and with `fades` it takes how solid each point is from the shape's colors. Everything below `front` on the board is gone, with a bright edge. */
export function cosmic(seen = 1, fades = false) {
  return new THREE.ShaderMaterial({
    uniforms: { shine: { value: 1 }, time: { value: 0 }, front: { value: -99 }, seen: { value: seen }, white: { value: 0 }, fine: { value: 1 }, unit: { value: 1 } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      uniform float unit;
      varying vec3 vAt; varying vec3 vOut; varying vec3 vEye; varying float vSolid;
      void main() {
        vSolid = 1.0;
        #ifdef USE_COLOR_ALPHA
          vSolid = color.a;
        #endif
        #include <beginnormal_vertex>
        #include <begin_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        #include <defaultnormal_vertex>
        #include <project_vertex>
        vOut = normalize(transformedNormal);
        vEye = -mvPosition.xyz;
        vAt = (modelMatrix * vec4(transformed, 1.0)).xyz * unit;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, front, seen, white, fine, shine;
      varying vec3 vAt; varying vec3 vOut; varying vec3 vEye; varying float vSolid;
      ${NOISE}
      void main() {
        float edge = vAt.y - front + 1.3 * (noiseC(vAt * 1.1) - 0.5) + 0.7 * (noiseC(vAt * 3.7) - 0.5);
        if (edge < 0.0) discard;
        vec3 p = vAt * 0.55 * fine + vec3(0.0, -time * 0.9, time * 0.35);
        vec3 c = universe(p, vAt * fine, time);
        float rim = pow(1.0 - abs(dot(normalize(vOut), normalize(vEye))), 1.8);
        c += vec3(0.35, 0.75, 1.0) * rim * 0.95 * shine;
        c = mix(c, vec3(1.0, 0.97, 0.9), max(white, front > -50.0 ? smoothstep(0.55, 0.0, edge) : 0.0));
        gl_FragColor = vec4(c, seen * smoothstep(0.0, 0.6, vSolid));
        #include <colorspace_fragment>
      }`,
    transparent: seen < 1 || fades, vertexColors: fades, toneMapped: false,
  });
}

/** A tear in the world with the galaxy behind it, in a square from -1 to 1. Its edge has corners, like everything here, and burns. */
export function rift() {
  const now = { open: { value: 0 }, time: { value: 0 } };
  const paint = new THREE.ShaderMaterial({
    uniforms: now,
    vertexShader: `varying vec2 at; varying vec3 look;
      void main() {
        at = position.xy;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        // The way from the eye, as the tear sees it: what lies deeper slides past what lies near.
        look = (inverse(mat3(modelViewMatrix)) * p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `uniform float open, time; varying vec2 at; varying vec3 look;
      ${NOISE}
      void main() {
        // First a slit, then a hole.
        vec2 p = at / vec2(max(0.02, open), max(0.02, sqrt(open)));
        float a = atan(p.y, p.x) / 6.28318 + 0.5;
        float n = 17.0, s = a * n, one = floor(s);
        float jag = mix(hashC(vec3(one, 2.0, 1.0)), hashC(vec3(mod(one + 1.0, n), 2.0, 1.0)), fract(s));
        float r = length(p), rim = 0.62 + 0.26 * jag + 0.012 * sin(time * 31.0 + one * 2.0);
        float edge = rim - r;
        vec2 slide = look.xy / max(0.2, abs(look.z));
        // It turns slowly, faster in the middle, and is darkest there.
        float turn = time * 1.6 + 1.5 * (1.0 - r); mat2 m = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
        vec2 far = m * (at + slide * 0.35), near_ = m * (at + slide * 0.12);
        vec3 c = universe(vec3(near_ * 2.1, time * 0.5), vec3(far * 5.0, 3.0), time);
        c += universe(vec3(far * 3.2 + 7.0, time * 0.3), vec3(near_ * 3.4, 8.0), time) * 0.45;
        c *= 0.35 + 0.95 * smoothstep(0.0, 0.7, r / rim);
        float hot = exp(-abs(edge) * 16.0);
        vec3 fire = mix(vec3(0.62, 0.25, 1.0), vec3(0.55, 0.9, 1.0), hashC(vec3(one, 5.0, 2.0)));
        c = mix(c, fire, clamp(hot * 1.3, 0.0, 1.0));
        c = mix(c, vec3(1.0), smoothstep(0.035, 0.0, abs(edge)));
        // Outside, cracks run on from the corners.
        float crack = smoothstep(0.1, 0.02, abs(fract(s) - (hashC(vec3(one, 9.0, 4.0)) * 0.5 + 0.25))) * smoothstep(0.3 * hashC(vec3(one, 1.0, 7.0)), 0.0, -edge);
        float seen = edge > 0.0 ? 1.0 : max(crack, hot * 0.75);
        if (edge < 0.0) c = mix(fire, vec3(1.0), crack * 0.6);
        seen *= smoothstep(0.0, 0.06, open);
        if (seen < 0.01) discard;
        gl_FragColor = vec4(c, seen);
        #include <colorspace_fragment>
      }`,
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), paint);
  mesh.raycast = () => {};
  mesh.userData.own = true;
  mesh.renderOrder = 1;
  return { mesh, now, dispose: () => { mesh.removeFromParent(); mesh.geometry.dispose(); paint.dispose(); } };
}

/** Stands in for a fallen warden: their shape, full of stars, which comes apart from the feet up. The body itself has to be hidden meanwhile. */
export class Evaporating {
  private paint = cosmic();
  private shell: THREE.SkinnedMesh;
  private age = 0;
  constructor(private root: THREE.Object3D, private skin: THREE.SkinnedMesh, private high: number) {
    this.shell = new THREE.SkinnedMesh(skin.geometry, this.paint);
    this.shell.bindMode = THREE.DetachedBindMode; // it hangs somewhere else than the bones
    this.shell.bind(skin.skeleton, skin.bindMatrix);
    this.shell.matrixAutoUpdate = false;
    this.shell.frustumCulled = false;
    this.shell.boundingSphere = new THREE.Sphere(); // or three.js goes through every point to find it
    this.shell.raycast = () => {};
    root.add(this.shell);
    this.move(0);
  }
  move(dt: number) {
    this.age += dt;
    const t = this.age;
    this.skin.updateWorldMatrix(true, true);
    // The bones know where they are on the board. This lifts all of it a little.
    this.root.updateWorldMatrix(true, false);
    this.shell.bindMatrixInverse.copy(this.root.matrixWorld).invert();
    this.shell.matrix.identity();
    const lift = 1.5 * smoothstep(t, 0.05, EVAPORATES);
    this.shell.matrix.setPosition(0, lift / this.root.getWorldScale(spot).y, 0);
    const { time, front, white } = this.paint.uniforms;
    time.value = t;
    white.value = 1 - smoothstep(t, 0, 0.14);
    const foot = this.root.getWorldPosition(spot).y;
    front.value = foot + lerp(-1.2, this.high + 2.5, smoothstep(t, 0.16, EVAPORATES));
    this.shell.visible = t < EVAPORATES;
  }
  dispose() { this.shell.removeFromParent(); this.paint.dispose(); }
}
/** Seconds until nothing is left of someone who evaporates. */
const EVAPORATES = 0.85;

// ---------------------------------------------------------------- the warden himself

export class Captain {
  down = false;
  private paces: number | null = null;
  readonly paint: THREE.Material;
  /** How far his stars have gone out, 0 to 1. */
  readonly dusk: { value: number };
  /** A shooting star in his armor: where it is, in units of the board to the right of his middle and up from it, and how bright. */
  readonly comet: { value: THREE.Vector3 };
  constructor(private body: THREE.Object3D, private skin: THREE.SkinnedMesh, base: THREE.Material) {
    scales(skin);
    ({ paint: this.paint, dusk: this.dusk, comet: this.comet } = starlit(base));
    skin.material = this.paint;
  }
  dispose() { this.paint.dispose(); }
  cast() { this.down = false; }
  calm() { this.down = false; this.dusk.value = this.comet.value.z = 0; }
  /** Where the middle of the shield is on the board. */
  shield(out = new THREE.Vector3()) { return this.body.getObjectByName('shield')!.getWorldPosition(out); }
  hand(out = new THREE.Vector3()) { return this.body.getObjectByName('handslotr')!.getWorldPosition(out); }
  /** The scimitar as a shape of its own that stands on its pommel, and how long it is. */
  blade() {
    const { shape } = cutOut(this.skin, 'handslotr');
    const { position } = shape.attributes;
    const tip = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) if (spot.fromBufferAttribute(position, i).lengthSq() > tip.lengthSq()) tip.copy(spot);
    const long = tip.length();
    return { shape, long, stands: new THREE.Quaternion().setFromUnitVectors(tip.normalize(), UP) };
  }
  /** A little dust where a foot comes down. `pace` is how far through a pair of steps he is. */
  tread(pace: number | null, toss: (at: THREE.Vector3) => void) {
    const was = this.paces;
    this.paces = pace;
    if (pace === null || was === null) return;
    const foot = pace < was ? 'footl' : was < 0.5 && pace >= 0.5 ? 'footr' : null;
    if (foot) toss(this.body.getObjectByName(foot)!.getWorldPosition(spot));
  }
}

// ---------------------------------------------------------------- Q: three cuts and a shove

/** The night sky on a flash of light: seen from both sides, and it hides nothing behind it. */
function sky(fades = false) {
  const paint = cosmic(0.999, fades);
  paint.side = THREE.DoubleSide;
  paint.depthWrite = false;
  paint.forceSinglePass = true;
  paint.uniforms.fine.value = 1.5;
  paint.uniforms.shine.value = 0.35;
  paint.uniforms.time.value = Math.random() * 20;
  return paint;
}

/** Stars that hang in the air for a moment, drifting on. `send` gives where one starts and where it is headed. */
function stardust(most: number) {
  const swarm = new Swarm(most);
  swarm.carried = true;
  return { swarm, send(from: THREE.Vector3, go: THREE.Vector3, life: number, wide: number) {
    const [a, b] = [from.clone(), go.clone()];
    swarm.send((k, to) => { to.copy(a).addScaledVector(b, 1 - (1 - k) ** 2); }, life, wide, pick(SKY));
  } };
}

/** One wide cut in front of him through which the night sky shows, from his right to his left, or back again. It runs on outward as it fades, because it reaches farther than the blade. */
export function sweep(range: number, arc: number, back: boolean, tilt: number): Act {
  const root = new THREE.Group();
  const lean = new THREE.Group();
  const long = arc * 0.92;
  const sheet = slash(range, range * 0.5, long, 0xffffff);
  sheet.geometry.computeVertexNormals();
  sheet.material.dispose();
  const paint = sky(true);
  const night = new THREE.Mesh(sheet.geometry, paint);
  const edges = [slash(range * 1.01, range * 0.1, long * 0.95, 0x7fe0ff), slash(range * 0.7, range * 0.05, long * 0.8, 0xff6fd0), slash(range * 0.61, range * 0.03, long * 0.66, 0xffd98a)];
  const cuts = [night, ...edges];
  const dust = stardust(70);
  lean.add(...cuts, dust.swarm.mesh);
  lean.scale.x = back ? -1 : 1;
  lean.rotation.z = back ? tilt : -tilt;
  root.add(lean);
  const life = 0.5;
  const shows = 0.36;
  return { root, life, move: (age, dt) => {
    const t = Math.min(1, age / shows);
    const turn = lerp(Math.PI / 2 + arc / 2, Math.PI / 2 - arc / 2 - 0.12, 1 - (1 - clamp(t / 0.5, 0, 1)) ** 2);
    const grows = 0.8 + 0.2 * smoothstep(t, 0.1, 0.7);
    for (const c of cuts) { c.rotation.y = -turn; c.scale.setScalar(grows); }
    const seen = 1 - smoothstep(t, 0.5, 1);
    paint.uniforms.time.value += dt;
    paint.uniforms.seen.value = 0.97 * seen;
    for (const e of edges) e.material.opacity = seen;
    // Stars come loose along the cut while it runs.
    if (t < 0.6) for (let n = dust.swarm.take('cut', 330, dt); n > 0; n--) {
      const a = turn + Math.random() * long * 0.7;
      const r = range * grows * (0.62 + 0.4 * Math.random());
      dust.send(spot.set(Math.cos(a) * r, near(0.2), Math.sin(a) * r), way.set(Math.sin(a) * 1.2 + Math.cos(a) * 1.4, near(0.7), Math.sin(a) * 1.4 - Math.cos(a) * 1.2), 0.2 + 0.2 * Math.random(), 0.08 + 0.14 * Math.random());
    }
    dust.swarm.move(dt);
  } };
}

/** The air that a shield drives before it: rings that run ahead and lines that fly apart. With `stars`, a wall of night sky goes ahead of them. Its root looks along +z. */
export function shove(size: number, stars = false): Act {
  const root = new THREE.Group();
  const rings = [0, 1, 2].map((i) => new THREE.Mesh(new THREE.TorusGeometry(1, 0.07 - 0.015 * i, 5, 36), light((stars ? [0xc85cff, 0x7fe0ff, 0xff6fd0] : [0xffe2a0, 0xcfe6ff, 0xffffff])[i])));
  const lines = Array.from({ length: 12 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.07, 1, 4).translate(0, 0.5, 0), light(stars ? SKY[(i * 3) % SKY.length].getHex() : i % 2 ? 0xffffff : 0xffd36a));
    const a = (i / 12) * Math.PI * 2 + near(0.2);
    m.quaternion.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(a), Math.sin(a), 0.75).normalize());
    m.userData.far = 0.7 + 0.5 * Math.random();
    return m;
  });
  root.add(...rings, ...lines);
  const paint = stars ? sky() : null;
  // The wall bulges forward, like his shield.
  const wall = paint && new THREE.Mesh(new THREE.SphereGeometry(1, 28, 8, 0, Math.PI * 2, 0, Math.PI * 0.36).rotateX(Math.PI / 2).translate(0, 0, -0.75), paint);
  const dust = stars ? stardust(44) : null;
  if (wall && dust) {
    root.add(wall, dust.swarm.mesh);
    for (let i = 0; i < 44; i++) {
      const [a, r] = [Math.random() * Math.PI * 2, size * 0.75 * Math.sqrt(Math.random())];
      dust.send(spot.set(Math.cos(a) * r, Math.sin(a) * r, 0.2), way.set(Math.cos(a) * 1.4, Math.sin(a) * 1.4, size * (0.5 + 0.7 * Math.random())), 0.25 + 0.2 * Math.random(), 0.1 + 0.15 * Math.random());
    }
  }
  const life = 0.4;
  return { root, life, move: (age, dt) => {
    const t = age / life;
    const out = 1 - (1 - t) ** 3;
    rings.forEach((r, i) => { r.scale.setScalar(size * (0.35 + (0.75 - 0.18 * i) * out)); r.position.z = size * (0.15 + 0.4 * i) * out; r.material.opacity = 0.95 * (1 - t) ** 1.4; });
    for (const m of lines) { const d: number = m.userData.far; spot.set(0, 1, 0).applyQuaternion(m.quaternion); m.position.copy(spot).multiplyScalar(size * 1.15 * d * out); m.scale.set(1, size * 0.8 * d * Math.sin(Math.PI * Math.min(1, t + 0.12)), 1); m.material.opacity = 1 - t; }
    if (!wall || !paint || !dust) return;
    wall.scale.setScalar(size * (0.55 + 0.6 * out));
    wall.position.z = size * 0.75 * out;
    paint.uniforms.time.value += dt;
    paint.uniforms.white.value = 0.6 * (1 - smoothstep(t, 0, 0.25));
    paint.uniforms.seen.value = 0.95 * (1 - smoothstep(t, 0.3, 0.95));
    dust.swarm.move(dt);
  } };
}

// ---------------------------------------------------------------- W: the stab

/** A blade of night sky that shoots out of the point of his sword. Its root is in his hand and looks along +z. */
export function lunge(range: number, width: number): Act {
  const root = new THREE.Group();
  const long = <M extends THREE.Material>(wide: number, high: number, paint: M) => {
    // Straight like his own, with a ridge above and below, and a long point.
    const [at, index]: number[][] = [[], []];
    const rows = 14;
    for (let i = 0; i <= rows; i++) {
      const u = i / rows;
      const w = wide * Math.min(1, u * 5) ** 0.7 * (u < 0.72 ? 1 : 1 - ((u - 0.72) / 0.28) ** 1.4);
      at.push(-w, 0, u, 0, high * w, u, w, 0, u, 0, -high * w, u);
      if (i) for (let k = 0; k < 4; k++) { const [a, b, c, d] = [(i - 1) * 4 + k, (i - 1) * 4 + ((k + 1) % 4), i * 4 + k, i * 4 + ((k + 1) % 4)]; index.push(a, b, c, b, d, c); }
    }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, paint);
  };
  const paint = sky();
  const night = long(width * 0.42, 0.55, paint);
  const core = long(width * 0.1, 0.8, light(0xe8f8ff));
  const rim = long(width * 0.47, 0.42, light(0x7fe0ff, 0.5));
  [rim, night, core].forEach((m, i) => { m.renderOrder = i; });
  const rings = [0.3, 0.55, 0.8].map((z, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 5, 28), light([0xc85cff, 0xff6fd0, 0xffd98a][i])); m.position.z = z * range; m.userData.at = z; return m; });
  const dust = stardust(90);
  root.add(rim, night, core, ...rings, dust.swarm.mesh);
  const life = 0.55;
  const shows = 0.45;
  return { root, life, move: (age, dt) => {
    const t = Math.min(1, age / shows);
    const far = 1 - (1 - clamp(t / 0.28, 0, 1)) ** 2;
    const thin = 1 - 0.85 * smoothstep(t, 0.45, 1);
    const seen = 1 - smoothstep(t, 0.55, 1);
    for (const m of [night, core, rim]) m.scale.set(thin, thin, range * Math.max(0.02, far));
    paint.uniforms.time.value += dt * 1.5;
    paint.uniforms.white.value = 0.6 * (1 - smoothstep(t, 0, 0.2));
    paint.uniforms.seen.value = 0.97 * seen;
    core.material.opacity = seen * (1 - smoothstep(t, 0.15, 0.5));
    rim.material.opacity = 0.5 * seen;
    for (const m of rings) { const k = clamp((far - m.userData.at) * 1.4 + t * 0.8, 0, 1); m.visible = far > m.userData.at; m.scale.setScalar(width * (0.12 + 0.5 * k)); m.material.opacity = 0.95 * (1 - smoothstep(t, 0.35, 1)); }
    if (t < 0.6) for (let n = dust.swarm.take('stab', 330, dt); n > 0; n--) {
      const a = Math.random() * Math.PI * 2;
      const r = width * (0.25 + 0.2 * Math.random());
      dust.send(spot.set(Math.cos(a) * r, Math.sin(a) * r * 0.7, range * far * Math.random()), way.set(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 1.5 + 2 * Math.random()), 0.2 + 0.25 * Math.random(), 0.08 + 0.14 * Math.random());
    }
    dust.swarm.move(dt);
  } };
}

// ---------------------------------------------------------------- E: the rush

/** A bow wave in front of the shield. `front` gives where that is now, and null once he has stopped. */
export function wedge(front: () => THREE.Vector3 | null, facing: number, life: number): Act {
  const root = new THREE.Group();
  const shell = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42).rotateX(Math.PI / 2);
  const skins = [light(0xffd890, 0.34), light(0xffffff, 0.22)].map((p, i) => { const m = new THREE.Mesh(shell.clone(), p); m.scale.set(3.4 - 0.5 * i, 3.9 - 0.5 * i, 2.6 + 0.7 * i); return m; });
  shell.dispose();
  const trails = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.1, 5, 4).rotateX(-Math.PI / 2).translate(0, 0, -2.5), light(i % 2 ? 0xffffff : 0xffd36a, 0.8));
    m.position.set(Math.cos(a) * 2.7, Math.sin(a) * 3.1, 0.6);
    return m;
  });
  root.add(...skins, ...trails);
  root.rotation.y = facing;
  let ends = life;
  return { root, life: life + 0.15, move: (age) => {
    const at = age < ends ? front() : null;
    if (at) root.position.copy(at); else ends = Math.min(ends, age);
    const k = smoothstep(age, 0, 0.07) * (1 - smoothstep(age, ends, ends + 0.12));
    skins.forEach((m, i) => { m.material.opacity = (i ? 0.22 : 0.34) * k; });
    trails.forEach((m, i) => { m.scale.z = k * (0.7 + 0.5 * Math.abs(Math.sin(age * 60 + i * 2))); m.material.opacity = 0.8 * k; });
  } };
}

// ---------------------------------------------------------------- R: the sword from below

/** When his own sword goes in, when the other one starts to rise, and when it strikes. That is the bite in wardens.ts. */
export const [PLANTED, WAKES, STRIKES] = [0.29, 0.44, 0.55];

/** How high it stands. */
const TALL = 13;
/** It comes out of the ground with its point first, stands for a moment, and turns to light from the ground up. `under` tells where whoever it is meant for stands. */
export function phantom(captain: Captain, from: THREE.Vector3, under: () => THREE.Vector3, sparks: (at: THREE.Vector3, age: number, dt: number) => void): Act {
  const root = new THREE.Group();
  const { shape, long, stands } = captain.blade();
  const size = TALL / long;
  const paint = cosmic(0.93);
  paint.uniforms.fine.value = 1.3;
  const sword = new THREE.Mesh(shape.clone(), paint);
  sword.quaternion.copy(stands);
  const holder = new THREE.Group();
  holder.scale.set(size * 1.45, size, size * 1.45);
  holder.add(sword);
  const glow = shaft(1.5, 2.1, 9, 0x8a6bff);
  const rings = [0x7fe0ff, 0xc85cff].map((c, i) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.82 - 0.1 * i, 1, 40, 1).rotateX(-Math.PI / 2), light(c, 0)); m.position.y = 0.32 + 0.03 * i; return m; });
  const spears = Array.from({ length: 9 }, (_, i) => {
    // Shards of light that break out of the ground around it.
    const a = (i / 9) * Math.PI * 2 + near(0.25);
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1, 4).translate(0, 0.5, 0), light(DEEP[i % DEEP.length].getHex(), 0.9));
    m.position.set(Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5);
    m.quaternion.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize());
    m.userData.high = 1.6 + 1.6 * Math.random();
    return m;
  });
  const wave = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), light(0x8a7bff, 0));
  root.add(holder, glow, ...rings, ...spears, wave);
  const at = under().clone();
  const start = from.clone();
  const life = 1.5;
  return { root, life, move: (age, dt) => {
    if (age < STRIKES) at.copy(under());
    // Light runs through the ground from his sword to them.
    const runs = clamp((age - PLANTED) / (WAKES - PLANTED), 0, 1);
    spot.set(at.x - start.x, 0, at.z - start.z);
    const far = spot.length();
    wave.position.set(start.x, 0.35, start.z);
    wave.rotation.y = Math.atan2(spot.x, spot.z);
    wave.scale.z = Math.max(0.01, far * runs);
    wave.material.opacity = age > PLANTED ? 0.85 * (1 - smoothstep(age, WAKES, WAKES + 0.3)) : 0;
    if (runs > 0 && runs < 1) sparks(spot.multiplyScalar(runs).add(start).setY(0.5), age, dt);
    // Up with a jolt, a little too far, and back.
    const up = clamp((age - WAKES) / (STRIKES - WAKES), 0, 1);
    const over = 0.7 * Math.sin(clamp((age - STRIKES) / 0.16, 0, 1) * Math.PI);
    holder.visible = age > WAKES;
    holder.position.set(at.x, -TALL + (TALL - 0.4) * up ** 0.7 + over, at.z);
    holder.rotation.y = wave.rotation.y + Math.PI / 2;
    const { time, front, white } = paint.uniforms;
    time.value = age * 1.3;
    white.value = 0.75 * (1 - smoothstep(age, STRIKES, STRIKES + 0.14));
    front.value = age < 0.85 ? -99 : lerp(-0.8, TALL + 2, smoothstep(age, 0.85, 1.4));
    glow.position.set(at.x, 0.2, at.z);
    glow.material.opacity = 0.6 * up * (1 - smoothstep(age, STRIKES + 0.05, 1.05));
    rings.forEach((m, i) => { m.position.x = at.x; m.position.z = at.z; const k = clamp((age - WAKES - 0.05 * i) / 0.45, 0, 1); m.scale.setScalar(0.5 + (4.4 + i) * (1 - (1 - k) ** 3)); m.material.opacity = age > WAKES ? 0.9 * (1 - k) : 0; });
    for (const m of spears) { const k = clamp((age - WAKES - 0.03) / 0.5, 0, 1); m.userData.home ??= m.position.clone(); m.position.copy(m.userData.home).add(spot.set(at.x, 0, at.z)); m.scale.y = Math.max(0.01, m.userData.high * Math.sin(Math.PI * Math.min(1, k * 1.05 + 0.02)) ** 0.7); m.visible = k > 0 && k < 1; m.material.opacity = 0.9 * (1 - k); }
  } };
}

/** What is left of someone the phantom sword has ended: a small galaxy that turns, flies apart and rises. A stream of it goes to his sword, which `home` tells the place of, so that all can see it is ready again. */
export function nova(at: THREE.Vector3, home: () => THREE.Vector3 | null): Act {
  const root = new THREE.Group();
  const specks = new Swarm(900);
  const streaks = new Swarm(260, true, new THREE.OctahedronGeometry(1, 0).scale(0.45, 4.5, 0.45));
  specks.carried = streaks.carried = true;
  const mid = at.clone().setY(4.2);
  // Two arms that wind outward.
  for (let i = 0; i < 430; i++) {
    const [out, arm] = [Math.random() ** 0.7, i % 3];
    const [a, r, y, lasts] = [arm * (Math.PI * 2 / 3) + out * 2.7 + near(0.28), 1 + out * 9.5, near(0.5) * (1.4 - out), 0.9 + 0.8 * Math.random()];
    specks.send((k, p) => { const o = 1 - (1 - k) ** 3; const turn = a + 1.9 * o; p.set(mid.x + Math.cos(turn) * r * o, mid.y + y * 3 * o + 5.5 * k * k * out + 0.4 * o, mid.z + Math.sin(turn) * r * o); }, lasts, 0.13 + 0.2 * Math.random(), pick(SKY));
  }
  // And a cloud that rises where they stood.
  for (let i = 0; i < 260; i++) {
    const [a, r, up, lasts] = [round(), 0.4 + 1.9 * Math.random(), 0.5 + 8 * Math.random(), 0.7 + 0.9 * Math.random()];
    specks.send((k, p) => { const turn = a + k * 4; const w = r * (1 + 0.6 * k); p.set(at.x + Math.cos(turn) * w, up + 8 * k * k + 1.5 * k, at.z + Math.sin(turn) * w); }, lasts, 0.14 + 0.24 * Math.random(), pick(DEEP));
  }
  for (let i = 0; i < 110; i++) {
    const way = new THREE.Vector3().randomDirection();
    way.y = Math.abs(way.y) * 0.8 + 0.05;
    const far = 6 + 9 * Math.random();
    streaks.send((k, p) => { const o = 1 - (1 - k) ** 2.4; p.copy(way).multiplyScalar(far * o).add(mid); p.y -= 2.5 * k * k; }, 0.45 + 0.4 * Math.random(), 0.1 + 0.08 * Math.random(), pick(SKY));
  }
  const hold = home()?.clone() ?? mid.clone();
  for (let i = 0; i < 90; i++) {
    const [wait, a, r, high] = [0.25 * Math.random(), round(), 0.6 + 1.6 * Math.random(), 1 + 4 * Math.random()];
    specks.send((k, p) => {
      const t = clamp((k - 0.2 - wait) / (0.8 - wait), 0, 1);
      const o = t * t * (3 - 2 * t);
      const side = (1 - o) * r * (0.4 + Math.min(1, k * 5));
      p.lerpVectors(mid, hold, o);
      p.x += Math.cos(a + o * 7) * side; p.z += Math.sin(a + o * 7) * side; p.y += high * Math.sin(Math.PI * o);
    }, 1.05, 0.17 + 0.13 * Math.random(), pick(SKY));
  }
  const paint = cosmic(0.9);
  const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), paint);
  heart.position.copy(mid);
  const rings = [0x7fe0ff, 0xc85cff, 0xff6fd0, 0xffd98a].map((c, i) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.9 - 0.05 * i, 1, 56).rotateX(-Math.PI / 2), light(c)); m.position.set(at.x, 0.36 + 0.02 * i, at.z); return m; });
  const beam = shaft(1.7, 2.1, 24, 0x8a6bff);
  beam.position.set(at.x, 0, at.z);
  const spark = [0, 1, 2].map((i) => { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 32), light(SKY[2 + i * 2].getHex(), 0)); m.rotation.set(i * 1.05, i * 0.8, 0); return m; });
  root.add(specks.mesh, streaks.mesh, heart, ...rings, beam, ...spark);
  const life = 1.75;
  return { root, life, move: (age, dt) => {
    const sword = home();
    if (sword) hold.copy(sword);
    paint.uniforms.time.value = age * 2;
    const grows = clamp(age / 0.34, 0, 1);
    heart.visible = grows < 1;
    heart.scale.setScalar(0.4 + 4.4 * (1 - (1 - grows) ** 3));
    paint.uniforms.white.value = 1 - smoothstep(age, 0.02, 0.18);
    paint.uniforms.seen.value = 0.9 * (1 - grows ** 2);
    rings.forEach((m, i) => { const k = clamp((age - 0.05 * i) / 0.75, 0, 1); m.scale.setScalar(0.3 + (12.5 - 1.6 * i) * (1 - (1 - k) ** 3)); m.material.opacity = k > 0 ? 0.95 * (1 - k) ** 1.2 : 0; });
    const b = clamp(age / 0.95, 0, 1);
    beam.scale.set(1.3 - 0.9 * b, 1, 1.3 - 0.9 * b);
    beam.material.opacity = 0.8 * (1 - b) ** 1.3;
    // Rings of stars close round his sword as the stream arrives.
    const c = clamp((age - 0.7) / 0.7, 0, 1);
    spark.forEach((m, i) => { m.position.copy(hold); m.visible = c > 0 && c < 1; m.scale.setScalar(0.2 + (2.6 + 0.5 * i) * (1 - (1 - c) ** 2)); m.rotation.z = age * 4; m.material.opacity = 0.9 * (1 - c); });
    specks.move(dt);
    streaks.move(dt);
  } };
}

