// `forgeProfileToOverlay`: one Forge profile to one `gen.overlay/1` document (plan 10.3 and 10.4; docs/formats/forge-bridge.md).
//
// The clone rule (decision M7-D6). A weapon or locomotor is SHARED: many objects hold the same definition. Forge's `.big` export
// gives each edited object its own copy (`<name>_MOD_<Object>`). The overlay does the same unless sharing is provably identical.
// A shared definition X is patched in place only when ALL of these hold:
//   1. nothing outside the object set slots references X (no `other` use in the reference index),
//   2. the (object, set key, slot) triples the profile changed are exactly the triples that hold X, and
//   3. every changed object got the same fields with the same values.
// Otherwise each changed object gets `clone ov.<X>_MOD_<Object>`, the patches on the clone, and a `set` of its own slot (or of
// its locomotor list). Sharing is only a compaction: the effective values of every object equal the per-unit `.big` semantics.
// Ops are always `set` with Forge's absolute values. No clock and no randomness: the same input gives the same bytes.
//
// Locomotors are mirrored: Forge names one locomotor per unit (the primary of a `Locomotor = SET_NORMAL A B` line), but a unit may
// hold several at that set (Burton: ground and cliff). The edit applies to every locomotor the object holds in that set, so the
// unit moves at the new speed on every surface it can use. (Forge's `.big` planner now mirrors the set the same way, sharing or cloning each locomotor by the same rule.)

import type { OverlayJson, OverlayPatchV1, OverlayV1 } from '@threat-command/packs';
import { OVERLAY_CLONE_INFIX, OVERLAY_CLONE_PREFIX, OVERLAY_ID_PATTERN, OVERLAY_SCHEMA, selectorText } from '@threat-command/packs';
import { DEPENDENTS, attributeOrder, mapChange } from './map';
import type { FieldPatch } from './map';
import type { ForgeChange, ForgeExportReport, ForgeExportResult, ForgeProfileInput, RefUse, ReferenceIndex } from './types';

/** The ruleset schema integer the mapping was written for; `index.ts` exports it as `BRIDGE_RULES_SCHEMA_MAJOR` (a test pins them equal). */
export const RULES_SCHEMA_MAJOR = 3;
const NAMESPACE = 'zh.';

const utf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sameValue = (a: OverlayJson, b: OverlayJson): boolean => JSON.stringify(a) === JSON.stringify(b);

type SetUse = Extract<RefUse, { object: string }>;
const isSetUse = (u: RefUse): u is SetUse => u.via !== 'other';

/** The overlay id for a profile name: lower case, runs of other characters become one `-`, 64 characters at most. */
export function slugOverlayId(name: string, fallback: string): string {
  const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 64).replace(/-+$/, '');
  const id = slug(name) || slug(fallback) || 'forge-profile';
  return OVERLAY_ID_PATTERN.test(id) ? id : 'forge-profile';
}

/** Field path to value for one entry. Rows come out in the mapping table's order, so the output does not depend on input order. */
class Fields {
  private readonly byPath = new Map<string, { value: OverlayJson; order: number }>();
  add(patches: readonly FieldPatch[], order: number): void { for (const p of patches) this.byPath.set(p.path, { value: p.value, order }); }
  addAll(other: Fields): void { for (const [path, v] of other.byPath) this.byPath.set(path, v); }
  sorted(): FieldPatch[] {
    // one attribute owns one order value, so ties are the patches of a single row (`min` before `max`): keep the table's order
    return [...this.byPath.entries()].sort((a, b) => a[1].order - b[1].order).map(([path, v]) => ({ path, value: v.value }));
  }
  equals(other: Fields): boolean {
    if (this.byPath.size !== other.byPath.size) return false;
    for (const [path, v] of this.byPath) {
      const o = other.byPath.get(path);
      if (o === undefined || !sameValue(v.value, o.value)) return false;
    }
    return true;
  }
}

