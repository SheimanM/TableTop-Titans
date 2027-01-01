// Small pictures of the wardens and mercenaries for the choosing screens. tools/portraits.mjs takes them from the real models,
// so that the menu has them without loading a single one. Run it again after a model has changed.

import taken from '../assets/portraits.json';
import type { WardenId } from '../sim/wardens';
import type { MercKind } from '../sim/balance';

export const portrait = (id: WardenId | MercKind): string => `data:image/webp;base64,${taken[id].picture}`;
