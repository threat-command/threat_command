// Armor mapper (plan section 6.3, "armor" row). ArmorTemplate::clear sets all 38 coefficients to 100%; every
// `Armor = TYPE N%` line then applies in file order, and `DEFAULT` sets every type at that point, so a specific line
// before it is overwritten and a specific line after it wins (Armor.cpp parseArmorCoefficients). The entry has no
// `unmapped`: EA's table for this store has the single key `Armor`, so a leftover line is deliberately NOT read
// through `rest` and stays visible to the ledger as unaccounted.
import type { ArmorEntryV0 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { DAMAGE_TYPES } from './names';
import { report } from './reader';
import type { Where } from './reader';
import { scanReal } from './tokens';

export function mapArmor(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'armor', name: cur.entry.name, file: cur.entry.source.file };
  const percent = new Map<string, number>(DAMAGE_TYPES.engineNames.map((n) => [n, 100]));
  for (const f of cur.takeAll('Armor')) {
    const type = f.values[0];
    const v = scanReal(f.values[1]);
    if (type === undefined || v === undefined) {
      report(ctx, w, 'error', 'bad-value', `Armor = ${f.values.join(' ')} is not TYPE PERCENT`);
      continue;
    }
    if (type.toLowerCase() === 'default') {
      for (const n of percent.keys()) percent.set(n, v);
      continue;
    }
    const engine = DAMAGE_TYPES.engine(type);
    if (engine === undefined) {
      report(ctx, w, 'error', 'unknown-name', `Armor: "${type}" is not in the ${DAMAGE_TYPES.label} list`);
      continue;
    }
    percent.set(engine, v);
  }
  const damagePercent: { [damageType: string]: number } = {};
  for (const k of [...percent.keys()].sort()) damagePercent[k] = percent.get(k)!;
  const entry: ArmorEntryV0 = { id: `zh.${cur.entry.name}`, damagePercent };
  return { entry, skin: [] };
}
