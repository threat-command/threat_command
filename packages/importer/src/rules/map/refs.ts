// References between ruleset entries (plan section 6.3, "References"). A native reference is `zh.<name as defined>`.
// Lookup is case-sensitive, like EA's name keys. A case-insensitive-only match warns and uses the defined spelling.
// No match keeps `zh.<token>`, warns and records the reference as unresolved (the report lists it).
import type { EntryKind, MapContext } from '../contracts';
import { report } from './reader';
import type { Where } from './reader';
import { isNone } from './tokens';

/**
 * `token` as a reference to an entry of `kind`. `None` and a missing token give null. `field` names the native
 * field the reference is stored in, for the diagnostic and for the unresolved-reference record.
 */
export function ref(kind: EntryKind, token: string | undefined, ctx: MapContext, w: Where, field: string): string | null {
  if (token === undefined || isNone(token)) return null;
  if (ctx.ids.has(kind, token)) return `zh.${token}`;
  const ci = ctx.ids.caseInsensitive(kind, token);
  if (ci !== undefined) {
    report(ctx, w, 'warning', 'ref-case', `${field}: "${token}" matches ${kind} "${ci}" only by case; using "${ci}"`);
    return `zh.${ci}`;
  }
  report(ctx, w, 'warning', 'ref-unresolved', `${field}: no ${kind} named "${token}"`);
  ctx.unresolved(field, token);
  return `zh.${token}`;
}

/** Every token as a reference, `None` tokens skipped. */
export function refList(kind: EntryKind, tokens: readonly string[], ctx: MapContext, w: Where, field: string): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    const r = ref(kind, t, ctx, w, field);
    if (r !== null) out.push(r);
  }
  return out;
}

/**
 * A reference EA tolerates being null (`findXxx` returns NULL): a name that exists gives `zh.<name>`, a name that matches only by case gives the defined
 * spelling, and a dead name warns (`dead-ref`) and gives null. It is not recorded as an unresolved reference, because the game does not treat it as an error.
 */
export function softRef(kind: EntryKind, token: string | undefined, ctx: MapContext, w: Where, field: string): string | null {
  if (token === undefined || isNone(token)) return null;
  if (ctx.ids.has(kind, token)) return `zh.${token}`;
  const ci = ctx.ids.caseInsensitive(kind, token);
  if (ci !== undefined) {
    report(ctx, w, 'warning', 'ref-case', `${field}: "${token}" matches ${kind} "${ci}" only by case; using "${ci}"`);
    return `zh.${ci}`;
  }
  report(ctx, w, 'warning', 'dead-ref', `${field}: no ${kind} named "${token}"; the game treats this as no ${kind}`);
  return null;
}
