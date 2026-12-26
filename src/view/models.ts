// Placeholder shapes. Step 4 swaps these for real creatures; nothing else needs to change.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, HERO, OGRE, type BuildingKind, type Resource } from '../sim/balance';
import type { Building, Unit } from '../sim/game';
import type { NodeSpot, Team } from '../sim/map';
import { PETS, type PetKind, type WardenId } from '../sim/wardens';
import { buildPet } from './figures';
import { Pup } from './pack';
import { fogged } from './sight';
import { Troop3D } from './troops';

export const TEAM_COLOR: Record<Team, number> = { good: 0x3f78d8, evil: 0xb8323a };
export const GEM_COLOR = 0x5ff0d0;
export const RES_COLOR: Record<Resource, number> = { food: 0xe0506a, wood: 0xa8743c, gold: 0xf4c542 };

const materials = new Map<string, THREE.MeshStandardMaterial>();
const plain = new Set<THREE.Material>();
export function mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  const key = color + JSON.stringify(extra);
  let m = materials.get(key);
  if (!m) {
    materials.set(key, (m = fogged(new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra }))));
    plain.add(m);
  }
  return m;
}

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.IcosahedronGeometry(1, 1),
  rock: new THREE.DodecahedronGeometry(1, 0),
  cone: new THREE.ConeGeometry(1, 1, 7),
  tube: new THREE.CylinderGeometry(1, 1, 1, 8),
  body: new THREE.CylinderGeometry(0.65, 1, 1, 8),
};

export function part(
  parent: THREE.Object3D, geo: keyof typeof G, material: THREE.Material,
  scale: [number, number, number], at: [number, number, number], turn: [number, number, number] = [0, 0, 0],
) {
  const m = new THREE.Mesh(G[geo], material);
  m.scale.set(...scale);
  m.position.set(...at);
  m.rotation.set(...turn);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

const SHARED = new Set<THREE.BufferGeometry>(Object.values(G));
/** Frees the shapes that belong to this model alone. Call it once the model is gone for good. */
export const release = (root: THREE.Object3D) => root.traverse((o) => {
  if (o instanceof THREE.Mesh && !SHARED.has(o.geometry)) o.geometry.dispose();
});

/** Paint that reads its color, shine and glow from the shape it is on, so that parts with different paints can be one shape. */
function mixed(side: THREE.Side) {
  const m = fogged(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side }));
  const fog = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    fog(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 gloss;\nattribute vec3 shine;\nvarying vec2 vGloss;\nvarying vec3 vShine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = gloss;\nvShine = shine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGloss;\nvarying vec3 vShine;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vGloss.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vGloss.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vShine;');
  };
  return m;
}
const MIXED = { [THREE.FrontSide]: mixed(THREE.FrontSide), [THREE.DoubleSide]: mixed(THREE.DoubleSide) } as Record<THREE.Side, THREE.MeshStandardMaterial>;
/** Whether a paint is nothing but a color, a shine and a glow. */
const simple = (m: THREE.Material): m is THREE.MeshStandardMaterial => m instanceof THREE.MeshStandardMaterial
  && plain.has(m) && !m.transparent && !m.vertexColors && !m.map && m.flatShading && m.side !== THREE.BackSide;

function dip(geo: THREE.BufferGeometry, m: THREE.MeshStandardMaterial) {
  const n = geo.attributes.position.count;
  const fill = (name: string, values: number[]) => {
    const all = new Float32Array(n * values.length);
    for (let i = 0; i < n; i++) all.set(values, i * values.length);
    geo.setAttribute(name, new THREE.BufferAttribute(all, values.length));
  };
  fill('color', m.color.toArray());
  fill('gloss', [m.roughness, m.metalness]);
  fill('shine', m.emissive.clone().multiplyScalar(m.emissiveIntensity).toArray());
}

/** Joins the still parts of a model, so a busy map stays quick to draw. */
export function bake(group: THREE.Group) {
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const child of [...group.children] as THREE.Mesh[]) {
    child.updateMatrix();
    const geo = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()).applyMatrix4(child.matrix);
    let m = child.material as THREE.Material;
    if (simple(m)) { dip(geo, m); m = MIXED[m.side]; }
    byMaterial.set(m, [...(byMaterial.get(m) ?? []), geo]);
    group.remove(child);
  }
  for (const [material, parts] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/** `back` and `fill` are drawn by a Crowd, together with every other bar. */
export interface Bar { group: THREE.Group; back: THREE.Mesh; fill: THREE.Mesh; tint: THREE.Color; set(share: number): void; /** Only for wardens. */ pieces?: Pieces }
/** A bar that is always as wide, cut into chunks of health. Behind the health come armor and shields. */
export interface Pieces { shown: Array<{ mesh: THREE.Mesh; tint: THREE.Color }>; set(hp: number, most: number, armor: number, shield: number): void }
const PLANE = new THREE.PlaneGeometry(1, 1);
const barPaint = (color: number) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false });
const [BAR_BACK, BAR_FILL] = [barPaint(0x14110f), barPaint(0xffffff)];
function healthBar(width: number, color: number): Bar {
  const group = new THREE.Group();
  const back = new THREE.Mesh(PLANE, BAR_BACK);
  back.scale.set(width + 0.16, 0.42, 1);
  back.renderOrder = 10;
  const fill = new THREE.Mesh(PLANE, BAR_FILL);
  fill.renderOrder = 11;
  back.visible = fill.visible = false;
  group.add(back, fill);
  return {
    group, back, fill, tint: new THREE.Color(color),
    set(share) {
      const w = Math.max(0.001, width * Math.min(1, share));
      fill.scale.set(w, 0.26, 1);
      fill.position.x = (w - width) / 2;
    },
  };
}

