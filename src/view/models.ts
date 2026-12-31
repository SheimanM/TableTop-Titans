// Placeholder shapes. Step 4 swaps these for real creatures; nothing else needs to change.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HERO, OGRE, SOLDIERS, type BuildingKind, type MercKind, type Resource, type SoldierKind } from '../sim/balance';
import type { Building, Unit } from '../sim/game';
import type { NodeSpot, Team } from '../sim/map';
import { PETS, type PetKind, type WardenId } from '../sim/wardens';
import { buildingBody, buildingHeight, isBuilt } from './buildings';
import { buildPet } from './figures';
import { Pup } from './pack';
import { fogged } from './sight';
import { soldierLook, Troop3D } from './troops';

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
  if (o instanceof THREE.Mesh && !SHARED.has(o.geometry) && !isBuilt(o.geometry)) o.geometry.dispose();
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
  const kind = u.kind === 'lookout' ? 'archer' : u.kind;
  const look = u.kind === 'hero' ? u.warden : kind in SOLDIERS ? soldierLook(kind as SoldierKind, u.team) : null;
  if (look) {
    const hero = u.kind === 'hero';
    const troop = new Troop3D(look, u.team, u.id);
    const color = u.team === 'good' ? 0x5fd06c : u.team === 'evil' ? 0xe0524a : 0xe3a63a;
    const bar = hero ? wardenBar(color) : healthBar(troop.bar[0], color);
    bar.group.position.y = hero ? HERO_BAR.height + troop.high : troop.bar[1];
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
  const t = templateOf(u.kind, u.team);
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

/** The same of someone for hire. */
export const mercFigure = (kind: MercKind): THREE.Group => new Troop3D(soldierLook(kind, 'good'), 'good', 0).root;

function templateOf(kind: Unit['kind'], team: Unit['team']): Template {
  const key = kind + team;
  let t = templates.get(key);
  if (!t) templates.set(key, (t = buildTemplate(kind, team)));
  return t;
}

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
  const bone = mat(0xe8dcc0);
  const sack = (size: number, at: [number, number, number]) => {
    part(figure, 'ball', new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }), [size, size, size], at).name = 'sack';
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

/** `holds` is what lies in a resource camp. The shapes are in buildings.ts. */
export function buildingModel(kind: BuildingKind, team: Building['team'], holds: Resource | null = null, level = 0): BuildingModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.add(buildingBody(kind, team, holds, level));
  const height = buildingHeight(kind);
  const bar = healthBar(kind === 'keep' ? 10 : 5, team === 'evil' ? 0xe0524a : 0x5fd06c);
  bar.group.position.y = height;
  root.add(body, bar.group);
  return { root, body, bar, height };
}
