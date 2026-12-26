// Changes that no longer apply (plan docs/plans/mod-app.md WP-E): the report lists exactly the refused patches, and Drop removes exactly them, over the committed
// 2050 pack. `u2050.Gone` and `u2050.Weapon_Gone` are not in the pack (a renamed draft unit); every other id is.
import { describe, expect, it } from 'vitest';
import { applyOverlays } from '@threat-command/packs';
import type { OverlayPatchV1 } from '@threat-command/packs';
import { brokenReport, dropBroken } from '../../src/mods';
import { U2050_PACK, u2050Ws, withPatches } from './helpers';

const ws = u2050Ws();
const bisonCost: OverlayPatchV1 = { op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'cost.money', value: 1200 };
const goneCost: OverlayPatchV1 = { op: 'set', kind: 'objects', entry: 'u2050.Gone', path: 'cost.money', value: 5 };
const anvilCost: OverlayPatchV1 = { op: 'set', kind: 'objects', entry: 'u2050.Anvil', path: 'cost.money', value: 1800 };

describe('mods.broken: the report', () => {
  it('a mod naming a unit the pack does not have: the report lists that patch (index 1, unknown-entry) and nothing else', () => {
    const o = withPatches([bisonCost, goneCost, anvilCost], U2050_PACK);
    const r = brokenReport(ws, o);
    expect(r.ok).toBe(false);
    expect(r.broken.map((b) => [b.index, b.code, b.patch])).toEqual([[1, 'unknown-entry', goneCost]]);
    expect(r.document).toEqual([]);
  });

  it('an overlay that applies, and an empty one, report nothing', () => {
    expect(brokenReport(ws, withPatches([bisonCost], U2050_PACK))).toEqual({ ok: true, broken: [], document: [] });
    expect(brokenReport(ws, withPatches([], U2050_PACK))).toEqual({ ok: true, broken: [], document: [] });
  });

  it('a field the pack does not have is reported too (unknown-field), next to an unknown unit', () => {
    const badField: OverlayPatchV1 = { op: 'set', kind: 'objects', entry: 'u2050.Anvil', path: 'cost.gold', value: 1 };
    const r = brokenReport(ws, withPatches([badField, bisonCost, goneCost], U2050_PACK));
    expect(r.broken.map((b) => [b.index, b.code])).toEqual([[0, 'unknown-field'], [2, 'unknown-entry']]);
  });
});

describe('mods.broken: Drop broken changes', () => {
  it('removes exactly the refused patch; the rest apply with their values', () => {
    const d = dropBroken(ws, withPatches([bisonCost, goneCost, anvilCost], U2050_PACK));
    if (!d.ok) throw new Error(d.message);
    expect(d.overlay.patches).toEqual([bisonCost, anvilCost]);
    expect(d.dropped).toEqual([goneCost]);
    const r = applyOverlays(ws.base, [d.overlay]);
    expect(r.ok).toBe(true);
  });

  it('a clone of a weapon that is gone: the clone and the field patch on it both go; the unit change stays', () => {
    const clone: OverlayPatchV1 = { op: 'clone', kind: 'weapons', entry: 'ov.Weapon_Gone_MOD_Bison', from: 'u2050.Weapon_Gone' };
    const onClone: OverlayPatchV1 = { op: 'set', kind: 'weapons', entry: 'ov.Weapon_Gone_MOD_Bison', path: 'damage.primary', value: 90 };
    const d = dropBroken(ws, withPatches([clone, onClone, bisonCost], U2050_PACK));
    if (!d.ok) throw new Error(d.message);
    expect(d.overlay.patches).toEqual([bisonCost]);
    expect(d.dropped).toEqual([clone, onClone]);
  });

  it('an overlay for another schema cannot be fixed by dropping patches: refused, nothing changed', () => {
    const o = { ...withPatches([bisonCost], U2050_PACK), targets: { pack: U2050_PACK, schema: '^99' } };
    const r = brokenReport(ws, o);
    expect([r.ok, r.broken.length, r.document.map((i) => i.code)]).toEqual([false, 0, ['targets-mismatch']]);
    expect(dropBroken(ws, o).ok).toBe(false);
  });
});