/** Health in one chunk, and in the larger ones that every so many of them make up. */
const [CHUNK, CHUNKS] = [100, 10];
const [ARMOR, SHIELD, GAP] = [new THREE.Color(0x9ba1a9), new THREE.Color(0xf2f6ff), new THREE.Color(0x14110f)];
function wardenBar(color: number): Bar {
  const { width, high } = HERO_BAR;
  const bar = healthBar(width, color);
  bar.back.scale.set(width + 0.2, high + 0.2, 1);
  const flat = (order: number) => { const m = new THREE.Mesh(PLANE, BAR_FILL); m.renderOrder = order; m.visible = false; bar.group.add(m); return m; };
  const [armor, shield] = [flat(11), flat(11)];
  const gaps: THREE.Mesh[] = [];
  const pieces: Pieces = {
    shown: [],
    set(hp, most, plate, ward) {
      const all = Math.max(most, hp + plate + ward);
      pieces.shown.length = 0;
      let from = 0;
      const put = (m: THREE.Mesh, much: number, tint: THREE.Color) => {
        const w = (width * much) / all;
        if (w < 0.005) return;
        m.scale.set(w, high, 1);
        m.position.x = from + w / 2 - width / 2;
        from += w;
        pieces.shown.push({ mesh: m, tint });
      };
      put(bar.fill, Math.max(0, hp), bar.tint);
      put(armor, plate, ARMOR);
      put(shield, ward, SHIELD);
      for (let i = 1; i * CHUNK < all - 1; i++) {
        const m = (gaps[i - 1] ??= flat(12));
        const big = i % CHUNKS === 0;
        // The small ones hang from the top, so that the bar still reads as one.
        m.scale.set(big ? 0.12 : 0.055, big ? high : high * 0.62, 1);
        m.position.set((width * i * CHUNK) / all - width / 2, big ? 0 : high * 0.19, 0);
        pieces.shown.push({ mesh: m, tint: GAP });
      }
    },
  };
  bar.pieces = pieces;
  return bar;
}

export interface UnitModel {
  root: THREE.Group;
  figure: THREE.Group;
  arm: THREE.Group;
  bar: Bar;
  sack?: THREE.Mesh;
  /** Still parts that everyone of this kind has. A Crowd draws them for all of them at once. */
  parts: THREE.Mesh[];
  /** Soldiers with a real 3D model move by themselves instead of swinging `arm`. */
  troop?: Troop3D;
  /** Only for Fenra's wolves. */
  pup?: Pup;
}

interface Template { figure: THREE.Group; barWidth: number; barHeight: number }
const templates = new Map<string, Template>();

/** Units of one kind and team share their shapes, so large armies stay cheap to draw. */
/** How high the health bar of a warden hangs. */
export const HERO_TOP = 4.4 * HERO.scale;
const HERO_BAR = { width: 5.6, high: 0.56, height: HERO_TOP + 0.3 };

export function unitModel(u: Unit): UnitModel {
  const look = u.team === 'neutral' ? null : u.kind === 'footman' ? (u.team === 'good' ? 'footman' : 'dreadsworn') : u.kind === 'hero' ? u.warden : null;
  if (look && u.team !== 'neutral') {
    const hero = u.kind === 'hero';
    const troop = new Troop3D(look, u.team, u.id);
    const bar = (hero ? wardenBar : (c: number) => healthBar(1.5, c))(u.team === 'good' ? 0x5fd06c : 0xe0524a);
    bar.group.position.y = hero ? HERO_BAR.height + troop.high : 3.4;
    const root = new THREE.Group();
    root.add(troop.root, bar.group);
    let sack: THREE.Mesh | undefined;
    if (hero) {
      part(troop.root, 'ball', new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), [0.5, 0.5, 0.5], [0, 2.2, -1.15]).name = 'sack';
      sack = troop.root.getObjectByName('sack') as THREE.Mesh;
    }
    return { root, figure: troop.root, arm: new THREE.Group(), bar, sack, troop, parts: [] };
  }
  if (u.kind === 'wolf' && u.team !== 'neutral') {
    const pup = new Pup(mat(TEAM_COLOR[u.team]));
    const bar = healthBar(1.6, u.team === 'good' ? 0x5fd06c : 0xe0524a);
    bar.group.position.y = 3.7;
    const [root, figure] = [new THREE.Group(), new THREE.Group()];
    figure.add(pup.root);
    root.add(figure, bar.group);
    return { root, figure, arm: new THREE.Group(), bar, parts: [], pup };
  }
  const key = u.kind + u.team;
  let t = templates.get(key);
  if (!t) templates.set(key, (t = buildTemplate(u.kind, u.team)));
  const root = new THREE.Group();
  const figure = t.figure.clone();
  const sack = figure.getObjectByName('sack') as THREE.Mesh | undefined;
  if (sack) sack.material = (sack.material as THREE.Material).clone();
  const bar = healthBar(t.barWidth, u.team === 'good' ? 0x5fd06c : u.team === 'evil' ? 0xe0524a : 0xe3a63a);
  bar.group.position.y = t.barHeight;
  root.add(figure, bar.group);
  const parts: THREE.Mesh[] = [];
  figure.traverse((o) => { if (o instanceof THREE.Mesh && o.material === MIXED[THREE.FrontSide]) { o.visible = false; parts.push(o); } });
  return { root, figure, arm: figure.getObjectByName('arm') as THREE.Group, bar, sack, parts };
}

/** A warden standing still in the good side's blue, for pictures. */
export const wardenFigure = (id: WardenId): THREE.Group => new Troop3D(id, 'good', 0).root;

