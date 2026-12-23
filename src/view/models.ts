// Placeholder shapes. Step 4 swaps these for real creatures; nothing else needs to change.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, HERO, OGRE, type BuildingKind, type Resource } from '../sim/balance';
import type { Unit } from '../sim/game';
import type { NodeSpot, Team } from '../sim/map';
import { fogged } from './sight';

export const TEAM_COLOR: Record<Team, number> = { good: 0x3f78d8, evil: 0xb8323a };
export const RES_COLOR: Record<Resource, number> = { food: 0xe0506a, wood: 0xa8743c, gold: 0xf4c542 };

const materials = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  const key = color + JSON.stringify(extra);
  let m = materials.get(key);
  if (!m) materials.set(key, (m = fogged(new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, ...extra }))));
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

function part(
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

/** Joins the still parts of a model, so a busy map stays quick to draw. */
function bake(group: THREE.Group) {
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const child of [...group.children] as THREE.Mesh[]) {
    child.updateMatrix();
    const geo = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()).applyMatrix4(child.matrix);
    const m = child.material as THREE.Material;
    byMaterial.set(m, [...(byMaterial.get(m) ?? []), geo]);
    group.remove(child);
  }
  for (const [material, parts] of byMaterial) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export interface Bar { group: THREE.Group; set(share: number): void }
function healthBar(width: number, color: number): Bar {
  const group = new THREE.Group();
  const plane = new THREE.PlaneGeometry(1, 1);
  const paint = (c: number) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, toneMapped: false });
  const back = new THREE.Mesh(plane, paint(0x14110f));
  back.scale.set(width + 0.16, 0.42, 1);
  back.renderOrder = 10;
  const fill = new THREE.Mesh(plane, paint(color));
  fill.renderOrder = 11;
  group.add(back, fill);
  return {
    group,
    set(share) {
      const w = Math.max(0.001, width * Math.min(1, share));
      fill.scale.set(w, 0.26, 1);
      fill.position.x = (w - width) / 2;
    },
  };
}

export interface UnitModel {
  root: THREE.Group;
  figure: THREE.Group;
  arm: THREE.Group;
  bar: Bar;
  sack?: THREE.Mesh;
}

interface Template { figure: THREE.Group; barWidth: number; barHeight: number }
const templates = new Map<string, Template>();

/** Units of one kind and team share their shapes, so large armies stay cheap to draw. */
export function unitModel(u: Unit): UnitModel {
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
  return { root, figure, arm: figure.getObjectByName('arm') as THREE.Group, bar, sack };
}

