// Helpers for the Forge bridge tests: the engine's REAL overlay applier and validator (`@threat-command/packs`), and `resolvedObjects`, which follows every weapon,
// armour and locomotor reference of an object so two rulesets can be compared by what their objects actually have.
import { applyOverlays, validateOverlay } from '@threat-command/packs';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';

/** The ruleset after a stack of overlays, from the engine's `applyOverlays`; throws with every error when the stack does not apply. */
export function appliedRules(base: RulesDocs, stack: readonly OverlayV1[]): RulesDocs {
  const result = applyOverlays(base, stack);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.code}${e.at ? ` at ${e.at}` : ''}: ${e.message}`).join('; '));
  return result.rules;
}

/** The errors the engine's `validateOverlay` finds in a document, as text; `[]` is valid. */
export function overlayProblems(doc: unknown): string[] {
  return validateOverlay(doc).filter((i) => i.severity === 'error').map((i) => `${i.code}${i.at ? ` at ${i.at}` : ''}: ${i.message}`);
}

type Entry = Record<string, unknown>;
const byId = (docs: RulesDocs, kind: string): Map<string, Entry> => new Map((docs[kind]?.entries ?? []).map((e) => [(e as Entry)['id'] as string, e as Entry]));
/** A deep copy without the id: every reference gets its own object, so mutating one resolved ref never shows up in another. */
const withoutId = (e: Entry | undefined): unknown => { if (!e) return null; const { id: _id, ...rest } = structuredClone(e); return rest; };

/**
 * What an object ACTUALLY has once every reference is followed: its own fields, with each weapon, armour and locomotor ref replaced
 * by the referenced entry's content (id left out, so two rulesets that differ only in clone ids compare equal).
 */
export function resolvedObjects(docs: RulesDocs): Map<string, unknown> {
  const weapons = byId(docs, 'weapons'); const armors = byId(docs, 'armors'); const locomotors = byId(docs, 'locomotors');
  const out = new Map<string, unknown>();
  for (const [id, o] of byId(docs, 'objects')) {
    const copy = structuredClone(o) as Entry;
    for (const ws of (copy['weaponSets'] ?? []) as { weapons: { ref: unknown }[] }[]) for (const w of ws.weapons) w.ref = withoutId(weapons.get(w.ref as string));
    for (const as of (copy['armorSets'] ?? []) as { armor: unknown }[]) as.armor = as.armor === null ? null : withoutId(armors.get(as.armor as string));
    for (const ls of (copy['locomotorSets'] ?? []) as { refs: unknown[] }[]) ls.refs = ls.refs.map((r) => withoutId(locomotors.get(r as string)));
    out.set(id, copy);
  }
  return out;
}