function buildTemplate(kind: Unit['kind'], team: Unit['team']): Template {
  const figure = new THREE.Group();
  const body = new THREE.Group();
  const arm = new THREE.Group();
  arm.name = 'arm';
  figure.add(body, arm);
  const evil = team === 'evil';
  const cloth = mat(team === 'neutral' ? kind === 'raider' || kind === 'brute' ? 0x8a3a2a : 0x5a4030 : TEAM_COLOR[team]);
  const skin = mat(evil ? 0x8aa06a : 0xe2b48c);
  const wood = mat(0x7a5a36);
  const steel = mat(evil ? 0x6d6a78 : 0xc9ced8, { metalness: 0.45, roughness: 0.4 });
  const trim = mat(evil ? 0xb06a3a : 0xf0c75a, { metalness: 0.5, roughness: 0.4 });
  const bone = mat(0xe8dcc0);
  const sack = (size: number, at: [number, number, number]) => {
    part(figure, 'ball', new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), [size, size, size], at).name = 'sack';
  };
  /** Evil heads get horns, so the sides differ in shape as well as color. */
  const horns = (y: number, spread: number, size: number) => {
    if (!evil) return;
    for (const side of [-1, 1]) part(body, 'cone', bone, [size * 0.3, size * 1.6, size * 0.3], [side * spread, y, 0], [0, 0, -side * 0.6]);
  };
  const legs: THREE.Group[] = [];
  const models: THREE.Object3D[] = [];
  let barWidth = 1.5;
  let barHeight = 2.8;

  if (kind === 'goblin') {
    const green = mat(0x6f9a3a);
    part(body, 'body', cloth, [0.6, 0.9, 0.5], [0, 0.65, 0]);
    part(body, 'ball', green, [0.5, 0.45, 0.45], [0, 1.4, 0]);
    part(body, 'cone', green, [0.16, 0.7, 0.16], [0.65, 1.5, 0], [0, 0, -1.3]);
    part(body, 'cone', green, [0.16, 0.7, 0.16], [-0.65, 1.5, 0], [0, 0, 1.3]);
    arm.position.set(-0.65, 0.95, 0.1);
    part(arm, 'body', wood, [0.2, 1.3, 0.2], [0, 0.3, 0.45], [0.9, 0, 0]);
  } else if (kind === 'ogre') {
    const hide = mat(0xa8744a);
    part(body, 'body', mat(0x4a3428), [1.7, 1.6, 1.4], [0, 1, 0]);
    part(body, 'ball', hide, [1.65, 1.5, 1.35], [0, 2.7, 0]);
    part(body, 'ball', hide, [0.75, 0.75, 0.75], [0, 4.2, 0.5]);
    part(body, 'cone', bone, [0.16, 0.6, 0.16], [0.35, 4.2, 1.1]);
    part(body, 'cone', bone, [0.16, 0.6, 0.16], [-0.35, 4.2, 1.1]);
    part(body, 'ball', hide, [0.55, 1.2, 0.55], [1.75, 2.4, 0.2]);
    arm.position.set(-1.75, 3, 0.2);
    part(arm, 'ball', hide, [0.55, 1.1, 0.55], [0, -0.5, 0.2]);
    part(arm, 'body', mat(0x6b4a2f), [0.7, 3.4, 0.7], [0, 0.2, 1.7], [-2, 0, 0]);
    barWidth = 7;
    barHeight = 5.6 * OGRE.scale;
  } else if (kind === 'brute') {
    // Armored keepers of a fort: broad, with a horned helmet and a great maul.
    const hide = mat(0x7d8a5a);
    const iron = mat(0x5b5a62, { metalness: 0.5, roughness: 0.45 });
    part(body, 'body', cloth, [1.05, 1.3, 0.9], [0, 0.85, 0]);
    part(body, 'ball', iron, [1.15, 1.05, 0.95], [0, 2.1, 0]);
    for (const side of [-1, 1]) {
      part(body, 'ball', iron, [0.6, 0.5, 0.6], [side * 1.15, 2.75, 0]);
      part(body, 'cone', bone, [0.2, 0.8, 0.2], [side * 1.25, 3.3, 0], [0, 0, -side * 0.3]);
      part(body, 'cone', bone, [0.16, 0.9, 0.16], [side * 0.65, 3.75, 0.1], [0, 0, -side * 0.8]);
    }
    part(body, 'ball', hide, [0.55, 0.55, 0.55], [0, 3.2, 0.25]);
    part(body, 'ball', iron, [0.6, 0.42, 0.6], [0, 3.5, 0.15]);
    part(body, 'ball', hide, [0.4, 0.8, 0.4], [1.3, 1.9, 0.2]);
    arm.position.set(-1.3, 2.5, 0.2);
    part(arm, 'ball', hide, [0.42, 0.8, 0.42], [0, -0.4, 0.15]);
    part(arm, 'tube', wood, [0.13, 3.4, 0.13], [0, 0, 1.1], [1.25, 0, 0]);
    part(arm, 'box', iron, [1.5, 0.95, 0.95], [0, 0.5, 2.7], [1.25, 0, 0]);
    barWidth = 3;
    barHeight = 5.1;
  } else if (kind === 'raider') {
    // Hooded riders of nobody: a scarf in the color of whoever sent them, and two curved blades.
    const leather = mat(0x6b4630);
    part(body, 'body', leather, [0.62, 1.2, 0.5], [0, 0.78, 0]);
    part(body, 'box', cloth, [0.95, 1.2, 0.14], [0, 1, -0.5], [0.2, 0, 0]);
    part(body, 'ball', mat(0xd0a070), [0.36, 0.38, 0.36], [0, 1.72, 0]);
    part(body, 'tube', cloth, [0.44, 0.3, 0.44], [0, 1.5, 0]);
    part(body, 'cone', mat(0x3c2c28), [0.5, 0.8, 0.52], [0, 2.05, -0.08], [-0.2, 0, 0]);
    for (const side of [-1, 1]) part(body, 'cone', bone, [0.12, 0.5, 0.12], [side * 0.6, 1.55, 0], [0, 0, -side * 1]);
    part(body, 'box', steel, [0.1, 0.3, 1.3], [0.65, 0.95, 0.65], [-0.35, 0, 0]);
    arm.position.set(-0.62, 1.15, 0.1);
    part(arm, 'tube', wood, [0.07, 0.5, 0.07], [0, 0, 0.2], [1.2, 0, 0]);
    part(arm, 'box', steel, [0.1, 0.32, 1.5], [0, 0.3, 1], [-0.35, 0, 0]);
    barHeight = 3;
  } else if (kind === 'wolfrider') {
    const fur = mat(evil ? 0x4d4650 : 0x8d8a86);
    for (const x of [-0.42, 0.42]) for (const z of [-0.95, 0.95]) part(body, 'tube', fur, [0.17, 1, 0.17], [x, 0.5, z]);
    part(body, 'ball', fur, [0.72, 0.72, 1.55], [0, 1.3, 0]);
    part(body, 'ball', fur, [0.85, 0.85, 0.7], [0, 1.6, 0.9]);
    part(body, 'ball', fur, [0.5, 0.46, 0.55], [0, 1.95, 1.7]);
    part(body, 'box', fur, [0.36, 0.32, 0.7], [0, 1.8, 2.2]);
    for (const side of [-1, 1]) {
      part(body, 'cone', fur, [0.17, 0.5, 0.12], [side * 0.3, 2.45, 1.55]);
      part(body, 'cone', bone, [0.07, 0.3, 0.07], [side * 0.14, 1.58, 2.45], [Math.PI, 0, 0]);
    }
    part(body, 'cone', fur, [0.26, 1.4, 0.26], [0, 1.6, -1.8], [-2.1, 0, 0]);
    part(body, 'box', cloth, [1.5, 0.5, 1], [0, 1.65, -0.1]);
    part(body, 'body', mat(0x6b4630), [0.5, 1, 0.42], [0, 2.4, -0.1]);
    part(body, 'ball', mat(0x6f9a3a), [0.4, 0.38, 0.38], [0, 3.1, -0.05]);
    for (const side of [-1, 1]) part(body, 'cone', mat(0x6f9a3a), [0.12, 0.6, 0.12], [side * 0.5, 3.2, -0.05], [0, 0, -side * 1.2]);
    part(body, 'cone', cloth, [0.38, 0.5, 0.38], [0, 3.45, -0.1]);
    arm.position.set(-0.6, 2.6, 0);
    part(arm, 'tube', wood, [0.08, 2.4, 0.08], [0, 0.1, 0.8], [1.2, 0, 0]);
    part(arm, 'box', steel, [0.12, 0.9, 0.8], [0, 0.6, 1.8]);
    barWidth = 2.4;
    barHeight = 4.3;
  } else if (kind === 'axethrower') {
    // A lanky troll with tusks and a red crest.
    const blue = mat(evil ? 0x5a7a6a : 0x4f86a0);
    part(body, 'body', cloth, [0.6, 0.9, 0.48], [0, 0.75, 0]);
    part(body, 'body', blue, [0.62, 1.3, 0.5], [0, 1.6, 0.1], [0.25, 0, 0]);
    part(body, 'ball', blue, [0.42, 0.46, 0.46], [0, 2.5, 0.35]);
    for (const side of [-1, 1]) {
      part(body, 'cone', bone, [0.1, 0.65, 0.1], [side * 0.28, 2.45, 0.8], [-0.5, 0, -side * 0.3]);
      part(body, 'cone', blue, [0.12, 0.7, 0.12], [side * 0.6, 2.6, 0.25], [0, 0, -side * 1.3]);
    }
    for (let i = 0; i < 4; i++) part(body, 'cone', mat(0xd0502a), [0.16, 0.85 - i * 0.1, 0.24], [0, 3.05 - i * 0.12, 0.35 - i * 0.24], [-0.3 - i * 0.35, 0, 0]);
    part(body, 'box', steel, [0.1, 0.7, 0.6], [0.35, 1.7, -0.45], [0, 0, 0.5]);
    arm.position.set(-0.7, 1.95, 0.25);
    part(arm, 'ball', blue, [0.2, 0.6, 0.2], [0, -0.3, 0.15]);
    part(arm, 'tube', wood, [0.08, 1.5, 0.08], [0, 0, 0.6], [1, 0, 0]);
    part(arm, 'box', steel, [0.12, 0.8, 0.65], [0, 0.4, 1.1]);
    barWidth = 1.9;
    barHeight = 3.9;
  } else if (kind === 'mauler') {
    const hide = mat(evil ? 0x8a6a7a : 0xb08050);
    part(body, 'body', cloth, [1.4, 1.4, 1.15], [0, 0.95, 0]);
    part(body, 'ball', hide, [1.45, 1.35, 1.2], [0, 2.45, 0]);
    part(body, 'box', mat(0x5a4030), [0.4, 2.6, 2.5], [0, 2.5, 0], [0, 0, 0.7]);
    part(body, 'ball', hide, [0.68, 0.66, 0.68], [0, 3.8, 0.45]);
    part(body, 'ball', steel, [0.72, 0.42, 0.72], [0, 4.15, 0.4]);
    for (const side of [-1, 1]) part(body, 'cone', bone, [0.14, 0.5, 0.14], [side * 0.32, 3.75, 1.05]);
    part(body, 'ball', steel, [0.85, 0.6, 0.8], [1.4, 3.2, 0.1]);
    part(body, 'ball', hide, [0.5, 1.05, 0.5], [1.6, 2.2, 0.2]);
    arm.position.set(-1.55, 2.9, 0.2);
    part(arm, 'ball', hide, [0.5, 1, 0.5], [0, -0.5, 0.2]);
    part(arm, 'body', wood, [0.6, 3, 0.6], [0, 0.2, 1.6], [-2, 0, 0]);
    for (const a of [0, 1.6, 3.1, 4.7]) part(arm, 'cone', steel, [0.16, 0.6, 0.16], [Math.cos(a) * 0.65, 0.75 + Math.sin(a) * 0.5, 2.5], [0, 0, a - Math.PI / 2]);
    barWidth = 3.4;
    barHeight = 5.6;
  } else if (kind === 'worker') {
    part(body, 'body', cloth, [0.5, 0.9, 0.42], [0, 0.6, 0]);
    part(body, 'ball', skin, [0.36, 0.36, 0.36], [0, 1.35, 0]);
    part(body, 'cone', mat(evil ? 0x6a5a48 : 0xcdb26a), [0.62, 0.35, 0.62], [0, 1.68, 0]);
    sack(0.42, [0, 1, -0.6]);
    arm.position.set(-0.5, 0.95, 0.1);
    part(arm, 'tube', wood, [0.06, 1.1, 0.06], [0, 0.25, 0.4], [0.9, 0, 0]);
    part(arm, 'box', steel, [0.14, 0.22, 0.6], [0, 0.6, 0.85]);
    barWidth = 1.3;
    barHeight = 2.4;
  } else if (kind === 'spearman') {
    part(body, 'body', cloth, [0.55, 1.15, 0.46], [0, 0.75, 0]);
    part(body, 'tube', trim, [0.5, 0.14, 0.42], [0, 1, 0]);
    part(body, 'ball', skin, [0.36, 0.38, 0.36], [0, 1.7, 0]);
    part(body, 'tube', steel, [0.6, 0.1, 0.6], [0, 1.92, 0]);
    part(body, 'cone', steel, [0.34, 0.4, 0.34], [0, 2.12, 0]);
    horns(2.1, 0.4, 0.35);
    arm.position.set(-0.6, 1.15, 0.1);
    part(arm, 'tube', wood, [0.07, 4.2, 0.07], [0, 0.35, 0.8], [1.15, 0, 0]);
    part(arm, 'cone', steel, [0.2, 0.75, 0.2], [0, 1.3, 2.9], [1.15, 0, 0]);
    barHeight = 3;
  } else if (kind === 'cavalry') {
    const coat = mat(evil ? 0x3d3440 : 0x8a5a36);
    const mane = mat(evil ? 0xb8323a : 0x4a3020);
    for (const x of [-0.38, 0.38]) for (const z of [-0.95, 0.95]) part(body, 'tube', coat, [0.16, 1.1, 0.16], [x, 0.55, z]);
    part(body, 'ball', coat, [0.68, 0.68, 1.5], [0, 1.4, 0]);
    part(body, 'box', coat, [0.42, 1.3, 0.55], [0, 2.1, 1.35], [0.5, 0, 0]);
    part(body, 'box', coat, [0.4, 0.45, 0.95], [0, 2.65, 1.85], [0.25, 0, 0]);
    part(body, 'box', mane, [0.14, 1.2, 0.35], [0, 2.35, 1.1], [0.5, 0, 0]);
    part(body, 'cone', mane, [0.2, 1.1, 0.2], [0, 1.4, -1.6], [2.5, 0, 0]);
    part(body, 'box', cloth, [1.42, 0.7, 1.1], [0, 1.6, -0.1]);
    part(body, 'body', steel, [0.5, 1, 0.42], [0, 2.5, -0.1]);
    part(body, 'ball', skin, [0.34, 0.36, 0.34], [0, 3.2, -0.1]);
    part(body, 'cone', steel, [0.42, 0.55, 0.42], [0, 3.5, -0.1]);
    horns(3.5, 0.42, 0.4);
    arm.position.set(-0.6, 2.6, 0);
    part(arm, 'tube', wood, [0.09, 3.6, 0.09], [0, -0.1, 1.1], [1.45, 0, 0]);
    part(arm, 'cone', steel, [0.2, 0.6, 0.2], [0, 0.15, 3.1], [1.45, 0, 0]);
    barWidth = 2.1;
    barHeight = 4.4;
  } else if (kind === 'archer' || kind === 'lookout') {
    part(body, 'body', mat(evil ? 0x4a3a4a : team === 'neutral' ? 0x6b4630 : 0x4f7a4a), [0.5, 1.15, 0.42], [0, 0.75, 0]);
    part(body, 'ball', skin, [0.34, 0.36, 0.34], [0, 1.65, 0]);
    part(body, 'cone', cloth, [0.46, 0.75, 0.46], [0, 1.95, -0.08], [-0.25, 0, 0]);
    part(body, 'tube', wood, [0.16, 0.9, 0.16], [0.2, 1.2, -0.45], [0, 0, 0.4]);
    arm.position.set(-0.4, 1.2, 0.3);
    for (const side of [-1, 1]) part(arm, 'box', wood, [0.09, 0.85, 0.12], [0, side * 0.36, 0.32], [side * 0.45, 0, 0]);
    barHeight = 2.9;
  } else if (kind === 'ram') {
    part(body, 'box', wood, [1.8, 0.3, 3], [0, 0.75, 0]);
    for (const side of [-1, 1]) {
      part(body, 'box', cloth, [1.35, 0.14, 3.1], [side * 0.5, 2.1, 0], [0, 0, -side * 0.75]);
      for (const z of [-1, 1]) {
        part(body, 'tube', mat(0x4d3823), [0.5, 0.22, 0.5], [side * 1.05, 0.5, z], [0, 0, Math.PI / 2]);
        part(body, 'box', wood, [0.16, 1.4, 0.16], [side * 0.8, 1.4, z]);
      }
    }
    arm.position.set(0, 1.25, 0);
    part(arm, 'tube', mat(0x5d4128), [0.3, 3.4, 0.3], [0, 0, 0.7], [Math.PI / 2, 0, 0]);
    part(arm, 'cone', steel, [0.42, 0.8, 0.42], [0, 0, 2.7], [Math.PI / 2, 0, 0]);
    barWidth = 2.4;
    barHeight = 3.6;
  } else if (kind in PETS) {
    buildPet(kind as Exclude<PetKind, 'wolf'>, { body, arm, cloth, legs, models });
    barWidth = 1.4;
    barHeight = 2.9;
  }
  bake(body);
  bake(arm);
  for (const leg of legs) { bake(leg); body.add(leg); }
  for (const m of models) body.add(m);
  return { figure, barWidth, barHeight };
}