/** What one object changed on one shared definition. */
interface Edit {
  fields: Fields;
  /** The Forge changes that fed it (for the skip reasons, and to count what became patches). */
  sources: ForgeChange[];
}
const freshEdit = (): Edit => ({ fields: new Fields(), sources: [] });
interface WeaponEdit extends Edit { triples: Map<string, { key: string; slot: string }> }
interface LocomotorEdit extends Edit { sets: Set<string> }

const tripleKey = (object: string, key: string, slot: string): string => `${object}\u0000${key}\u0000${slot}`;
const pairKey = (object: string, set: string): string => `${object}\u0000${set}`;
const cloneIdOf = (name: string, object: string): string => `${OVERLAY_CLONE_PREFIX}${name}${OVERLAY_CLONE_INFIX}${object}`;
const sortedKeys = <V>(m: ReadonlyMap<string, V>): string[] => [...m.keys()].sort(utf16);

export function forgeProfileToOverlay(profile: ForgeProfileInput, index: ReferenceIndex): ForgeExportResult {
  const skipped: ForgeExportReport['skipped'] = [];
  const synthesized = new Set<ForgeChange>();     // derived rows the bridge added (see `unset`); never counted or reported as Forge changes
  const skip = (c: ForgeChange, reason: string): void => { if (!synthesized.has(c)) skipped.push({ objectName: c.objectName, attribute: c.attribute, reason }); };
  const placed = new Set<ForgeChange>();       // the changes that became patches
  const patches: OverlayPatchV1[] = [];
  const shared: string[] = [];
  const cloned: string[] = [];
  const setFields = (entry: string, kind: 'objects' | 'weapons' | 'locomotors', fields: readonly FieldPatch[]): void => {
    for (const f of fields) patches.push({ op: 'set', kind, entry, path: f.path, value: f.value });
  };

  // 1. The last change to an (object, attribute) wins: Forge keeps one value per attribute, and a profile may hold several edits.
  const latest = new Map<string, ForgeChange>();
  for (const c of profile.changes) latest.set(`${c.objectName}\u0000${c.attribute}`, c);
  // A derived field the INI leaves unset follows its base attribute in the game, so it follows the edit here too (see `unset`).
  const unset = new Set((profile.unset ?? []).map((u) => `${u.objectName}\u0000${u.attribute}`));
  for (const c of [...latest.values()]) {
    const dependent = DEPENDENTS[c.attribute];
    if (dependent === undefined || !unset.has(`${c.objectName}\u0000${dependent}`) || latest.has(`${c.objectName}\u0000${dependent}`)) continue;
    const follow: ForgeChange = { ...c, attribute: dependent, iniKey: dependent.charAt(0).toUpperCase() + dependent.slice(1), defaultValue: null };
    synthesized.add(follow);
    latest.set(`${c.objectName}\u0000${dependent}`, follow);
  }
  const ordered = [...latest.values()].sort((a, b) => utf16(a.objectName, b.objectName) || attributeOrder(a.attribute) - attributeOrder(b.attribute) || utf16(a.attribute, b.attribute));

  // 2. Map every change and group it by what it targets.
  const objectEdits = new Map<string, Edit>();                         // object -> direct fields
  const weaponEdits = new Map<string, Map<string, WeaponEdit>>();      // weapon name -> object -> edit
  const primaryEdits = new Map<string, { object: string; set: string; primary: string; edit: Edit }>();   // "object\0set\0primary"
  for (const change of ordered) {
    const result = mapChange(change);
    if (!result.ok) { skip(change, result.reason); continue; }
    const m = result.mapped;
    const order = attributeOrder(change.attribute);
    if (m.target === 'object') {
      const edit = objectEdits.get(change.objectName) ?? freshEdit();
      edit.fields.add(m.patches, order);
      edit.sources.push(change);
      objectEdits.set(change.objectName, edit);
    } else if (m.target === 'weapon') {
      const perObject = weaponEdits.get(m.weapon) ?? new Map<string, WeaponEdit>();
      const edit = perObject.get(change.objectName) ?? { ...freshEdit(), triples: new Map<string, { key: string; slot: string }>() };
      edit.fields.add(m.patches, order);
      edit.sources.push(change);
      edit.triples.set(tripleKey(NAMESPACE + change.objectName, m.setKey, m.slot), { key: m.setKey, slot: m.slot });
      perObject.set(change.objectName, edit);
      weaponEdits.set(m.weapon, perObject);
    } else {
      const k = `${pairKey(change.objectName, m.set)}\u0000${m.locomotor}`;
      const entry = primaryEdits.get(k) ?? { object: change.objectName, set: m.set, primary: m.locomotor, edit: freshEdit() };
      entry.edit.fields.add(m.patches, order);
      entry.edit.sources.push(change);
      primaryEdits.set(k, entry);
    }
  }

  // 3. Direct object patches (cost, vision, body and behaviour components ...).
  for (const object of sortedKeys(objectEdits)) {
    const edit = objectEdits.get(object)!;
    setFields(NAMESPACE + object, 'objects', edit.fields.sorted());
    for (const c of edit.sources) placed.add(c);
  }

  // 4. Weapons: share or clone.
  for (const name of sortedKeys(weaponEdits)) {
    const id = NAMESPACE + name;
    const perObject = weaponEdits.get(name)!;
    const uses = index.weapons[id];
    if (uses === undefined) {
      for (const e of perObject.values()) for (const c of e.sources) skip(c, `weapon ${id} is not in the engine's rules`);
      continue;
    }
    const held = new Set(uses.filter(isSetUse).filter((u) => u.via === 'weaponSet').map((u) => tripleKey(u.object, u.key, u.slot ?? '')));
    // A triple the engine's object does not hold cannot be rewritten: that change is reported and left out.
    const usable = new Map<string, WeaponEdit>();
    for (const object of sortedKeys(perObject)) {
      const edit = perObject.get(object)!;
      const present = new Map([...edit.triples].filter(([k]) => held.has(k)));
      if (present.size === 0) {
        for (const c of edit.sources) skip(c, `${NAMESPACE + object} does not hold ${id} in the weapon set Forge names`);
        continue;
      }
      usable.set(object, { ...edit, triples: present });
    }
    if (usable.size === 0) continue;

    const touched = new Set<string>();
    for (const e of usable.values()) for (const k of e.triples.keys()) touched.add(k);
    const first = usable.get(sortedKeys(usable)[0]!)!;
    const shareable = !uses.some((u) => u.via === 'other')
      && touched.size === held.size && [...touched].every((k) => held.has(k))
      && [...usable.values()].every((e) => e.fields.equals(first.fields));
    if (shareable) {
      setFields(id, 'weapons', first.fields.sorted());
      shared.push(id);
      for (const e of usable.values()) for (const c of e.sources) placed.add(c);
      continue;
    }
    for (const object of sortedKeys(usable)) {
      const edit = usable.get(object)!;
      const cloneId = cloneIdOf(name, object);
      patches.push({ op: 'clone', kind: 'weapons', entry: cloneId, from: id });
      setFields(cloneId, 'weapons', edit.fields.sorted());
      for (const t of [...edit.triples.values()].sort((a, b) => utf16(a.key, b.key) || utf16(a.slot, b.slot))) {
        patches.push({
          op: 'set', kind: 'objects', entry: NAMESPACE + object,
          path: `weaponSets${selectorText([['key', t.key]])}.weapons${selectorText([['slot', t.slot]])}.ref`, value: cloneId,
        });
      }
      cloned.push(cloneId);
      for (const c of edit.sources) placed.add(c);
    }
  }

  // 5. Locomotors: mirror each edit across the object's locomotors at that set, then share or clone each locomotor.
  const listOf = new Map<string, { id: string; pos: number }[]>();     // "object\0set" -> the refs list, with positions
  for (const [id, uses] of Object.entries(index.locomotors)) {
    for (const u of uses) {
      if (u.via !== 'locomotorSet') continue;
      const k = pairKey(u.object, u.key);
      listOf.set(k, [...(listOf.get(k) ?? []), { id, pos: Number(u.slot ?? 0) }]);
    }
  }
  for (const list of listOf.values()) list.sort((a, b) => a.pos - b.pos);
  const mirrored = new Map<string, Map<string, LocomotorEdit>>();      // locomotor id -> object -> edit
  for (const k of sortedKeys(primaryEdits)) {
    const { object, set, primary, edit } = primaryEdits.get(k)!;
    const objectId = NAMESPACE + object;
    const list = listOf.get(pairKey(objectId, set)) ?? [];
    if (!list.some((l) => l.id === NAMESPACE + primary)) {
      for (const c of edit.sources) skip(c, `${objectId} does not hold ${NAMESPACE + primary} in its ${set} locomotor set`);
      continue;
    }
    for (const l of list) {
      const perObject = mirrored.get(l.id) ?? new Map<string, LocomotorEdit>();
      const slot = perObject.get(object) ?? { ...freshEdit(), sets: new Set<string>() };
      slot.fields.addAll(edit.fields);
      slot.sources.push(...edit.sources);
      slot.sets.add(set);
      perObject.set(object, slot);
      mirrored.set(l.id, perObject);
    }
  }
  const swaps = new Map<string, Map<string, string>>();               // "object\0set" -> (locomotor id -> clone id)
  for (const id of sortedKeys(mirrored)) {
    const perObject = mirrored.get(id)!;
    const uses = index.locomotors[id] ?? [];
    const held = new Set(uses.filter((u) => u.via === 'locomotorSet').map((u) => (u as SetUse)).map((u) => pairKey(u.object, u.key)));
    const touched = new Set<string>();
    for (const [object, e] of perObject) for (const s of e.sets) touched.add(pairKey(NAMESPACE + object, s));
    const objects = sortedKeys(perObject);
    const first = perObject.get(objects[0]!)!;
    const shareable = !uses.some((u) => u.via === 'other')
      && touched.size === held.size && [...touched].every((k) => held.has(k))
      && objects.every((o) => perObject.get(o)!.fields.equals(first.fields));
    if (shareable) {
      setFields(id, 'locomotors', first.fields.sorted());
      shared.push(id);
    } else {
      const name = id.slice(NAMESPACE.length);
      for (const object of objects) {
        const e = perObject.get(object)!;
        const cloneId = cloneIdOf(name, object);
        patches.push({ op: 'clone', kind: 'locomotors', entry: cloneId, from: id });
        setFields(cloneId, 'locomotors', e.fields.sorted());
        cloned.push(cloneId);
        for (const s of e.sets) {
          const k = pairKey(NAMESPACE + object, s);
          swaps.set(k, new Map([...(swaps.get(k) ?? []), [id, cloneId]]));
        }
      }
    }
    for (const e of perObject.values()) for (const c of e.sources) placed.add(c);
  }
  // the list of an object that got any clone: every ref in place, the cloned ones swapped
  for (const k of sortedKeys(swaps)) {
    const [objectId, set] = k.split('\u0000') as [string, string];
    const swap = swaps.get(k)!;
    const refs = (listOf.get(k) ?? []).map((l) => swap.get(l.id) ?? l.id);
    patches.push({ op: 'set', kind: 'objects', entry: objectId, path: `locomotorSets${selectorText([['set', set]])}.refs`, value: refs });
  }

  // 6. The document and the report. A change counts once, however many patches it became.
  const id = slugOverlayId(profile.name, profile.id);
  const description = profile.description?.trim();
  const overlay: OverlayV1 = {
    schema: OVERLAY_SCHEMA,
    id,
    label: profile.name.trim() === '' ? id : profile.name,
    ...(description ? { description } : {}),
    targets: { pack: 'zh-rules', schema: `^${RULES_SCHEMA_MAJOR}` },
    source: { tool: 'generals-forge', ref: profile.id, exportedAt: profile.exportedAt },
    patches,
  };
  skipped.sort((a, b) => utf16(a.objectName, b.objectName) || utf16(a.attribute, b.attribute));
  return { overlay, report: { mapped: [...placed].filter((c) => !synthesized.has(c)).length, shared: [...new Set(shared)].sort(utf16), cloned: [...cloned].sort(utf16), skipped } };
}
