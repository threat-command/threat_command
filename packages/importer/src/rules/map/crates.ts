// `CrateData` (Crate.ini) to the `crates` kind (Milestone 5, decision M5-D4). Fields are CrateTemplate's parse table
// (CrateSystem.cpp): CreationChance, VeterancyLevel, KilledByType, KillerScience, OwnedByMaker and the weighted
// CrateObject list; a CrateData block is created from the optional DefaultCrate (none in the stock files).
import type { CrateEntryV2 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { KIND_OF, VETERANCY_LEVELS } from './names';
import { Reader, engineName, flagNames, report } from './reader';
import type { Where } from './reader';
import { ref } from './refs';
import { scanReal } from './tokens';

export function mapCrateData(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'crateData', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const level = cur.take('VeterancyLevel');
  const crates: CrateEntryV2['crates'] = [];
  for (const f of cur.takeAll('CrateObject')) {
    const weight = scanReal(f.values[1]);
    if (weight === undefined) {
      report(ctx, w, 'error', 'bad-value', `CrateObject = ${f.values.join(' ')} is not NAME CHANCE`);
      continue;
    }
    const object = ref('object', f.values[0], ctx, w, 'crates.object');
    if (object !== null) crates.push({ object, weight });
  }
  const entry: CrateEntryV2 = {
    id: `zh.${cur.entry.name}`,
    creationChance: r.real('CreationChance', 0),
    veterancyLevel: level === undefined ? null : ((engineName(VETERANCY_LEVELS, level.values[0], ctx, w, 'VeterancyLevel') ?? 'regular') as CrateEntryV2['veterancyLevel']),
    killedByType: flagNames(KIND_OF, cur.takeAll('KilledByType'), [], ctx, w, 'KilledByType'),
    killerScience: ref('science', r.word('KillerScience'), ctx, w, 'crates.killerScience'),
    ownedByMaker: r.bool('OwnedByMaker', false),
    crates,
    unmapped: [],
  };
  const rest = cur.rest(restDomain('crateData'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