/** A large node never runs out, so it only has a full look. Pale stones around its foot tell it apart. */
function largeNode(n: NodeSpot, full: THREE.Group, evilSide: boolean) {
  const pale = mat(evilSide ? 0x9a8fa6 : 0xd8d2bf);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    part(full, 'rock', pale, [0.5, 0.45 + (i % 3) * 0.2, 0.5], [Math.cos(a) * n.radius, 0.25, Math.sin(a) * n.radius], [0, a, 0]);
  }
  if (n.res === 'wood') {
    const bark = mat(0x6b4a2f);
    const leaves = [mat(evilSide ? 0x5d4a6b : 0x2f7a3d), mat(evilSide ? 0x72587f : 0x3b9149)];
    part(full, 'body', bark, [1.25, 6, 1.25], [0, 3, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      part(full, 'cone', bark, [0.5, 2.6, 0.5], [Math.cos(a) * 1.4, 0.5, Math.sin(a) * 1.4], [Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1]);
      part(full, 'ball', leaves[i % 2], [1.9, 1.5, 1.9], [Math.cos(a) * 1.9, 6.2 + (i % 2) * 0.7, Math.sin(a) * 1.9]);
    }
    part(full, 'ball', leaves[1], [2.3, 2, 2.3], [0, 8, 0]);
  } else if (n.res === 'food') {
    const bush = mat(evilSide ? 0x4d5a3a : 0x4c9a3f);
    const berry = mat(RES_COLOR.food, { emissive: RES_COLOR.food, emissiveIntensity: 0.25 });
    part(full, 'ball', bush, [1.9, 2.4, 1.9], [0, 1.6, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      part(full, 'ball', bush, [1.3, 1.25, 1.3], [Math.cos(a) * 1.6, 1, Math.sin(a) * 1.6]);
    }
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const up = (i % 5) / 5;
      const r = 2.75 - up * 1.5;
      part(full, 'ball', berry, [0.32, 0.32, 0.32], [Math.cos(a) * r, 1.1 + up * 2.6, Math.sin(a) * r]);
    }
  } else {
    const gold = mat(RES_COLOR.gold, { metalness: 0.5, roughness: 0.35, emissive: 0x7a5200, emissiveIntensity: 0.5 });
    part(full, 'rock', mat(0x77716c), [2.7, 3, 2.7], [0, 1.5, 0]);
    part(full, 'rock', mat(0x68635f), [1.8, 1.7, 1.8], [1.6, 0.8, 0.8]);
    part(full, 'rock', mat(0x68635f), [1.6, 2.1, 1.6], [-1.5, 1, -0.7]);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const up = (i % 4) / 4;
      const r = 2.7 - up * 1.4;
      part(full, 'rock', gold, [0.6, 0.85, 0.6], [Math.cos(a) * r, 1 + up * 3, Math.sin(a) * r], [a, a, 0]);
    }
  }
}

