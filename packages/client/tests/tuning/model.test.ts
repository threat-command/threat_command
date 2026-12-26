// The tuning edit model (M7 WP-B, plan 9.2): one patch per field, "only this unit" by default (M7-S1) as clone, ref and patch, resets that
// clean up after themselves. Mutations B1 (a second edit appends) and B7 (default scope "all users") fail the first two tests.
import { describe, expect, it } from 'vitest';
import type { OverlayPatchV1, OverlayV1 } from '@threat-command/packs';
import { DEFAULT_SCOPE, changeCount, cloneIdFor, edit, isOwnClone, isShared, newOverlay, patchFor, rescope, reset, slugId } from '../../src/tuning/model';
import type { EditTarget } from '../../src/tuning/model';
import { CRUSADER, GUN, GUN_CLONE, HUMVEE, SCORPION } from './fixtureDocs';

const blank = (): OverlayV1 => newOverlay('owner-crusader-buff', 'Crusader buff', 'zh-rules', '^3', () => '2026-10-19T20:00:00Z');
const gunSite = { path: 'weaponSets[key=].weapons[slot=primary].ref', value: GUN, key: '', slot: 'primary' };
const gunDamage: EditTarget = { template: CRUSADER, kind: 'weapons', entry: GUN, path: 'damage.primary', sites: [gunSite], users: [CRUSADER, SCORPION] };
const cost: EditTarget = { template: CRUSADER, kind: 'objects', entry: CRUSADER, path: 'cost.money', sites: [], users: [], integer: true };
const line = (p: OverlayPatchV1): string => (p.op === 'clone' ? `clone ${p.kind} ${p.entry} from ${p.from}` : `${p.op} ${p.kind} ${p.entry} ${p.path} ${JSON.stringify(p.value)}`);