function buildTemplate(kind: Unit['kind'], team: Unit['team']): Template {
  const figure = new THREE.Group();
  const body = new THREE.Group();
  const arm = new THREE.Group();
  arm.name = 'arm';
  figure.add(body, arm);
  const evil = team === 'evil';
  const cloth = mat(team === 'neutral' ? 0x5a4030 : TEAM_COLOR[team]);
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
  } else if (kind === 'footman') {
    part(body, 'body', cloth, [0.6, 1.1, 0.5], [0, 0.75, 0]);
    part(body, 'body', steel, [0.55, 0.5, 0.46], [0, 1.3, 0]);
    part(body, 'ball', skin, [0.36, 0.38, 0.36], [0, 1.85, 0]);
    part(body, evil ? 'ball' : 'cone', steel, [0.44, 0.45, 0.44], [0, 2.15, 0]);
    horns(2.3, 0.45, 0.4);
    part(body, 'tube', cloth, [0.55, 0.12, 0.55], [0.6, 1.1, 0.35], [Math.PI / 2, 0, 0]);
    arm.position.set(-0.62, 1.2, 0.1);
    part(arm, 'box', steel, [0.1, 1.4, 0.2], [0, 0.45, 0.6], [0.8, 0, 0]);
    barHeight = 3.1;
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
  } else if (kind === 'archer') {
    part(body, 'body', mat(evil ? 0x4a3a4a : 0x4f7a4a), [0.5, 1.15, 0.42], [0, 0.75, 0]);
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
  } else {
    part(body, 'body', cloth, [0.95, 1.7, 0.75], [0, 1.05, 0]);
    part(body, 'body', steel, [0.85, 0.8, 0.7], [0, 1.95, 0]);
    part(body, 'ball', trim, [0.42, 0.36, 0.42], [0.85, 2.2, 0]);
    part(body, 'ball', trim, [0.42, 0.36, 0.42], [-0.85, 2.2, 0]);
    part(body, 'ball', skin, [0.45, 0.48, 0.45], [0, 2.75, 0]);
    part(body, 'cone', steel, [0.55, 0.75, 0.55], [0, 3.2, 0]);
    horns(3.25, 0.6, 0.55);
    part(body, 'box', cloth, [1.3, 1.9, 0.08], [0, 1.35, -0.72], [0.16, 0, 0]);
    part(body, 'tube', trim, [0.7, 0.16, 0.7], [0.95, 1.5, 0.5], [Math.PI / 2, 0, 0]);
    arm.position.set(-0.95, 1.9, 0.1);
    part(arm, 'box', steel, [0.16, 2.3, 0.32], [0, 0.75, 0.95], [0.8, 0, 0]);
    part(arm, 'box', trim, [0.6, 0.14, 0.3], [0, 0.05, 0.25], [0.8, 0, 0]);
    sack(0.5, [0, 2, -1.05]);
    barWidth = 4;
    barHeight = 4.1 * HERO.scale;
  }
  bake(body);
  bake(arm);
  return { figure, barWidth, barHeight };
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
    for (let i = 0; i < (n.rich ? 9 : 5); i++) {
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

export function buildingModel(kind: BuildingKind, team: Team): BuildingModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const evil = team === 'evil';
  const stone = mat(evil ? 0x4b4048 : 0xcfc8b8);
  const dark = mat(evil ? 0x3a3138 : 0xa9a294);
  const roof = mat(TEAM_COLOR[team]);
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
    part(body, 'body', robe, [1, 2.4, 1], [0, 9.6, 0]);
    part(body, 'ball', mat(evil ? 0x8aa06a : 0xe2b48c), [0.5, 0.5, 0.5], [0, 11.1, 0]);
    part(body, 'cone', mat(0xf0ece0), [0.36, 0.9, 0.3], [0, 10.6, 0.4], [Math.PI, 0, 0]);
    part(body, 'tube', robe, [1, 0.12, 1], [0, 11.45, 0]);
    part(body, 'cone', robe, [0.62, 1.7, 0.62], [0, 12.3, 0]);
    part(body, 'tube', wood, [0.1, 3.6, 0.1], [1.15, 10.3, 0.4]);
    part(body, 'ball', glow, [0.5, 0.5, 0.5], [1.15, 12.4, 0.4]);
    height = 14.6;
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

/** A shallow pool of light in the corner of each base. Heroes can stand in it. */
export function fountainModel(team: Team): { root: THREE.Group; water: THREE.Mesh } {
  const root = new THREE.Group();
  const evil = team === 'evil';
  const stone = mat(evil ? 0x5d4f5a : 0xd8d0bd);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(8, 0.55, 6, 24).rotateX(Math.PI / 2), stone);
  rim.position.y = 0.15;
  rim.castShadow = rim.receiveShadow = true;
  const color = evil ? 0xff6a8a : 0x7fe6ff;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(8, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  water.position.y = 0.09;
  const props = new THREE.Group();
  const crystal = mat(color, { emissive: color, emissiveIntensity: 0.7 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    part(props, 'tube', stone, [0.9, 1.8, 0.9], [Math.cos(a) * 8, 0.9, Math.sin(a) * 8]);
    part(props, 'cone', crystal, [0.6, 2, 0.6], [Math.cos(a) * 8, 2.8, Math.sin(a) * 8]);
  }
  bake(props);
  root.add(rim, water, props);
  return { root, water };
}
