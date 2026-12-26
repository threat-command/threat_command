// The worker side of the tuning panel (M7 WP-B, plan 7.4 and 8): `tuning.describe` and `tuning.preview` over the world's stock docs, through WP-A's
// real `planStack` (no seams for the applier). Three rulesets: a hand-written gen.rules/3-shaped one for the field catalogue (no stack applied to
// it), the sim's `fixture:mini` (as `rulesetInputToDocs` gives it, every entry complete) for stacks, and the stock pack (GEN_PACKS) for the plan's
// real-data facts.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';
import { planStack, rulesetFromFiles, rulesetInputToDocs } from '@threat-command/sim';
import { localUsersIndex } from '@threat-command/client/tuning/catalog';
import { edit } from '@threat-command/client/tuning/model';
import type { EditTarget } from '@threat-command/client/tuning/model';
import { miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import type { FromSim, TuningFieldView, TuningPreview } from '../src/sim/protocol';
import { TuningHost, usersAfter, usersFromReferenceIndex } from '../src/sim/tuningHost';
import { CRUSADER, GUN, GUN_CLONE, HUMVEE, SCORPION, fixtureDocs, overlay } from '../../../packages/client/tests/tuning/fixtureDocs';
import { realPacks } from '../../../tests/realData';

const noIndex = (): never => { throw new Error('no reference index in this test'); };

function host(base: RulesDocs = fixtureDocs(), startStack: readonly OverlayV1[] = []) {
  const got: FromSim[] = [];
  const h = new TuningHost((m) => got.push(m), { referenceIndex: noIndex });
  h.bind({ base, startStack, world: () => null });
  return { h, got };
}
const fieldsOf = (m: FromSim | undefined): TuningFieldView[] => (m?.t === 'tuning' && m.result.ok ? m.result.fields : m?.t === 'tuningPreview' && m.result.ok ? Object.values(m.result.templates)[0] ?? [] : []);
const at = (fields: readonly TuningFieldView[], path: string, entry?: string): TuningFieldView | undefined => fields.find((f) => f.path === path && (entry === undefined || f.entry === entry));
const okPreview = (m: FromSim | undefined): Extract<TuningPreview, { ok: true }> => {
  if (m?.t !== 'tuningPreview' || !m.result.ok) throw new Error(`preview failed: ${JSON.stringify(m)}`);
  return m.result;
};

const mini = (): RulesDocs => rulesetInputToDocs(miniRuleset());
const MINI = 'fx.Crusader';
const MINI_GUN = 'fx.CrusaderGun';
const MINI_CLONE = 'ov.CrusaderGun_MOD_Crusader';
const miniOverlay = (id: string, patches: OverlayV1['patches']): OverlayV1 => ({ ...overlay(id, patches), targets: { pack: 'fixture:mini', schema: '^3' } });
const miniGunDamage: EditTarget = { template: MINI, kind: 'weapons', entry: MINI_GUN, path: 'damage.primary', sites: [{ path: 'weaponSets[key=].weapons[slot=primary].ref', value: MINI_GUN, key: '', slot: 'primary' }], users: ['fx.Comanche', MINI] };

describe('tuningHost', () => {
  it('a Crusader lists cost, build time, max health, the gun, armour, movement and vision with base and result (AC4.1)', () => {
    const { h, got } = host();
    h.describe({ t: 'tuning.describe', id: 7, template: CRUSADER });
    const m = got[0];
    expect(m?.t === 'tuning' && m.id).toBe(7);
    expect(m?.t === 'tuning' && m.result.ok && m.result.label).toBe('Crusader');
    const f = fieldsOf(m);
    const pick = (path: string, entry?: string) => { const v = at(f, path, entry); return v && [v.row, v.kind, v.entry, v.base, v.result, v.live, v.steps.length]; };
    expect(pick('cost.money')).toEqual(['cost.money', 'objects', CRUSADER, 900, 900, 'live', 0]);
    expect(pick('cost.buildTimeSec')).toEqual(['cost.buildTimeSec', 'objects', CRUSADER, 10, 10, 'live', 0]);
    expect(pick('components[key=ModuleTag_02].config.maxHealth')).toEqual(['body.maxHealth', 'objects', CRUSADER, 480, 480, 'newObjects', 0]);
    expect(pick('damage.primary')).toEqual(['weapon.damage.primary', 'weapons', GUN, 60, 60, 'live', 0]);
    expect(pick('range', GUN)).toEqual(['weapon.range', 'weapons', GUN, 150, 150, 'live', 0]);
    expect(pick('delayBetweenShotsMs.max')).toEqual(['weapon.delayBetweenShotsMs.max', 'weapons', GUN, 2000, 2000, 'live', 0]);
    expect(pick('clipSize')?.slice(0, 3)).toEqual(['weapon.clipSize', 'weapons', GUN]);
    expect(pick('clipReloadMs')?.slice(0, 3)).toEqual(['weapon.clipReloadMs', 'weapons', GUN]);
    expect(pick('damagePercent.smallArms')).toEqual(['armor.damagePercent', 'armors', 'zh.TankArmor', 25, 25, 'live', 0]);
    expect(pick('speed')).toEqual(['movement.speed', 'locomotors', 'zh.CrusaderLocomotor', 30, 30, 'live', 0]);
    expect(pick('acceleration')?.slice(0, 3)).toEqual(['movement.acceleration', 'locomotors', 'zh.CrusaderLocomotor']);
    expect(pick('turnRateDegPerSec')?.slice(0, 3)).toEqual(['movement.turnRateDegPerSec', 'locomotors', 'zh.CrusaderLocomotor']);
    expect(pick('vision.range')?.slice(0, 2)).toEqual(['vision.range', 'objects']);
    // shared definitions name their users and the via line; the template's own fields have neither
    expect([at(f, 'damage.primary')?.users, at(f, 'damage.primary')?.via]).toEqual([[CRUSADER, SCORPION], `weaponSets[key=].weapons[slot=primary] -> ${GUN}`]);
    expect([at(f, 'cost.money')?.users, at(f, 'cost.money')?.via]).toEqual([[], null]);
    expect(at(f, 'speed')?.users).toEqual([CRUSADER]);
    // the reference rows the panel's model clones through
    expect(f.filter((v) => v.row.startsWith('ref.')).map((v) => [v.path, v.result])).toEqual([
      ['weaponSets[key=].weapons[slot=primary].ref', GUN], ['armorSets[key=].armor', 'zh.TankArmor'], ['locomotorSets[set=normal].refs', ['zh.CrusaderLocomotor']],
    ]);
  });

  it('every field the host offers is live or newObjects (a restart-only field is never offered)', () => {
    const { h, got } = host();
    for (const t of [CRUSADER, SCORPION, HUMVEE]) h.describe({ t: 'tuning.describe', id: 1, template: t });
    const all = got.flatMap((m) => fieldsOf(m));
    expect(all.length).toBeGreaterThan(60);
    expect(new Set(all.map((v) => v.live))).toEqual(new Set(['live', 'newObjects']));
  });

  it('an unknown template, no world and a stack that does not apply answer ok: false with the reason', async () => {
    const { h, got } = host(mini());
    h.describe({ t: 'tuning.describe', id: 1, template: 'fx.Nothing' });
    h.preview({ t: 'tuning.preview', id: 2, stack: [miniOverlay('bad', [{ op: 'mul', kind: 'weapons', entry: 'fx.NoSuchGun', path: 'range', value: 2 }])], templates: [MINI] });
    const unbound = new TuningHost((m) => got.push(m));
    await unbound.whenReady();
    unbound.describe({ t: 'tuning.describe', id: 3, template: MINI });
    expect(got[0]?.t === 'tuning' && !got[0].result.ok && got[0].result.message).toBe('fx.Nothing is not in this ruleset');
    expect(got[1]?.t === 'tuningPreview' && !got[1].result.ok && got[1].result.issues.map((i) => [i.code, i.entry])).toEqual([['unknown-entry', 'fx.NoSuchGun']]);
    expect(got[2]?.t === 'tuning' && !got[2].result.ok && got[2].result.message).toBe('No game is running.');
  });

  it('the empty stack previews the stock values: no leaves, the stack hash of []', () => {
    const { h, got } = host(mini());
    h.preview({ t: 'tuning.preview', id: 5, stack: [], templates: [MINI] });
    const r = okPreview(got[0]);
    expect(r.classification).toEqual({ live: [], newObjects: [], restart: [] });
    expect(r.stackHash).toMatch(/^[0-9a-f]{8}$/);
    expect(at(r.templates[MINI] ?? [], 'damage.primary')?.result).toBe(60);
  });

  it('only this unit: the Crusader\'s gun is 90 through its clone, the other user keeps 60, and the users follow the clone (AC4.2)', () => {
    const active = edit(miniOverlay('sam', []), miniGunDamage, 90);
    const { h, got } = host(mini());
    h.preview({ t: 'tuning.preview', id: 1, stack: [active], templates: [MINI, 'fx.Comanche'] });
    const r = okPreview(got[0]);
    const dmg = at(r.templates[MINI] ?? [], 'damage.primary');
    expect([dmg?.entry, dmg?.base, dmg?.clonedFrom, dmg?.steps.map((s) => [s.overlay, s.op, s.before, s.after]), dmg?.result, dmg?.users]).toEqual([MINI_CLONE, undefined, MINI_GUN, [['sam', 'set', 60, 90]], 90, [MINI]]);
    expect(dmg?.via).toBe(`weaponSets[key=].weapons[slot=primary] -> ${MINI_CLONE}`);
    // an untouched field of the clone: copied from the source, no steps
    expect([at(r.templates[MINI] ?? [], 'range', MINI_CLONE)?.clonedFrom, at(r.templates[MINI] ?? [], 'range', MINI_CLONE)?.steps]).toEqual([MINI_GUN, []]);
    const other = at(r.templates['fx.Comanche'] ?? [], 'damage.primary');
    expect([other?.entry, other?.result, other?.users]).toEqual([MINI_GUN, 60, ['fx.Comanche']]);
    expect(r.classification).toEqual({ live: [{ kind: 'objects', entry: MINI, path: 'weaponSets[key=].weapons[slot=primary].ref' }, { kind: 'weapons', entry: MINI_CLONE, path: '' }], newObjects: [], restart: [] });
  });

  it('the stack hash, the steps of two overlays in stack order, and one plan for describe and preview of the same stack', () => {
    const forge = miniOverlay('forge', [{ op: 'set', kind: 'objects', entry: MINI, path: 'cost.money', value: 700 }]);
    const sam = miniOverlay('sam', [{ op: 'mul', kind: 'objects', entry: MINI, path: 'cost.money', value: 1.1 }]);
    const planned: number[] = [];
    const got: FromSim[] = [];
    const h = new TuningHost((m) => got.push(m), { referenceIndex: noIndex, plan: (b, s, st) => { planned.push(s.length); return planStack(b, s, st); } });
    h.bind({ base: mini(), startStack: [], world: () => null });
    h.preview({ t: 'tuning.preview', id: 1, stack: [forge, sam], templates: [MINI] });
    h.describe({ t: 'tuning.describe', id: 2, template: MINI, stack: [forge, sam] });
    expect(planned).toEqual([2]); // describe reused the preview's plan
    const cost = at(fieldsOf(got[1]), 'cost.money');
    expect([cost?.base, cost?.steps.map((s) => [s.overlay, s.op, s.after]), cost?.result]).toEqual([0, [['forge', 'set', 700], ['sam', 'mul', 770]], 770]);
    h.preview({ t: 'tuning.preview', id: 3, stack: [sam, forge] });
    expect(okPreview(got[0]).stackHash).not.toBe(okPreview(got[2]).stackHash);
    expect(planned).toEqual([2, 2]);
  });

  it('classifies every changed leaf by the sim\'s registry: cost live, body health for new units, geometry needs a restart', () => {
    const { h, got } = host(mini());
    h.preview({ t: 'tuning.preview', id: 1, stack: [miniOverlay('x', [
      { op: 'set', kind: 'objects', entry: MINI, path: 'cost.money', value: 700 },
      { op: 'set', kind: 'objects', entry: MINI, path: 'components[key=body].config.maxHealth', value: 999 },
      { op: 'set', kind: 'objects', entry: MINI, path: 'geometry.majorRadius', value: 30 },
    ])] });
    expect(okPreview(got[0]).classification).toEqual({
      live: [{ kind: 'objects', entry: MINI, path: 'cost.money' }],
      newObjects: [{ kind: 'objects', entry: MINI, path: 'components[key=body].config.maxHealth' }],
      restart: [{ kind: 'objects', entry: MINI, path: 'geometry.majorRadius' }],
    });
  });

  it('a world started on a stack: that stack is in force; [] previews a revert, and a restart-only start change makes [] restart-only (Restart as Vanilla)', () => {
    const start = miniOverlay('start', [{ op: 'set', kind: 'objects', entry: MINI, path: 'cost.money', value: 700 }, { op: 'set', kind: 'objects', entry: MINI, path: 'geometry.majorRadius', value: 30 }]);
    const { h, got } = host(mini(), [start]);
    h.describe({ t: 'tuning.describe', id: 1, template: MINI });
    expect(at(fieldsOf(got[0]), 'cost.money')?.result).toBe(700);
    h.preview({ t: 'tuning.preview', id: 2, stack: [start] });
    expect(okPreview(got[1]).classification).toEqual({ live: [], newObjects: [], restart: [] });
    h.preview({ t: 'tuning.preview', id: 3, stack: [], templates: [MINI] });
    const vanilla = okPreview(got[2]);
    expect(vanilla.classification).toEqual({ live: [{ kind: 'objects', entry: MINI, path: 'cost.money' }], newObjects: [], restart: [{ kind: 'objects', entry: MINI, path: 'geometry.majorRadius' }] });
    expect(at(vanilla.templates[MINI] ?? [], 'cost.money')?.result).toBe(0);
  });

  it('describe without a stack uses the stack in force: an overlay.apply replaces it, and Vanilla ([]) shows the stock values again (AC4.4)', () => {
    const o = miniOverlay('o', [{ op: 'set', kind: 'objects', entry: MINI, path: 'cost.money', value: 675 }]);
    const { h, got } = host(mini());
    h.noteCommand({ type: 'overlay.apply', player: 1, stack: [o] });
    expect(h.stackInForce).toEqual([o]);
    h.describe({ t: 'tuning.describe', id: 1, template: MINI });
    h.noteCommand({ type: 'overlay.apply', player: 1, stack: [] });
    h.describe({ t: 'tuning.describe', id: 2, template: MINI });
    expect([at(fieldsOf(got[0]), 'cost.money')?.result, at(fieldsOf(got[0]), 'cost.money')?.steps.length]).toEqual([675, 1]);
    expect([at(fieldsOf(got[1]), 'cost.money')?.result, at(fieldsOf(got[1]), 'cost.money')?.steps.length]).toEqual([0, 0]);
    h.bind({ base: mini(), startStack: [], world: () => null });
    expect(h.stackInForce).toEqual([]);
  });

  it('the reference index (WP-C) gives users; other uses count as users so "only this unit" clones (M7-D6)', async () => {
    const idx = { schema: 'gen.ref-index/0' as const, weapons: { 'zh.HumveeMissileWeapon': [{ via: 'weaponSet' as const, object: HUMVEE, key: 'playerUpgrade', slot: 'secondary' }, { via: 'other' as const, from: 'objectCreationLists:zh.OCL_HumveeMissile', field: 'nuggets' }] }, armors: {}, locomotors: {} };
    expect(usersFromReferenceIndex(idx).weapons.get('zh.HumveeMissileWeapon')).toEqual([HUMVEE, 'objectCreationLists:zh.OCL_HumveeMissile']);
    const got: FromSim[] = [];
    const h = new TuningHost((m) => got.push(m), { referenceIndex: () => idx });
    h.bind({ base: fixtureDocs(), startStack: [], world: () => null });
    h.describe({ t: 'tuning.describe', id: 1, template: HUMVEE });
    expect(at(fieldsOf(got[0]), 'damage.primary', 'zh.HumveeMissileWeapon')?.users).toEqual([HUMVEE, 'objectCreationLists:zh.OCL_HumveeMissile']);
    expect(h.usersSource).toBe('reference-index');
    // the real index over the fixture: the Crusader gun's two set users
    const real = new TuningHost((m) => got.push(m));
    await real.whenReady();
    real.bind({ base: mini(), startStack: [], world: () => null });
    real.describe({ t: 'tuning.describe', id: 2, template: MINI });
    expect([at(fieldsOf(got[1]), 'damage.primary')?.users, real.usersSource]).toEqual([['fx.Comanche', MINI], 'reference-index']);
  });

  it('usersAfter moves a touched object\'s references to what it names after the stack (copy-on-write)', () => {
    const before = fixtureDocs();
    const after = structuredClone(before) as RulesDocs & { objects: { entries: Record<string, any>[] } };
    after.objects.entries[0]!.weaponSets[0].weapons[0].ref = GUN_CLONE;
    const base = localUsersIndex(before);
    const u = usersAfter(base, before, after, new Map([['objects', new Set([CRUSADER])]]));
    expect([u.weapons.get(GUN), u.weapons.get(GUN_CLONE)]).toEqual([[SCORPION], [CRUSADER]]);
    expect(base.weapons.get(GUN)).toEqual([CRUSADER, SCORPION]);
    expect(usersAfter(base, before, after, new Map())).toBe(base);
  });
});

const real = realPacks({ label: 'tuningHost on the stock ruleset', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const have = real.have;

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('tuningHost on the stock ruleset (GEN_PACKS)', () => {
  const stock = (): RulesDocs => {
    const files: Record<string, { entries: unknown[] }> = {};
    for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData', 'crates', 'skirmishAi']) {
      const f = join(PACKS, 'zh-rules/rules', `${kind}.json`);
      if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
    }
    return rulesetInputToDocs(rulesetFromFiles(files));
  };

  it('the stock Crusader: $900, 10 s, 480 health, the gun 60 / 150 / 2000 ms shared by 7; only this unit gives 90 and the GLA Light Tank keeps 60 (AC4.1, AC4.2)', async () => {
    expect(have).toBe(true);
    const got: FromSim[] = [];
    const h = new TuningHost((m) => got.push(m));
    await h.whenReady();
    h.bind({ base: stock(), startStack: [], world: () => null });
    h.describe({ t: 'tuning.describe', id: 1, template: CRUSADER });
    const f = fieldsOf(got[0]);
    const v = (path: string): unknown => at(f, path)?.result;
    expect([v('cost.money'), v('cost.buildTimeSec'), v('components[key=ModuleTag_02].config.maxHealth'), v('damage.primary'), v('delayBetweenShotsMs.min')]).toEqual([900, 10, 480, 60, 2000]);
    expect(at(f, 'range', GUN)?.result).toBe(150);
    expect(at(f, 'damage.primary')?.users.filter((u) => !u.includes(':'))).toHaveLength(7);
    expect(at(f, 'damage.primary')?.users).toContain(SCORPION);
    expect(f.filter((x) => x.row === 'armor.damagePercent').length).toBeGreaterThan(30);
    const gun = at(f, 'damage.primary') as TuningFieldView;
    const sites = f.filter((x) => x.row === 'ref.weapon' && x.result === GUN).map((x) => ({ path: x.path, value: GUN, key: '', slot: 'primary' }));
    const active = edit(overlay('owner-crusader-buff', [], 'Crusader buff'), { template: CRUSADER, kind: 'weapons', entry: GUN, path: 'damage.primary', sites, users: gun.users }, 90);
    h.preview({ t: 'tuning.preview', id: 2, stack: [active], templates: [CRUSADER, SCORPION] });
    const r = okPreview(got[1]);
    expect([at(r.templates[CRUSADER] ?? [], 'damage.primary')?.entry, at(r.templates[CRUSADER] ?? [], 'damage.primary')?.result]).toEqual([GUN_CLONE, 90]);
    expect([at(r.templates[SCORPION] ?? [], 'damage.primary')?.entry, at(r.templates[SCORPION] ?? [], 'damage.primary')?.result]).toEqual([GUN, 60]);
    expect(r.classification.restart).toEqual([]);
  });

  it('Colonel Burton: one movement edit changes his ground and cliff locomotors alike, through two clones and one refs list (solar.io, 2026-10-19)', async () => {
    const BURTON = 'zh.AmericaInfantryColonelBurton';
    const got: FromSim[] = [];
    const h = new TuningHost((m) => got.push(m));
    await h.whenReady();
    h.bind({ base: stock(), startStack: [], world: () => null });
    h.describe({ t: 'tuning.describe', id: 1, template: BURTON });
    const speeds = fieldsOf(got[0]).filter((v) => v.row === 'movement.speed' && (v.via ?? '').startsWith('locomotorSets[set=normal]'));
    expect(speeds.map((v) => v.entry)).toEqual(['zh.ColonelBurtonGroundLocomotor', 'zh.ColonelBurtonCliffLocomotor']);
    const refs = fieldsOf(got[0]).find((v) => v.path === 'locomotorSets[set=normal].refs') as TuningFieldView;
    const [ground, cliff] = speeds as [TuningFieldView, TuningFieldView];
    const target: EditTarget = { template: BURTON, kind: 'locomotors', entry: ground.entry, path: 'speed', users: ground.users, siblings: [{ entry: cliff.entry, users: cliff.users }], sites: [{ path: refs.path, value: refs.result as string[], key: 'normal', slot: null }] };
    h.preview({ t: 'tuning.preview', id: 2, stack: [edit(overlay('burton', []), target, 2, 'mul')], templates: [BURTON] });
    const after = okPreview(got[1]);
    const now = (after.templates[BURTON] ?? []).filter((v) => v.row === 'movement.speed' && (v.via ?? '').startsWith('locomotorSets[set=normal]'));
    expect(now.map((v) => [v.entry, v.result])).toEqual([
      ['ov.ColonelBurtonGroundLocomotor_MOD_AmericaInfantryColonelBurton', (ground.result as number) * 2],
      ['ov.ColonelBurtonCliffLocomotor_MOD_AmericaInfantryColonelBurton', (cliff.result as number) * 2],
    ]);
    expect(after.classification.restart).toEqual([]);
  });

  it('the Forge sample overlay previews live: cost 675, health 600 for new units, the cloned gun at 1500 ms (AC5.4 in the panel\'s terms)', async () => {
    const sample = JSON.parse(readFileSync(join(__dirname, '../../../content/overlays/m7-forge-sample.json'), 'utf8')) as OverlayV1;
    const got: FromSim[] = [];
    const h = new TuningHost((m) => got.push(m));
    await h.whenReady();
    h.bind({ base: stock(), startStack: [], world: () => null });
    h.preview({ t: 'tuning.preview', id: 1, stack: [sample], templates: [CRUSADER] });
    const r = okPreview(got[0]);
    const f = r.templates[CRUSADER] ?? [];
    expect([at(f, 'cost.money')?.result, at(f, 'components[key=ModuleTag_02].config.maxHealth')?.result, at(f, 'delayBetweenShotsMs.min')?.entry, at(f, 'delayBetweenShotsMs.min')?.result]).toEqual([675, 600, GUN_CLONE, 1500]);
    expect(r.classification.restart).toEqual([]);
    expect(r.classification.newObjects).toEqual([{ kind: 'objects', entry: CRUSADER, path: 'components[key=ModuleTag_02].config.maxHealth' }]);
  });
});
