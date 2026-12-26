// The mod app's edits and restores on the sim's synthetic `fixture:skirmish` ruleset (fx.Tank and fx.HeavyTank share the gun, the tread locomotor and the armour).
// Expected values are written out, never derived from the code under test. Failure proofs are named in the tests and in the work report.
import { describe, expect, it } from 'vitest';
import { applyOverlays } from '@threat-command/packs';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';
import {
  MOD_COLUMNS, UNDO_CAP, bulkApply, canRedo, canUndo, cellOf, changeCount, columnContext, createUndo, editCell, effectiveOf, pushUndo, redo, resetAll, resetFaction, resetField, resetUnit,
  sharedEditsOf, undo, useVanilla, workspaceOf,
} from '../../src/mods';
import { blank, skirmishDocs, skirmishWs, stateWith, withCost, withPatches } from './helpers';

type Rec = Record<string, any>;
const entries = (docs: RulesDocs, kind: string): Rec[] => (docs[kind]?.entries ?? []) as Rec[];
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};
const applied = (ws = skirmishWs(), o: OverlayV1): RulesDocs => {
  const r = applyOverlays(ws.base, [o]);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.rules;
};
const costOf = (docs: RulesDocs, id: string): number => entries(docs, 'objects').find((e) => e.id === id)!.cost.money;

const TANK_GUN_REF = 'weaponSets[key=].weapons[slot=primary].ref';

