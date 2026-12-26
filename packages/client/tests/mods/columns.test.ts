// The mod app's columns (plan 3.3): twelve default-visible ones as in Forge, every path resolvable by `applyOverlays` on real 2050 units, liveness as the sim's
// registry says, and the cell of a unit (value + the targets the tuning model edits). Failure proof: misspell a catalogue path and that column's case fails by name.
import { describe, expect, it } from 'vitest';
import { applyOverlays } from '@threat-command/packs';
import type { OverlayPatchV1 } from '@threat-command/packs';
import { classifyLiveField } from '@threat-command/sim';
import { COLUMN_GROUPS, DEFAULT_VISIBLE_COLUMNS, MOD_COLUMNS, cellOf, columnById, columnContext } from '../../src/mods';
import { fixtureDocs, HUMVEE } from '../tuning/fixtureDocs';
import { skirmishDocs, u2050Docs, u2050Roster } from './helpers';

describe('mods.columns: the catalogue of the grid', () => {
  it('has 23 columns in Forge\'s four groups, ids unique, and the twelve default-visible ones', () => {
    expect(MOD_COLUMNS).toHaveLength(23);
    expect(new Set(MOD_COLUMNS.map((c) => c.id)).size).toBe(23);
    expect(COLUMN_GROUPS.map((g) => g.label)).toEqual(['Build & Resources', 'Combat & Defense', 'Movement', 'Special']);
    expect(COLUMN_GROUPS.map((g) => MOD_COLUMNS.filter((c) => c.group === g.id).length)).toEqual([3, 11, 5, 4]);
    expect(DEFAULT_VISIBLE_COLUMNS).toEqual(['cost', 'buildTime', 'power', 'maxHealth', 'damage', 'range', 'shotDelay', 'clipSize', 'vision', 'speed', 'maxSimultaneous', 'crushable']);
    expect(MOD_COLUMNS.filter((c) => c.modOnly).map((c) => c.id)).toEqual(['power', 'maxSimultaneous', 'crushable', 'crusher', 'transportSlots']);
  });

  it('every non-modOnly column is live or newObjects and matches its catalogue row; every modOnly one is restart (the sim registry)', () => {
    for (const c of MOD_COLUMNS) {
      for (const pattern of c.patterns) {
        const cls = classifyLiveField(c.kind, pattern, c.reach === 'body' ? 'body.active' : undefined);
        if (c.modOnly) expect(cls, `${c.id} (${c.kind} ${pattern})`).toBe('restart');
        else expect(cls, `${c.id} (${c.kind} ${pattern})`).not.toBe('restart');
        expect(cls, `${c.id} live`).toBe(c.live);
      }
    }
  });

  const docs = u2050Docs();
  const ctx = columnContext(docs);
  const roster = u2050Roster();

  it.each(MOD_COLUMNS.map((c) => [c.id, c] as const))('column %s: some 2050 unit has a cell and `set` of its value applies (no unknown-field / no-descriptor)', (_id, col) => {
    const withCell = roster.map((id) => ({ id, cell: cellOf(ctx, id, col) })).filter((x) => x.cell !== null);
    expect(withCell.length, `no 2050 unit has a ${col.id} cell`).toBeGreaterThan(0);
    const unit = withCell[0]!;
    const patches: OverlayPatchV1[] = unit.cell!.fields.map((f) => ({ op: 'set', kind: f.target.kind, entry: f.target.entry, path: f.path, value: f.value }));
    const r = applyOverlays(docs, [{ schema: 'gen.overlay/1', id: 'col-check', label: 'x', targets: { pack: 'u2050-rules', schema: '^6' }, patches }]);
    expect(r.ok ? [] : r.errors.map((e) => `${e.code} ${e.message}`), `${col.id} on ${unit.id}`).toEqual([]);
  });

  it('the Bison (2050) reads the draft values the plan quotes: cost 1035, vision 200, and the rest of its row', () => {
    const row = (id: string): number | undefined => cellOf(ctx, 'u2050.Bison', columnById(id)!)?.value;
    expect(['cost', 'buildTime', 'power', 'maxHealth', 'initialHealth', 'damage', 'range', 'shotDelay', 'clipSize', 'reload', 'vision', 'shroudClear', 'speed', 'turnRate', 'acceleration', 'braking', 'maxSimultaneous', 'crushable', 'crusher', 'transportSlots'].map(row))
      .toEqual([1035, 10, 0, 535, 535, 29.9, 170, 400, 4, 3000, 200, 200, 90, 120, 60, 240, 0, 0, 0, 0]);
  });

  it('a unit without the field has no cell: a building has no damage or speed, a unknown id has none at all', () => {
    const sk = columnContext(skirmishDocs());
    expect(cellOf(sk, 'fx.Barracks', columnById('damage')!)).toBeNull();
    expect(cellOf(sk, 'fx.Barracks', columnById('speed')!)).toBeNull();
    expect(cellOf(sk, 'fx.Barracks', columnById('cost')!)?.value).toBe(600);
    expect(cellOf(sk, 'fx.NoSuchUnit', columnById('cost')!)).toBeNull();
  });

  it('shot delay is one cell over two fields (min and max); the weapon cell targets the shared gun with both users listed', () => {
    const sk = columnContext(skirmishDocs());
    const cell = cellOf(sk, 'fx.Tank', columnById('shotDelay')!)!;
    expect(cell.fields.map((f) => `${f.target.kind} ${f.target.entry} ${f.path} = ${f.value}`)).toEqual([
      'weapons fx.TankGun delayBetweenShotsMs.min = 1000', 'weapons fx.TankGun delayBetweenShotsMs.max = 1000',
    ]);
    expect(cell.fields[0]!.target.users).toEqual(['fx.HeavyTank', 'fx.Tank']);
    expect(cell.fields[0]!.target.sites.map((s) => s.path)).toEqual(['weaponSets[key=].weapons[slot=primary].ref']);
  });

  it('the movement cell edits every locomotor of the normal set: the Humvee has two, the second is a sibling', () => {
    const c = columnContext(fixtureDocs());
    const cell = cellOf(c, HUMVEE, columnById('speed')!)!;
    expect(cell.fields).toHaveLength(1);
    const t = cell.fields[0]!.target;
    expect([t.entry, t.siblings?.map((s) => s.entry)]).toEqual(['zh.HumveeLocomotor', ['zh.HumveeWheelsLocomotor']]);
    expect(t.sites.map((s) => s.path)).toEqual(['locomotorSets[set=normal].refs']);
  });
});