/** A resource node with a full look and a spent look. */
export function nodeModel(n: NodeSpot): { root: THREE.Group; full: THREE.Group; spent: THREE.Group } {
  const root = new THREE.Group();
  const full = new THREE.Group();
  const spent = new THREE.Group();
  root.add(full, spent);
  root.position.set(n.x, 0, n.z);
  root.rotation.y = n.id * 1.7;
  const evilSide = n.x > n.z;
  if (n.endless) { largeNode(n, full, evilSide); bake(full); return { root, full, spent }; }
  if (n.res === 'wood') {
    const leaf = mat(evilSide ? 0x5d4a6b : 0x2f7a3d);
    const leaf2 = mat(evilSide ? 0x72587f : 0x3b9149);
    const tall = 1 + (n.id % 3) * 0.12;
    part(full, 'tube', mat(0x6b4a2f), [0.3, 1.6, 0.3], [0, 0.8, 0]);
    part(full, 'cone', leaf, [1.7, 2.3 * tall, 1.7], [0, 2.3, 0]);
    part(full, 'cone', leaf2, [1.25, 2 * tall, 1.25], [0, 3.6, 0]);
    part(full, 'cone', leaf, [0.8, 1.6 * tall, 0.8], [0, 4.8, 0]);
    part(spent, 'tube', mat(0x8a6440), [0.38, 0.5, 0.38], [0, 0.25, 0]);
  } else if (n.res === 'food') {
    const bush = mat(evilSide ? 0x4d5a3a : 0x4c9a3f);
    const berry = mat(RES_COLOR.food, { emissive: RES_COLOR.food, emissiveIntensity: 0.25 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const at: [number, number, number] = [Math.cos(a) * 0.9, 0.7, Math.sin(a) * 0.9];
      part(full, 'ball', bush, [0.95, 0.85, 0.95], at);
      part(spent, 'ball', mat(0x6b6040), [0.5, 0.3, 0.5], [at[0], 0.2, at[2]]);
      for (let k = 0; k < 4; k++) {
        const b = a + (k - 1.5) * 0.6;
        part(full, 'ball', berry, [0.2, 0.2, 0.2], [Math.cos(b) * 1.6, 0.7 + (k % 2) * 0.55, Math.sin(b) * 1.6]);
      }
    }
  } else {
    const gold = mat(RES_COLOR.gold, { metalness: 0.5, roughness: 0.35, emissive: 0x7a5200, emissiveIntensity: 0.5 });
    const size = n.radius;
    for (const g of [full, spent]) {
      part(g, 'rock', mat(0x77716c), [size, size * 0.8, size], [0, size * 0.4, 0]);
      part(g, 'rock', mat(0x68635f), [size * 0.6, size * 0.5, size * 0.6], [size * 0.7, 0.4, size * 0.3]);
    }
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4;
      const r = size * (0.5 + (i % 3) * 0.2);
      part(full, 'rock', gold, [0.45, 0.6, 0.45], [Math.cos(a) * r, size * (1.15 - (i % 3) * 0.25), Math.sin(a) * r]);
    }
  }
  bake(full);
  bake(spent);
  return { root, full, spent };
}