describe('mods.edits: one typed cell', () => {
  it('Cost 800 -> 700 on the Tank is exactly one set patch, and the effective ruleset has it (AC2 model half)', () => {
    const ws = skirmishWs();
    const r = must(editCell(ws, blank(), 'fx.Tank', 'cost', 700));
    expect(r.overlay.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 700 }]);
    expect(r.changed).toBe(1);
    expect(costOf(applied(ws, r.overlay), 'fx.Tank')).toBe(700);
    expect(changeCount(r.overlay)).toBe(1);
  });

  it('a second edit of the same cell replaces its patch; the same value changes nothing; the default value drops the patch', () => {
    const ws = skirmishWs();
    const a = must(editCell(ws, blank(), 'fx.Tank', 'cost', 700)).overlay;
    const b = must(editCell(ws, a, 'fx.Tank', 'cost', 650));
    expect(b.overlay.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 650 }]);
    const same = must(editCell(ws, b.overlay, 'fx.Tank', 'cost', 650));
    expect([same.overlay === b.overlay, same.changed]).toEqual([true, 0]);
    const back = must(editCell(ws, b.overlay, 'fx.Tank', 'cost', 800));
    expect(back.overlay.patches).toEqual([]);
  });

  it('refuses a fractional value for a whole-number column, a non-number, a missing field and an unknown column, each with a message', () => {
    const ws = skirmishWs();
    expect(editCell(ws, blank(), 'fx.Tank', 'cost', 700.5)).toMatchObject({ ok: false, message: 'this field takes whole numbers' });
    expect(editCell(ws, blank(), 'fx.Tank', 'cost', Number.NaN)).toMatchObject({ ok: false, message: 'enter a number' });
    expect(editCell(ws, blank(), 'fx.Barracks', 'damage', 5)).toMatchObject({ ok: false, message: 'this unit has no damage' });
    expect(editCell(ws, blank(), 'fx.Tank', 'nope', 5)).toMatchObject({ ok: false, message: 'unknown column nope' });
  });

  it('an overlay the ruleset no longer accepts (a patch naming a unit that is gone) refuses every edit with the first issue, and nothing is changed', () => {
    const ws = skirmishWs();
    const stale = withPatches([{ op: 'set', kind: 'objects', entry: 'fx.GoneUnit', path: 'cost.money', value: 5 }]);
    const r = editCell(ws, stale, 'fx.Tank', 'cost', 700);
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) {
      expect(r.issues.map((i) => i.code)).toEqual(['unknown-entry']);
      expect(r.message.startsWith('unknown-entry')).toBe(true);
    }
    expect(bulkApply(ws, stale, ['fx.Tank'], [{ column: 'cost', op: 'mul', value: 2 }])).toMatchObject({ ok: false });
    expect(resetField(ws, stale, 'fx.Tank', 'cost')).toMatchObject({ ok: false });
    expect(stale.patches).toHaveLength(1);
  });

  it('Damage on a shared gun is "this unit only" by default: a clone, a reference set, then the field, in that order; scope all patches the shared gun', () => {
    const ws = skirmishWs();
    const unit = must(editCell(ws, blank(), 'fx.Tank', 'damage', 90)).overlay;
    expect(unit.patches).toEqual([
      { op: 'clone', kind: 'weapons', entry: 'ov.TankGun_MOD_Tank', from: 'fx.TankGun' },
      { op: 'set', kind: 'objects', entry: 'fx.Tank', path: TANK_GUN_REF, value: 'ov.TankGun_MOD_Tank' },
      { op: 'set', kind: 'weapons', entry: 'ov.TankGun_MOD_Tank', path: 'damage.primary', value: 90 },
    ]);
    expect(changeCount(unit)).toBe(1);
    const docs = applied(ws, unit);
    expect(entries(docs, 'weapons').find((w) => w.id === 'fx.TankGun')!.damage.primary).toBe(40);
    const all = must(editCell(ws, blank(), 'fx.Tank', 'damage', 90, 'set', 'all')).overlay;
    expect(all.patches).toEqual([{ op: 'set', kind: 'weapons', entry: 'fx.TankGun', path: 'damage.primary', value: 90 }]);
    // the grid reads the effective ruleset: the HeavyTank still has 40 after the Tank's unit-only edit, 90 after the all-users one
    const heavy = (o: OverlayV1): number | undefined => {
      const e = effectiveOf(ws, o);
      return e.ok ? cellOf(e.ctx, 'fx.HeavyTank', MOD_COLUMNS.find((c) => c.id === 'damage')!)?.value : undefined;
    };
    expect([heavy(unit), heavy(all)]).toEqual([40, 90]);
  });

  it('Shot delay is one cell over min and max: both patched, both values 600', () => {
    const ws = skirmishWs();
    const r = must(editCell(ws, blank(), 'fx.Tank', 'shotDelay', 600, 'set', 'all')).overlay;
    expect(r.patches).toEqual([
      { op: 'set', kind: 'weapons', entry: 'fx.TankGun', path: 'delayBetweenShotsMs.min', value: 600 },
      { op: 'set', kind: 'weapons', entry: 'fx.TankGun', path: 'delayBetweenShotsMs.max', value: 600 },
    ]);
  });

  it('a unit-only edit after an earlier one reuses the clone (no second clone); max health lives in the body component', () => {
    const ws = skirmishWs();
    let o = must(editCell(ws, blank(), 'fx.Tank', 'damage', 90)).overlay;
    o = must(editCell(ws, o, 'fx.Tank', 'range', 220)).overlay;
    expect(o.patches.filter((p) => p.op === 'clone')).toHaveLength(1);
    expect(o.patches.filter((p) => p.op === 'set' && p.kind === 'weapons').map((p) => (p as { path: string }).path)).toEqual(['damage.primary', 'range']);
    const hp = must(editCell(ws, o, 'fx.Tank', 'maxHealth', 500)).overlay;
    expect(hp.patches[hp.patches.length - 1]).toMatchObject({ op: 'set', kind: 'objects', entry: 'fx.Tank', value: 500 });
    expect((hp.patches[hp.patches.length - 1] as { path: string }).path).toMatch(/^components\[key=[^\]]+\]\.config\.maxHealth$/);
  });
});

