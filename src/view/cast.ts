// Who can turn up in a match, so that only their models are loaded and rehearsed.

import { BOSSES, BOSS_CAMP, BUILDINGS, SOLDIERS, type SoldierKind } from '../sim/balance';
import type { GameState, MonsterKind } from '../sim/game';
import { CAMPS } from '../sim/map';
import { WARDEN_IDS, type WardenId } from '../sim/wardens';
import { soldierLook, workerLook, type LookId } from './troops';

export interface Cast { wardens: readonly WardenId[]; soldiers: readonly SoldierKind[]; monsters: readonly MonsterKind[] }

export const EVERYONE: Cast = { wardens: WARDEN_IDS, soldiers: Object.keys(SOLDIERS) as SoldierKind[], monsters: ['goblin', 'brute', ...Object.keys(BOSSES)] as MonsterKind[] };

/** The wardens that were picked, the mercenaries they bring, and whoever the map and the buildings add. */
export function castOf(s: GameState): Cast {
  // Lookouts are archers.
  const others = new Set<string>(['archer', ...Object.values(BUILDINGS).flatMap((b) => b.trains), ...s.players.flatMap((p) => p.mercs)]);
  for (const c of CAMPS) for (const kind of c.kind === 'boss' ? BOSS_CAMP.queue : c.crew ?? [c.kind]) others.add(kind);
  return {
    wardens: [...new Set(s.players.map((p) => p.warden))],
    soldiers: EVERYONE.soldiers.filter((k) => others.has(k)),
    monsters: EVERYONE.monsters.filter((k) => others.has(k)),
  };
}

/** The models they need, on either side. */
export const looksOf = (c: Cast): LookId[] => [...new Set<LookId>([
  ...(['good', 'evil'] as const).flatMap((team) => [workerLook(team), ...c.soldiers.map((k) => soldierLook(k, team))]),
  ...c.monsters as LookId[], ...c.wardens,
])];

/** Those of `next` who weren't in `known` yet, or null if there is nobody new. Two wardens always come along, because someone has to be struck. */
export function newcomers(next: Cast, known: Set<string>): Cast | null {
  const fresh = <T extends string>(all: readonly T[]) => all.filter((k) => !known.has(k));
  const [wardens, soldiers, monsters] = [fresh(next.wardens), fresh(next.soldiers), fresh(next.monsters)];
  if (!wardens.length && !soldiers.length && !monsters.length) return null;
  return { wardens: wardens.length ? wardens : next.wardens.slice(0, 2), soldiers, monsters };
}