export interface BuildingModel { root: THREE.Group; body: THREE.Group; bar: Bar; height: number }

/** `holds` is what lies in a resource camp. */
export function buildingModel(kind: BuildingKind, team: Building['team'], holds: Resource | null = null): BuildingModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const evil = team === 'evil';
  const stone = mat(evil ? 0x4b4048 : 0xcfc8b8);
  const dark = mat(evil ? 0x3a3138 : 0xa9a294);
  const free = team === 'neutral';
  const roof = mat(free ? 0x8d8779 : TEAM_COLOR[team]);
  const wood = mat(evil ? 0x4d3a30 : 0x8a6440);
  const glowColor = evil ? 0xff5a3a : 0xffe9a0;
  const glow = mat(glowColor, { emissive: glowColor, emissiveIntensity: 0.9 });
  let height = 6;
  if (kind === 'keep') {
    const r = 6;
    part(body, 'tube', dark, [r, 0.8, r], [0, 0.4, 0]);
    part(body, 'body', stone, [r * 0.55, 6, r * 0.55], [0, 3.6, 0]);
    part(body, 'cone', roof, [r * 0.55, 3.6, r * 0.55], [0, 8.4, 0]);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const x = Math.cos(a) * r * 0.72;
      const z = Math.sin(a) * r * 0.72;
      part(body, 'tube', stone, [0.9, 4, 0.9], [x, 2.4, z]);
      part(body, 'cone', roof, [1.2, evil ? 3 : 1.8, 1.2], [x, evil ? 5.9 : 5.3, z]);
    }
    part(body, 'ball', glow, [0.6, 0.6, 0.6], [0, 10.7, 0]);
    height = 17;
  } else if (kind === 'tower') {
    part(body, 'tube', dark, [2.6, 0.7, 2.6], [0, 0.35, 0]);
    part(body, 'body', stone, [2, 6.4, 2], [0, 3.6, 0]);
    part(body, 'tube', dark, [2, 0.9, 2], [0, 7, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      part(body, 'box', stone, [0.7, 0.9, 0.7], [Math.cos(a) * 1.6, 7.8, Math.sin(a) * 1.6], [0, -a, 0]);
    }
    part(body, 'cone', roof, [1.4, evil ? 3 : 2, 1.4], [0, evil ? 9.6 : 9.2, 0]);
    part(body, 'ball', glow, [0.45, 0.45, 0.45], [0, evil ? 11.2 : 10.4, 0]);
    height = 12.4;
  } else if (kind === 'wizard') {
    // An open platform, with the wizard standing on top.
    const robe = mat(evil ? 0x5a1f3a : 0x3a3f9a);
    part(body, 'tube', dark, [3, 0.8, 3], [0, 0.4, 0]);
    part(body, 'body', stone, [2.1, 7.4, 2.1], [0, 4.2, 0]);
    part(body, 'tube', roof, [1.75, 0.5, 1.75], [0, 5.6, 0]);
    part(body, 'tube', dark, [2.5, 0.6, 2.5], [0, 8.1, 0]);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      part(body, 'cone', evil ? dark : stone, [0.35, evil ? 1.7 : 1, 0.35], [Math.cos(a) * 2.2, evil ? 9.2 : 8.9, Math.sin(a) * 2.2]);
    }
    // An unclaimed tower only has its crystal. The wizard arrives with whoever claims it.
    if (free) part(body, 'rock', glow, [0.9, 1.5, 0.9], [0, 10.2, 0]);
    else {
      part(body, 'body', robe, [1, 2.4, 1], [0, 9.6, 0]);
      part(body, 'ball', mat(evil ? 0x8aa06a : 0xe2b48c), [0.5, 0.5, 0.5], [0, 11.1, 0]);
      part(body, 'cone', mat(0xf0ece0), [0.36, 0.9, 0.3], [0, 10.6, 0.4], [Math.PI, 0, 0]);
      part(body, 'tube', robe, [1, 0.12, 1], [0, 11.45, 0]);
      part(body, 'cone', robe, [0.62, 1.7, 0.62], [0, 12.3, 0]);
      part(body, 'tube', wood, [0.1, 3.6, 0.1], [1.15, 10.3, 0.4]);
      part(body, 'ball', glow, [0.5, 0.5, 0.5], [1.15, 12.4, 0.4]);
    }
    height = 14.6;
  } else if (kind === 'mercs' || kind === 'raiders') {
    // Tents around a fire, under the flag of whoever holds the camp.
    const hide = mat(kind === 'mercs' ? 0xb08a5a : 0x7a3f30);
    const flag = free ? mat(0xd8cbb4) : roof;
    part(body, 'tube', mat(0x6b5a44), [3, 0.16, 3], [0, 0.08, 0]);
    for (const [x, z, s, a] of kind === 'mercs' ? [[-1.2, -0.9, 1.5, 0.5], [1.5, -0.8, 1.15, 2.1]] : [[0, -1.2, 1.5, 0], [-1.9, 0.5, 0.9, 1.9], [1.9, 0.5, 0.9, 1]]) {
      part(body, 'cone', hide, [s, s * 2, s], [x, s, z], [0, a, 0]);
      part(body, 'cone', flag, [s * 0.42, s * 0.8, s * 0.42], [x, s * 1.64, z], [0, a, 0]);
      for (const t of [0, 2.1, 4.2]) part(body, 'tube', wood, [0.07, 0.9, 0.07], [x + Math.cos(t) * 0.14, s * 2.15, z + Math.sin(t) * 0.14], [Math.sin(t) * 0.35, 0, -Math.cos(t) * 0.35]);
    }
    part(body, 'ball', mat(0xff8a3a, { emissive: 0xff6a1a, emissiveIntensity: 1 }), [0.4, 0.55, 0.4], [0.1, 0.45, 1.5]);
    for (const a of [0.3, 1.8]) part(body, 'tube', wood, [0.14, 1.6, 0.14], [0.1, 0.25, 1.5], [Math.PI / 2, 0, a]);
    part(body, 'tube', wood, [0.12, 6.4, 0.12], [kind === 'mercs' ? 0.3 : 0, 3.2, -0.2]);
    if (kind === 'mercs') {
      part(body, 'box', flag, [1.9, 1.2, 0.08], [1.3, 5.6, -0.2]);
      part(body, 'ball', mat(RES_COLOR.gold, { metalness: 0.5, roughness: 0.35 }), [0.34, 0.34, 0.1], [1.3, 5.6, -0.15]);
      part(body, 'box', wood, [1.2, 0.7, 0.8], [2, 0.5, 1.4]);
    } else {
      // Horns and crossed blades instead of a coin.
      const bone = mat(0xe8dcc0);
      part(body, 'ball', bone, [0.5, 0.5, 0.45], [0, 6.2, -0.1]);
      for (const side of [-1, 1]) {
        part(body, 'cone', bone, [0.18, 1.3, 0.18], [side * 0.85, 6.6, -0.1], [0, 0, -side * 0.9]);
        part(body, 'box', flag, [0.55, 2, 0.08], [side * 0.45, 4.7, 0], [0, 0, side * 0.12]);
      }
    }
    height = 7.6;
  } else if (kind === 'supplies') {
    // An open shed with its goods piled in front. They are gone once a team has been paid.
    const flag = free ? mat(0xd8cbb4) : roof;
    const goods = mat(RES_COLOR[holds ?? 'food'], holds === 'gold' ? { metalness: 0.5, roughness: 0.35, emissive: 0x7a5200, emissiveIntensity: 0.5 } : {});
    part(body, 'tube', mat(0x6b5a44), [3, 0.16, 3], [0, 0.08, 0]);
    for (const x of [-1, 1]) for (const z of [-2.1, -0.3]) part(body, 'tube', wood, [0.15, z < -1 ? 2.6 : 3.2, 0.15], [x * 1.8, z < -1 ? 1.3 : 1.6, z]);
    part(body, 'box', flag, [4.4, 0.2, 2.8], [0, 3.05, -1.2], [-0.3, 0, 0]);
    part(body, 'box', wood, [3.6, 1.6, 0.15], [0, 0.9, -2.1]);
    part(body, 'tube', wood, [0.12, 6.4, 0.12], [2.3, 3.2, 0.4]);
    part(body, 'box', flag, [0.08, 1.2, 1.9], [2.3, 5.6, 1.4]);
    part(body, 'ball', goods, [0.1, 0.4, 0.4], [2.36, 5.6, 1.4]);
    for (const [x, z] of [[-1.3, -1.2], [0, -1.3], [1.2, -1.1]]) part(body, 'box', wood, [1, 0.8, 0.9], [x, 0.55, z]);
    if (free) {
      if (holds === 'wood') for (const [x, y] of [[-0.9, 0.5], [0, 0.5], [0.9, 0.5], [-0.45, 1.2], [0.45, 1.2], [0, 1.9]]) part(body, 'tube', goods, [0.42, 2.4, 0.42], [x, y, 1.1], [Math.PI / 2, 0, 0]);
      else for (let i = 0; i < 11; i++) {
        const ring = i < 6 ? 0 : i < 10 ? 1 : 2;
        const a = i * 1.1 + ring;
        const r = [1.05, 0.6, 0][ring];
        part(body, holds === 'gold' ? 'rock' : 'ball', goods, [0.52, 0.5, 0.52], [Math.cos(a) * r, 0.5 + ring * 0.65, 1.1 + Math.sin(a) * r]);
      }
    }
    height = 7.6;
  } else if (kind === 'guardhouse') {
    const timber = mat(evil ? 0x5d463c : 0x7b5836);
    const flag = free ? mat(0xd8cbb4) : roof;
    part(body, 'tube', dark, [3.2, 0.5, 3.2], [0, 0.25, 0]);
    part(body, 'box', stone, [4, 2.6, 4], [0, 1.6, 0]);
    part(body, 'box', timber, [4.6, 2, 4.6], [0, 3.8, 0]);
    part(body, 'cone', flag, [3.9, 2.4, 3.9], [0, 6, 0]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) part(body, 'tube', timber, [0.26, 5.2, 0.26], [x * 2.1, 2.7, z * 2.1]);
    for (const a of [0, 1, 2, 3]) {
      const [x, z] = [Math.sin((a * Math.PI) / 2), Math.cos((a * Math.PI) / 2)];
      part(body, 'box', glow, [0.7, 0.7, 0.7], [x * 2.05, 3.9, z * 2.05]);
      part(body, 'box', a % 2 ? stone : timber, [a % 2 ? 0.4 : 1.4, 1.9, a % 2 ? 1.4 : 0.4], [x * 1.95, 1.4, z * 1.95]);
    }
    part(body, 'tube', timber, [0.13, 3.4, 0.13], [0, 8.4, 0]);
    part(body, 'box', flag, [2.2, 1.3, 0.08], [1.15, 9.3, 0]);
    part(body, 'ball', mat(RES_COLOR.gold, { metalness: 0.5, roughness: 0.35 }), [0.38, 0.38, 0.1], [1.15, 9.3, 0]);
    height = 10.6;
  } else if (kind === 'barracks') {
    part(body, 'box', dark, [7.4, 0.6, 6.4], [0, 0.3, 0]);
    part(body, 'box', stone, [6.4, 3, 5.2], [0, 2, 0]);
    for (const side of [-1, 1]) part(body, 'box', roof, [4.2, 0.4, 6], [side * 1.7, 4.3, 0], [0, 0, -side * 0.62]);
    part(body, 'box', wood, [1.6, 2.1, 0.3], [0, 1.6, 2.65]);
    part(body, 'tube', wood, [0.12, 4.5, 0.12], [3, 5, 2.4]);
    part(body, 'box', roof, [0.1, 1.2, 1.8], [3, 6.5, 1.4]);
    height = 8;
  } else if (kind === 'workshop') {
    part(body, 'box', dark, [7.4, 0.6, 6.4], [0, 0.3, 0]);
    part(body, 'box', wood, [5.8, 2.8, 4.6], [-0.4, 1.9, -0.4]);
    part(body, 'box', roof, [6.6, 0.4, 5.6], [-0.4, 3.7, -0.4], [0.18, 0, 0]);
    part(body, 'tube', stone, [0.75, 4.6, 0.75], [2.4, 3, -1.8]);
    part(body, 'ball', glow, [0.5, 0.35, 0.5], [2.4, 5.4, -1.8]);
    part(body, 'tube', wood, [1.3, 0.3, 1.3], [2.9, 1.7, 2.6], [Math.PI / 2, 0, 0.3]);
    height = 7.4;
  } else {
    part(body, 'tube', dark, [3.2, 0.5, 3.2], [0, 0.25, 0]);
    part(body, 'box', wood, [4, 2.2, 3.2], [0, 1.5, -0.3]);
    for (const side of [-1, 1]) part(body, 'box', roof, [2.7, 0.3, 3.8], [side * 1.05, 3.1, -0.3], [0, 0, -side * 0.6]);
    part(body, 'ball', mat(RES_COLOR.food), [0.5, 0.5, 0.5], [-1.4, 0.8, 1.9]);
    part(body, 'tube', mat(RES_COLOR.wood), [0.35, 1.8, 0.35], [0, 0.8, 2], [0, 0, Math.PI / 2]);
    part(body, 'rock', mat(RES_COLOR.gold), [0.5, 0.5, 0.5], [1.5, 0.8, 1.9]);
    height = 5.8;
  }
  bake(body);
  if (kind === 'keep') body.scale.setScalar(BUILDINGS.keep.radius / 6);
  const bar = healthBar(kind === 'keep' ? 10 : 5, evil ? 0xe0524a : 0x5fd06c);
  bar.group.position.y = height;
  root.add(body, bar.group);
  return { root, body, bar, height };
}