describe('mods.edits: bulk edit', () => {
  const ids = ['fx.Tank', 'fx.Jet', 'fx.SupplyCenter']; // costs 800, 1000, 1500
  const cost = (ws: ReturnType<typeof skirmishWs>, o: OverlayV1): number[] => ids.map((id) => costOf(applied(ws, o), id));
  const costs = (docs: RulesDocs): number[] => ids.map((id) => costOf(docs, id));

  it('the fixture starts at 800, 1000 and 1500', () => {
    expect(costs(skirmishDocs())).toEqual([800, 1000, 1500]);
  });

  it('x1.2 on three units stores the resulting numbers 960, 1200 and 1800 as set patches (never a relative mul); a second x1.2 stores 1152, 1440 and 2160', () => {
    const ws = skirmishWs();
    const one = must(bulkApply(ws, blank(), ids, [{ column: 'cost', op: 'mul', value: 1.2 }]));
    expect(one.overlay.patches).toEqual([
      { op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 960 },
      { op: 'set', kind: 'objects', entry: 'fx.Jet', path: 'cost.money', value: 1200 },
      { op: 'set', kind: 'objects', entry: 'fx.SupplyCenter', path: 'cost.money', value: 1800 },
    ]);
    expect([one.changed, one.skipped]).toEqual([ids, []]);
    expect(cost(ws, one.overlay)).toEqual([960, 1200, 1800]);
    const two = must(bulkApply(ws, one.overlay, ids, [{ column: 'cost', op: 'mul', value: 1.2 }]));
    expect(two.overlay.patches.map((p) => [p.op, p.value])).toEqual([['set', 1152], ['set', 1440], ['set', 2160]]);
    expect(cost(ws, two.overlay)).toEqual([1152, 1440, 2160]);
  });

  it('solar.io Q3: a unit at 100, bulk x1.2: the stored patch is set 120 and the grid cell shows 120', () => {
    const ws = workspaceOf(withCost(skirmishDocs(), 'fx.Tank', 100));
    const r = must(bulkApply(ws, blank(), ['fx.Tank'], [{ column: 'cost', op: 'mul', value: 1.2 }]));
    expect(r.overlay.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 120 }]);
    const e = effectiveOf(ws, r.overlay);
    expect(e.ok && cellOf(e.ctx, 'fx.Tank', MOD_COLUMNS.find((c) => c.id === 'cost')!)?.value).toBe(120);
  });

  it('a set after a bulk stores the exact value; a mul after a set stores the rounded result as a set', () => {
    const ws = skirmishWs();
    const mul = must(bulkApply(ws, blank(), ids, [{ column: 'cost', op: 'mul', value: 1.2 }])).overlay;
    const set = must(bulkApply(ws, mul, ids, [{ column: 'cost', op: 'set', value: 1000 }])).overlay;
    expect(set.patches).toEqual(ids.map((id) => ({ op: 'set', kind: 'objects', entry: id, path: 'cost.money', value: 1000 })));
    const after = must(bulkApply(ws, set, ids, [{ column: 'cost', op: 'mul', value: 1.1 }])).overlay;
    expect(after.patches).toEqual(ids.map((id) => ({ op: 'set', kind: 'objects', entry: id, path: 'cost.money', value: 1100 })));
  });

  it('an integer field rounds half away from zero: 905 x 1.1 is stored as set 996', () => {
    const ws = workspaceOf(withCost(skirmishDocs(), 'fx.Tank', 905));
    const rel = must(bulkApply(ws, blank(), ['fx.Tank'], [{ column: 'cost', op: 'mul', value: 1.1 }])).overlay;
    expect(rel.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 996 }]);
    expect(costOf(applied(ws, rel), 'fx.Tank')).toBe(996);
  });

  it('subtract stores the resulting number as a set and chains from the shown value; add 0 and mul 1 change nothing', () => {
    const ws = skirmishWs();
    const a = must(bulkApply(ws, blank(), ['fx.Tank'], [{ column: 'cost', op: 'sub', value: 100 }])).overlay;
    expect(a.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 700 }]);
    const b = must(bulkApply(ws, a, ['fx.Tank'], [{ column: 'cost', op: 'sub', value: 50 }])).overlay;
    expect(b.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 650 }]);
    expect(costOf(applied(ws, b), 'fx.Tank')).toBe(650);
    const noop = must(bulkApply(ws, blank(), ids, [{ column: 'cost', op: 'add', value: 0 }, { column: 'cost', op: 'mul', value: 1 }]));
    expect([noop.overlay.patches, noop.changed]).toEqual([[], []]);
  });

  it('several cards are one result; units without the field are skipped and named', () => {
    const ws = skirmishWs();
    const r = must(bulkApply(ws, blank(), ['fx.Tank', 'fx.Barracks'], [{ column: 'cost', op: 'mul', value: 2 }, { column: 'range', op: 'add', value: 50 }]));
    expect(r.skipped).toEqual([{ unit: 'fx.Barracks', column: 'range' }]);
    expect(r.changed).toEqual(['fx.Tank', 'fx.Barracks']);
    // the Tank's range goes through a clone of the shared gun (unit scope): 150 + 50 = 200
    const e = effectiveOf(ws, r.overlay);
    expect(e.ok && cellOf(e.ctx, 'fx.Tank', MOD_COLUMNS.find((c) => c.id === 'range')!)?.value).toBe(200);
    expect(e.ok && cellOf(e.ctx, 'fx.HeavyTank', MOD_COLUMNS.find((c) => c.id === 'range')!)?.value).toBe(150);
  });

  it('an unknown column and a non-number refuse a bulk', () => {
    const ws = skirmishWs();
    expect(bulkApply(ws, blank(), ids, [{ column: 'nope', op: 'mul', value: 2 }])).toMatchObject({ ok: false, message: 'unknown column nope' });
    expect(bulkApply(ws, blank(), ids, [{ column: 'cost', op: 'mul', value: Number.NaN }])).toMatchObject({ ok: false, message: 'enter a number' });
  });
});

