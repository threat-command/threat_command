// Faction mapper: a PlayerTemplate (plan section 6.3, "faction" row), plus the Side lookup the object mapper needs.
//
// `side` and `baseSide` are lower-cased: EA compares sides case-insensitively (PlayerTemplateStore), and a faction's
// BaseSide spelling ("USA") is not an engine name. A template without BaseSide is its own base (M1 rule).
import type { FactionEntryV0, FactionEntryV4, PurchaseScienceSetV4 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext, SideTemplate } from '../contracts';
import { restDomain } from './domains';
import { Reader, labelText } from './reader';
import type { Where } from './reader';
import { ref } from './refs';
import { scienceVector } from './sciences';

const STARTING_UNITS = 10;

/** The gen.rules/4 fields of a faction: the science-purchase command sets by rank (`Rank8` is the rank-5 buys) and the power shortcut set. */
export function factionV4Fields(r: Reader, ctx: MapContext, w: Where): Pick<FactionEntryV4, 'purchaseScienceSets' | 'powerShortcutSet'> {
  const set = (key: string, rank: 1 | 3 | 5): PurchaseScienceSetV4[] => {
    const commandSet = ref('commandSet', r.word(key), ctx, w, 'purchaseScienceSets');
    return commandSet === null ? [] : [{ rank, commandSet }];
  };
  return {
    purchaseScienceSets: [...set('PurchaseScienceCommandSetRank1', 1), ...set('PurchaseScienceCommandSetRank3', 3), ...set('PurchaseScienceCommandSetRank8', 5)],
    powerShortcutSet: ref('commandSet', r.word('SpecialPowerShortcutCommandSet'), ctx, w, 'powerShortcutSet'),
  };
}

export function mapFaction(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'faction', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const side = (r.word('Side') ?? '').toLowerCase();
  const baseSide = (r.word('BaseSide') ?? side).toLowerCase();
  const startingUnits: string[] = [];
  for (let i = 0; i < STARTING_UNITS; i++) {
    const u = ref('object', r.word(`StartingUnit${i}`), ctx, w, 'startingUnits');
    if (u !== null) startingUnits.push(u);
  }
  const entry: FactionEntryV0 = {
    id: `zh.${cur.entry.name}`,
    label: labelText(r.word('DisplayName'), ctx, w),
    side,
    baseSide,
    playable: r.bool('PlayableSide', false),
    startMoney: r.int('StartMoney', 0),
    startingBuilding: ref('object', r.word('StartingBuilding'), ctx, w, 'startingBuilding'),
    startingUnits,
    intrinsicSciences: scienceVector(cur.take('IntrinsicSciences')?.values ?? [], ctx, w, 'intrinsicSciences'),
    unmapped: [],
  };
  if ((ctx.rulesSchema ?? 1) >= 4) Object.assign(entry, factionV4Fields(r, ctx, w));
  const rest = cur.rest(restDomain('faction'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}

/**
 * The lookup behind `MapContext.sideTemplate`: an object's `Side` to the first faction entry declaring that side
 * (case-insensitive), as `PlayerTemplateStore` resolves it. `factions` must be in source order.
 */
export function createSideLookup(factions: readonly Pick<FactionEntryV0, 'id' | 'side' | 'baseSide'>[]): (side: string) => SideTemplate | undefined {
  const first = new Map<string, SideTemplate>();
  for (const f of factions) {
    if (!first.has(f.side)) first.set(f.side, { id: f.id, baseSide: f.baseSide });
  }
  return (side) => first.get(side.toLowerCase());
}
