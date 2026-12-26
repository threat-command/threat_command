// Upgrade mapper (plan section 6.3, "upgrade" row). Defaults are UpgradeTemplate's constructor (type PLAYER, cost 0,
// time 0); DefaultUpgrade's own lines (Type PLAYER, BuildTime 5.0, BuildCost 500) reach the entry through the
// resolver. The three veterancy upgrades the game creates in code are `builtin` and always OBJECT, cost 0, time 0.
import type { UpgradeEntryV0 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { UPGRADE_TYPES } from './names';
import { Reader, labelText } from './reader';
import type { Where } from './reader';

export function mapUpgrade(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'upgrade', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const builtin = cur.entry.builtin;
  const type = r.name('Type', UPGRADE_TYPES, 'player');
  const entry: UpgradeEntryV0 = {
    id: `zh.${cur.entry.name}`,
    label: labelText(r.word('DisplayName'), ctx, w),
    type: (builtin ? 'object' : type) as UpgradeEntryV0['type'],
    cost: { money: r.int('BuildCost', 0), buildTimeSec: r.real('BuildTime', 0) },
    builtin,
    unmapped: [],
  };
  const rest = cur.rest(restDomain('upgrade'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