describe('mods.edits: restore to default', () => {
  /** Unit A (fx.Tank) edited in cost, health and damage (a clone); unit B (fx.HeavyTank) in cost. */
  function edited() {
    const ws = skirmishWs();
    let o = blank();
    o = must(editCell(ws, o, 'fx.Tank', 'cost', 700)).overlay;
    o = must(editCell(ws, o, 'fx.Tank', 'maxHealth', 500)).overlay;
    o = must(editCell(ws, o, 'fx.Tank', 'damage', 90)).overlay;
    o = must(editCell(ws, o, 'fx.HeavyTank', 'cost', 1000)).overlay;
    return { ws, o };
  }

  it('the setup has the clone and four field changes', () => {
    const { o } = edited();
    expect(o.patches.filter((p) => p.op === 'clone').map((p) => (p as { entry: string }).entry)).toEqual(['ov.TankGun_MOD_Tank']);
    expect(changeCount(o)).toBe(4);
  });

  it('resetUnit(A): every A field equals the base, no ov.*_MOD_Tank entry remains, B\'s cost patch is intact', () => {
    const { ws, o } = edited();
    const r = resetUnit(ws, o, 'fx.Tank');
    expect(r.patches).toEqual([{ op: 'set', kind: 'objects', entry: 'fx.HeavyTank', path: 'cost.money', value: 1000 }]);
    // no clone entry or patch of the Tank's remains
    expect(r.patches.filter((p) => p.entry.startsWith('ov.') && p.entry.endsWith('_MOD_Tank'))).toEqual([]);
    const docs = applied(ws, r);
    const base = skirmishDocs();
    expect(entries(docs, 'weapons')).toEqual(entries(base, 'weapons'));
    expect(entries(docs, 'weapons').some((w) => String(w.id).startsWith('ov.'))).toBe(false);
    expect(entries(docs, 'objects').find((e) => e.id === 'fx.Tank')).toEqual(entries(base, 'objects').find((e) => e.id === 'fx.Tank'));
    expect(costOf(docs, 'fx.HeavyTank')).toBe(1000);
    // and through the grid's own reading: every column of A equals the base's
    const eff = effectiveOf(ws, r);
    expect(eff.ok).toBe(true);
    if (eff.ok) for (const c of MOD_COLUMNS) expect(cellOf(eff.ctx, 'fx.Tank', c)?.fields.map((f) => f.value), c.id).toEqual(cellOf(ws.baseCtx, 'fx.Tank', c)?.fields.map((f) => f.value));
  });

  it('resetUnit leaves an "all users" edit of a shared gun unless it is named, and drops edits of a definition only this unit uses', () => {
    const ws = skirmishWs();
    const shared = must(editCell(ws, blank(), 'fx.Tank', 'damage', 90, 'set', 'all')).overlay;
    expect(sharedEditsOf(ws, shared, 'fx.Tank')).toEqual([{ kind: 'weapons', entry: 'fx.TankGun', paths: ['damage.primary'], users: 2 }]);
    expect(resetUnit(ws, shared, 'fx.Tank').patches).toEqual(shared.patches);
    expect(resetUnit(ws, shared, 'fx.Tank', [{ kind: 'weapons', entry: 'fx.TankGun' }]).patches).toEqual([]);
    // the Patriot is the only user of its gun: its in-place edit is the unit's own
    const own = must(editCell(ws, blank(), 'fx.Patriot', 'damage', 99, 'set', 'all')).overlay;
    expect(own.patches).toEqual([{ op: 'set', kind: 'weapons', entry: 'fx.PatriotGun', path: 'damage.primary', value: 99 }]);
    expect(sharedEditsOf(ws, own, 'fx.Patriot')).toEqual([]);
    expect(resetUnit(ws, own, 'fx.Patriot').patches).toEqual([]);
  });

  it('resetField drops one field\'s patch and the clone it leaves empty', () => {
    const { ws, o } = edited();
    const r = must(resetField(ws, o, 'fx.Tank', 'damage'));
    expect(r.overlay.patches.some((p) => p.op === 'clone')).toBe(false);
    expect(r.overlay.patches.map((p) => `${p.entry}`)).toEqual(['fx.Tank', 'fx.Tank', 'fx.HeavyTank']);
    expect(r.changed).toBe(1);
    // a field with no patch changes nothing
    expect(must(resetField(ws, blank(), 'fx.Tank', 'cost'))).toMatchObject({ changed: 0 });
  });

  it('resetFaction resets the listed units and no others', () => {
    const { ws, o } = edited();
    expect(resetFaction(ws, o, ['fx.Tank', 'fx.HeavyTank']).patches).toEqual([]);
  });

  it('resetAll leaves a valid profile with no patches, and the game plays the base (AC5 model half); useVanilla keeps the profiles', () => {
    const { ws, o } = edited();
    const r = resetAll(o);
    expect([r.id, r.label, r.patches]).toEqual(['test-mod', 'Test mod', []]);
    expect(applied(ws, r)).toEqual(skirmishDocs());
    const state = stateWith(o);
    const v = useVanilla(state);
    expect([v.active, v.profiles.length]).toEqual([null, 1]);
    expect(useVanilla(v)).toBe(v);
  });
});

describe('mods.edits: undo and redo', () => {
  it('steps back and forth over whole documents; a new step clears redo; the stack is capped', () => {
    let u = createUndo(0);
    expect([canUndo(u), canRedo(u)]).toEqual([false, false]);
    u = pushUndo(pushUndo(pushUndo(u, 1), 2), 3);
    expect(u.present).toBe(3);
    u = undo(undo(u));
    expect([u.present, canRedo(u)]).toEqual([1, true]);
    u = redo(u);
    expect(u.present).toBe(2);
    u = pushUndo(u, 9);
    expect([canRedo(u), u.present, u.past]).toEqual([false, 9, [0, 1, 2]]);
    expect(pushUndo(u, 9)).toBe(u);
    let big = createUndo(0);
    for (let i = 1; i <= UNDO_CAP + 25; i++) big = pushUndo(big, i);
    expect([big.past.length, big.past[0]]).toEqual([UNDO_CAP, 25]);
    expect(undo(createUndo('a')).present).toBe('a');
  });
});