describe('tuning.model', () => {
  it('a second edit replaces the patch', () => {
    const once = edit(blank(), cost, 700);
    const twice = edit(once, cost, 675);
    expect(twice.patches.map(line)).toEqual([`set objects ${CRUSADER} cost.money 675`]);
    // a different op on the same field still replaces it (one patch per kind, entry and path)
    expect(edit(twice, cost, 0.75, 'mul').patches.map(line)).toEqual([`mul objects ${CRUSADER} cost.money 0.75`]);
    expect(once.patches.map(line)).toEqual([`set objects ${CRUSADER} cost.money 700`]); // inputs are never changed
  });

  it('a shared weapon edit defaults to this unit only (clone, ref, patch)', () => {
    expect(DEFAULT_SCOPE).toBe('unit');
    const o = edit(blank(), gunDamage, 90);
    expect(o.patches.map(line)).toEqual([
      `clone weapons ${GUN_CLONE} from ${GUN}`,
      `set objects ${CRUSADER} weaponSets[key=].weapons[slot=primary].ref "${GUN_CLONE}"`,
      `set weapons ${GUN_CLONE} damage.primary 90`,
    ]);
    // nothing touches the shared id, so the light tank keeps its 60
    expect(o.patches.some((p) => p.entry === GUN)).toBe(false);
  });

  it('"only this unit" is idempotent: a second edit of the same definition adds no clone or reference set', () => {
    const o = edit(edit(blank(), gunDamage, 90), { ...gunDamage, path: 'range' }, 175);
    const again = edit(o, gunDamage, 95);
    expect(again.patches.map(line)).toEqual([
      `clone weapons ${GUN_CLONE} from ${GUN}`,
      `set objects ${CRUSADER} weaponSets[key=].weapons[slot=primary].ref "${GUN_CLONE}"`,
      `set weapons ${GUN_CLONE} damage.primary 95`,
      `set weapons ${GUN_CLONE} range 175`,
    ]);
    expect(changeCount(again)).toBe(2);
  });

  it('after a preview the field lives in the clone: edits patch it in place', () => {
    const viaClone: EditTarget = { ...gunDamage, entry: GUN_CLONE, sites: [{ ...gunSite, value: GUN_CLONE }], users: [CRUSADER] };
    expect(isOwnClone(GUN_CLONE, CRUSADER)).toBe(true);
    expect(isShared(viaClone)).toBe(false);
    const o = edit(edit(blank(), gunDamage, 90), viaClone, 100);
    expect(o.patches.map(line).slice(-1)).toEqual([`set weapons ${GUN_CLONE} damage.primary 100`]);
    expect(o.patches).toHaveLength(3);
  });

  it('scope "all users" patches the shared id; a definition only this unit uses is patched where it lives', () => {
    expect(edit(blank(), gunDamage, 90, 'set', 'all').patches.map(line)).toEqual([`set weapons ${GUN} damage.primary 90`]);
    const lonely: EditTarget = { template: CRUSADER, kind: 'locomotors', entry: 'zh.CrusaderLocomotor', path: 'speed', sites: [{ path: 'locomotorSets[set=normal].refs', value: ['zh.CrusaderLocomotor'], key: 'normal', slot: null }], users: [CRUSADER] };
    expect(edit(blank(), lonely, 1.2, 'mul').patches.map(line)).toEqual(['mul locomotors zh.CrusaderLocomotor speed 1.2']);
  });

  it('every site that names the definition is pointed at the clone; a locomotor list keeps its other items and order', () => {
    const humveeGun: EditTarget = { template: HUMVEE, kind: 'weapons', entry: 'zh.HumveeGun', path: 'damage.primary', users: [HUMVEE, 'zh.Other'], sites: [
      { path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'zh.HumveeGun', key: '', slot: 'primary' },
      { path: 'weaponSets[key=playerUpgrade].weapons[slot=primary].ref', value: 'zh.HumveeGun', key: 'playerUpgrade', slot: 'primary' },
    ] };
    expect(edit(blank(), humveeGun, 10).patches.map(line)).toEqual([
      'clone weapons ov.HumveeGun_MOD_AmericaVehicleHumvee from zh.HumveeGun',
      `set objects ${HUMVEE} weaponSets[key=].weapons[slot=primary].ref "ov.HumveeGun_MOD_AmericaVehicleHumvee"`,
      `set objects ${HUMVEE} weaponSets[key=playerUpgrade].weapons[slot=primary].ref "ov.HumveeGun_MOD_AmericaVehicleHumvee"`,
      'set weapons ov.HumveeGun_MOD_AmericaVehicleHumvee damage.primary 10',
    ]);
    const wheels: EditTarget = { template: HUMVEE, kind: 'locomotors', entry: 'zh.HumveeWheelsLocomotor', path: 'speed', users: [HUMVEE, 'zh.Other'], sites: [{ path: 'locomotorSets[set=normal].refs', value: ['zh.HumveeLocomotor', 'zh.HumveeWheelsLocomotor'], key: 'normal', slot: null }] };
    const o = edit(blank(), wheels, 70);
    expect(o.patches.map(line)[1]).toBe(`set objects ${HUMVEE} locomotorSets[set=normal].refs ["zh.HumveeLocomotor","ov.HumveeWheelsLocomotor_MOD_AmericaVehicleHumvee"]`);
  });

  it('reset removes the patch, and a clone left with nothing goes with its reference sets', () => {
    const o = edit(edit(edit(blank(), gunDamage, 90), { ...gunDamage, path: 'range' }, 175), cost, 675);
    const lessRange = reset(o, { ...gunDamage, entry: GUN_CLONE, path: 'range' });
    expect(lessRange.patches.map(line)).toEqual([
      `clone weapons ${GUN_CLONE} from ${GUN}`,
      `set objects ${CRUSADER} weaponSets[key=].weapons[slot=primary].ref "${GUN_CLONE}"`,
      `set weapons ${GUN_CLONE} damage.primary 90`,
      `set objects ${CRUSADER} cost.money 675`,
    ]);
    const noGun = reset(lessRange, { ...gunDamage, entry: GUN_CLONE });
    expect(noGun.patches.map(line)).toEqual([`set objects ${CRUSADER} cost.money 675`]);
    expect(changeCount(reset(noGun, cost))).toBe(0);
  });

  it('rescope moves this unit\'s edits between its clone and the shared id', () => {
    const unit = edit(edit(blank(), gunDamage, 90), { ...gunDamage, path: 'range' }, 175);
    const target = { ...gunDamage, entry: GUN_CLONE, users: [CRUSADER] };
    const all = rescope(unit, target, 'all', ['damage.primary', 'range']);
    expect(all.patches.map(line)).toEqual([`set weapons ${GUN} damage.primary 90`, `set weapons ${GUN} range 175`]);
    const back = rescope(all, gunDamage, 'unit', ['damage.primary', 'range']);
    expect(back.patches.map(line)).toEqual([
      `clone weapons ${GUN_CLONE} from ${GUN}`,
      `set objects ${CRUSADER} weaponSets[key=].weapons[slot=primary].ref "${GUN_CLONE}"`,
      `set weapons ${GUN_CLONE} damage.primary 90`,
      `set weapons ${GUN_CLONE} range 175`,
    ]);
  });

  it('rescope cannot undo a clone a lower overlay made: the active overlay is returned unchanged', () => {
    const active = edit(blank(), { ...gunDamage, entry: GUN_CLONE, users: [CRUSADER] }, 100);
    expect(active.patches.map(line)).toEqual([`set weapons ${GUN_CLONE} damage.primary 100`]);
    expect(rescope(active, { ...gunDamage, entry: GUN_CLONE, users: [CRUSADER] }, 'all', ['damage.primary'])).toBe(active);
    // and a field of the template itself has no scope
    expect(rescope(active, cost, 'all', ['cost.money'])).toBe(active);
  });

  it('an integer field refuses a fractional set; add and mul pass (the applier rounds)', () => {
    expect(() => edit(blank(), cost, 675.5)).toThrow(/whole numbers/);
    expect(() => edit(blank(), cost, Number.NaN)).toThrow(/number/);
    expect(edit(blank(), cost, 1.1, 'mul').patches).toHaveLength(1);
  });

  it('patchFor finds the field\'s patch; clone ids follow ov.<From>_MOD_<Object>', () => {
    const o = edit(blank(), gunDamage, 90);
    expect(patchFor(o, 'weapons', GUN_CLONE, 'damage.primary')?.value).toBe(90);
    expect(patchFor(o, 'weapons', GUN, 'damage.primary')).toBeNull();
    expect(cloneIdFor(GUN, CRUSADER)).toBe(GUN_CLONE);
  });

  it('movement edits every locomotor the unit holds at the set: this unit only clones each, with one refs list (solar.io, 2026-10-19)', () => {
    const BURTON = 'zh.AmericaInfantryColonelBurton';
    const list = ['zh.ColonelBurtonGroundLocomotor', 'zh.ColonelBurtonCliffLocomotor'];
    const site = { path: 'locomotorSets[set=normal].refs', value: list, key: 'normal', slot: null };
    const speed: EditTarget = { template: BURTON, kind: 'locomotors', entry: list[0] as string, path: 'speed', sites: [site], users: [BURTON, 'zh.Boss_InfantryColonelBurton'], siblings: [{ entry: list[1] as string, users: [BURTON, 'zh.Boss_InfantryColonelBurton'] }] };
    const o = edit(blank(), speed, 1.5, 'mul');
    expect(o.patches.map(line)).toEqual([
      'clone locomotors ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton from zh.ColonelBurtonGroundLocomotor',
      'clone locomotors ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton from zh.ColonelBurtonCliffLocomotor',
      `set objects ${BURTON} locomotorSets[set=normal].refs ["ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton","ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton"]`,
      'mul locomotors ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton speed 1.5',
      'mul locomotors ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton speed 1.5',
    ]);
    expect(changeCount(o)).toBe(2);
    // scope all: both shared locomotors, no clone
    expect(edit(blank(), speed, 1.5, 'mul', 'all').patches.map(line)).toEqual(['mul locomotors zh.ColonelBurtonGroundLocomotor speed 1.5', 'mul locomotors zh.ColonelBurtonCliffLocomotor speed 1.5']);
    // a reset of the row (named by the shared ids, as the rows read before a preview) takes both patches, both clones and the list
    expect(reset(o, { ...speed }).patches).toEqual([]);
    // back to all users and to this unit again
    const all = rescope(o, { ...speed, entry: 'ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton', siblings: [{ entry: 'ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton', users: [BURTON] }] }, 'all', ['speed']);
    expect(all.patches.map(line)).toEqual(['mul locomotors zh.ColonelBurtonGroundLocomotor speed 1.5', 'mul locomotors zh.ColonelBurtonCliffLocomotor speed 1.5']);
    expect(rescope(all, speed, 'unit', ['speed']).patches.map(line)).toEqual(o.patches.map(line));
  });

  it('a list keeps a clone that still carries a change when another one goes back to its source', () => {
    const BURTON = 'zh.AmericaInfantryColonelBurton';
    const g = 'ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton';
    const c = 'ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton';
    const o: OverlayV1 = { ...blank(), patches: [
      { op: 'clone', kind: 'locomotors', entry: g, from: 'zh.ColonelBurtonGroundLocomotor' },
      { op: 'clone', kind: 'locomotors', entry: c, from: 'zh.ColonelBurtonCliffLocomotor' },
      { op: 'set', kind: 'objects', entry: BURTON, path: 'locomotorSets[set=normal].refs', value: [g, c] },
      { op: 'set', kind: 'locomotors', entry: g, path: 'speed', value: 40 },
      { op: 'set', kind: 'locomotors', entry: c, path: 'turnRateDegPerSec', value: 90 },
    ] };
    expect(reset(o, { kind: 'locomotors', entry: g, path: 'speed', template: BURTON }).patches.map(line)).toEqual([
      `clone locomotors ${c} from zh.ColonelBurtonCliffLocomotor`,
      `set objects ${BURTON} locomotorSets[set=normal].refs ["zh.ColonelBurtonGroundLocomotor","${c}"]`,
      `set locomotors ${c} turnRateDegPerSec 90`,
    ]);
  });

  it('slugId makes a valid overlay id from a name', () => {
    expect(slugId('Owner crusader buff!')).toBe('owner-crusader-buff');
    expect(slugId('  ')).toBe('');
    expect(slugId('x'.repeat(80))).toHaveLength(64);
  });
});
