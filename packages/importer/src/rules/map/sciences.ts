// Science mapper (plan section 6.3, "science" row). ScienceInfo defaults: purchase cost 0 ("cannot be purchased"),
// grantable Yes. `PrerequisiteSciences` is a vector where `None` clears everything read so far (parseScienceVector).
import type { ScienceEntryV0 } from '@threat-command/packs';
import type { EntryCursor, EntryKind, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { Reader, labelText } from './reader';
import type { Where } from './reader';
import { ref } from './refs';
import { isNone } from './tokens';

/** EA's parseScienceVector: every token is a science, `None` empties the list and stops. */
export function scienceVector(tokens: readonly string[], ctx: MapContext, w: Where, field: string, kind: EntryKind = 'science'): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    if (isNone(t)) return [];
    const r = ref(kind, t, ctx, w, field);
    if (r !== null) out.push(r);
  }
  return out;
}

export function mapScience(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'science', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const entry: ScienceEntryV0 = {
    id: `zh.${cur.entry.name}`,
    label: labelText(r.word('DisplayName'), ctx, w),
    prerequisites: scienceVector(cur.take('PrerequisiteSciences')?.values ?? [], ctx, w, 'prerequisites'),
    purchaseCost: r.int('SciencePurchasePointCost', 0),
    grantable: r.bool('IsGrantable', true),
    unmapped: [],
  };
  const rest = cur.rest(restDomain('science'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
