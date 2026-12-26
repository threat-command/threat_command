// forge.export: the clone rule and the overlay document (plan 10.3 and 10.4), against the synthetic fixture's reference index.
import { beforeAll, describe, expect, it } from 'vitest';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';
import { BRIDGE_RULES_SCHEMA_MAJOR, BRIDGE_VERSION, forgeProfileToOverlay, referenceIndexFromRuleset } from '../../src/forge';
import type { ForgeChange, ForgeProfileInput, ReferenceIndex } from '../../src/forge';
import { RULES_SCHEMA_MAJOR, slugOverlayId } from '../../src/forge/export';
import { rulesDocsFromArchive } from '../../src/forge/references';
import { fixtureArchive } from './fixture';
import { appliedRules, overlayProblems, resolvedObjects } from './resolve';

let docs: RulesDocs;
let index: ReferenceIndex;
beforeAll(async () => {
  docs = await rulesDocsFromArchive(fixtureArchive());
  index = referenceIndexFromRuleset(docs);
});

const NONE = 'Conditions=None';
const ch = (objectName: string, attribute: string, context: string, value: string, iniKey?: string): ForgeChange => ({
  objectName, attribute, iniKey: iniKey ?? attribute.charAt(0).toUpperCase() + attribute.slice(1), context, value, defaultValue: null,
});
const gun = (objectName: string, attribute: string, value: string, weapon = 'CrusaderGun', conditions = NONE): ForgeChange =>
  ch(objectName, attribute, `weapon:${weapon}:PRIMARY:${conditions}`, value);
const loco = (objectName: string, attribute: string, value: string, name = 'DualGround', set = 'SET_NORMAL'): ForgeChange =>
  ch(objectName, attribute, `locomotor:${name}:${set}`, value);
const profile = (changes: ForgeChange[], extra: Partial<ForgeProfileInput> = {}): ForgeProfileInput => ({
  id: 'p1', name: 'My Profile', description: null, changes, exportedAt: '2026-10-19T21:00:00Z', ...extra,
});
const run = (changes: ForgeChange[], extra: Partial<ForgeProfileInput> = {}) => forgeProfileToOverlay(profile(changes, extra), index);
/** patches as short text: `set weapons zh.X damage.primary=90`, `clone weapons ov.X from zh.X` */
const lines = (o: OverlayV1): string[] => o.patches.map((p) => (p.op === 'clone' ? `clone ${p.kind} ${p.entry} from ${p.from}` : `${p.op} ${p.kind} ${p.entry} ${p.path}=${JSON.stringify(p.value)}`));

describe('forge.export', () => {
  describe('the document', () => {
    it('one profile is one gen.overlay/1 document with id, label, description, targets and source', () => {
      const { overlay } = run([ch('TankA', 'buildCost', 'object', '700')], { name: 'Owner: Crusader Buff!', description: 'cheap tanks' });
      expect(overlay).toEqual({
        schema: 'gen.overlay/1',
        id: 'owner-crusader-buff',
        label: 'Owner: Crusader Buff!',
        description: 'cheap tanks',
        targets: { pack: 'zh-rules', schema: '^3' },
        source: { tool: 'generals-forge', ref: 'p1', exportedAt: '2026-10-19T21:00:00Z' },
        patches: [{ op: 'set', kind: 'objects', entry: 'zh.TankA', path: 'cost.money', value: 700 }],
      });
    });

    it('the document passes the structural check (ids, paths, clone sources, target range)', () => {
      const { overlay } = run([
        ch('TankA', 'buildCost', 'object', '700'), gun('TankA', 'primaryDamage', '90'), loco('Burton', 'speed', '55'),
        ch('TankA', 'maxHealth', 'body:ActiveBody:ModuleTag_02', '600'),
      ]);
      expect(overlayProblems(overlay)).toEqual([]);
    });

    it('a profile with no changes is a valid empty overlay', () => {
      const { overlay, report } = run([]);
      expect(overlay.patches).toEqual([]);
      expect(report).toEqual({ mapped: 0, shared: [], cloned: [], skipped: [] });
      expect(overlayProblems(overlay)).toEqual([]);
    });

    it('the id is the profile name slugged to [a-z0-9-], 64 characters at most', () => {
      expect(slugOverlayId('USA Rapid Response (Sample)', 'x')).toBe('usa-rapid-response-sample');
      expect(slugOverlayId('  --Hello__World--  ', 'x')).toBe('hello-world');
      expect(slugOverlayId('a'.repeat(100), 'x')).toBe('a'.repeat(64));
      expect(slugOverlayId('!!!', 'Q6ARgfLa')).toBe('q6argfla');
      expect(slugOverlayId('', '')).toBe('forge-profile');
    });

    it('an empty profile name still gives a valid id and a non-empty label', () => {
      const { overlay } = run([], { name: '', id: 'EZsDSTQg' });
      expect(overlay.id).toBe('ezsdstqg');
      expect(overlay.label).toBe('ezsdstqg');
    });

    it('the description is left out when it is empty', () => {
      expect('description' in run([], { description: '   ' }).overlay).toBe(false);
    });

    it('the bridge version and rules schema are the ones the exporter writes', () => {
      expect(BRIDGE_VERSION).toBe('1.0.0');
      expect(BRIDGE_RULES_SCHEMA_MAJOR).toBe(3);
      expect(RULES_SCHEMA_MAJOR).toBe(BRIDGE_RULES_SCHEMA_MAJOR);
    });

    it('the same input gives the same bytes, whatever the order of the changes', () => {
      const changes = [
        gun('TankA', 'primaryDamage', '90'), gun('TankA', 'attackRange', '200'), ch('TankB', 'buildCost', 'object', '800'),
        loco('Burton', 'speed', '55'), ch('TankA', 'visionRange', 'object', '999'), gun('TankB', 'primaryDamage', '95'),
      ];
      const a = JSON.stringify(run(changes));
      expect(JSON.stringify(run([...changes].reverse()))).toBe(a);
      expect(JSON.stringify(run(changes))).toBe(a);
    });

    it('the last change to an attribute wins', () => {
      const { overlay, report } = run([ch('TankA', 'buildCost', 'object', '700'), ch('TankA', 'buildCost', 'object', '650')]);
      expect(lines(overlay)).toEqual(['set objects zh.TankA cost.money=650']);
      expect(report.mapped).toBe(1);
    });
  });

  describe('object rows', () => {
    it('cost, vision and body changes are set patches on the object, in table order', () => {
      const { overlay, report } = run([
        ch('TankA', 'maxHealth', 'body:ActiveBody:ModuleTag_02', '600'), ch('TankA', 'visionRange', 'object', '180'), ch('TankA', 'buildCost', 'object', '675'),
      ]);
      expect(lines(overlay)).toEqual([
        'set objects zh.TankA cost.money=675',
        'set objects zh.TankA vision.range=180',
        'set objects zh.TankA components[key=ModuleTag_02].config.maxHealth=600',
      ]);
      expect(report).toEqual({ mapped: 3, shared: [], cloned: [], skipped: [] });
    });
  });

  describe('weapons: share or clone', () => {
    it('a weapon change on 1 of 3 users gives a clone, a patch on the clone, and a set of that unit\'s weapon-set ref', () => {
      const { overlay, report } = run([gun('TankB', 'primaryDamage', '90')]);
      expect(lines(overlay)).toEqual([
        'clone weapons ov.CrusaderGun_MOD_TankB from zh.CrusaderGun',
        'set weapons ov.CrusaderGun_MOD_TankB damage.primary=90',
        'set objects zh.TankB weaponSets[key=].weapons[slot=primary].ref="ov.CrusaderGun_MOD_TankB"',
      ]);
      expect(report).toMatchObject({ mapped: 1, shared: [], cloned: ['ov.CrusaderGun_MOD_TankB'] });
    });

    it('a change shared by every user (no non-weapon-set reference) gives one patch on the shared id', () => {
      const { overlay, report } = run([gun('MissileA', 'attackRange', '400', 'TomahawkGun'), gun('MissileB', 'attackRange', '400', 'TomahawkGun')]);
      expect(lines(overlay)).toEqual(['set weapons zh.TomahawkGun range=400']);
      expect(report).toEqual({ mapped: 2, shared: ['zh.TomahawkGun'], cloned: [], skipped: [] });
    });

    it('two of three users changed: clones', () => {
      const { overlay, report } = run([gun('TankA', 'primaryDamage', '90'), gun('TankB', 'primaryDamage', '90')]);
      expect(report.shared).toEqual([]);
      expect(report.cloned).toEqual(['ov.CrusaderGun_MOD_TankA', 'ov.CrusaderGun_MOD_TankB']);
      expect(lines(overlay).filter((l) => l.startsWith('clone'))).toHaveLength(2);
      expect(lines(overlay)).not.toContain('set weapons zh.CrusaderGun damage.primary=90');
    });

    it('all users changed to different values: clones', () => {
      const { overlay, report } = run([gun('MissileA', 'attackRange', '400', 'TomahawkGun'), gun('MissileB', 'attackRange', '450', 'TomahawkGun')]);
      expect(report.shared).toEqual([]);
      expect(report.cloned).toEqual(['ov.TomahawkGun_MOD_MissileA', 'ov.TomahawkGun_MOD_MissileB']);
      expect(lines(overlay)).toContain('set weapons ov.TomahawkGun_MOD_MissileA range=400');
      expect(lines(overlay)).toContain('set weapons ov.TomahawkGun_MOD_MissileB range=450');
    });

    it('all users changed on different attributes: clones', () => {
      const { report } = run([gun('MissileA', 'attackRange', '400', 'TomahawkGun'), gun('MissileB', 'primaryDamage', '200', 'TomahawkGun')]);
      expect(report.shared).toEqual([]);
      expect(report.cloned).toHaveLength(2);
    });

    it('a weapon an OCL fires is cloned, never patched shared', () => {
      const { overlay, report } = run([gun('Lone', 'primaryDamage', '99', 'OclGun')]);
      expect(index.weapons['zh.OclGun']?.some((u) => u.via === 'other')).toBe(true);
      expect(report.shared).toEqual([]);
      expect(lines(overlay)).toEqual([
        'clone weapons ov.OclGun_MOD_Lone from zh.OclGun',
        'set weapons ov.OclGun_MOD_Lone damage.primary=99',
        'set objects zh.Lone weaponSets[key=].weapons[slot=primary].ref="ov.OclGun_MOD_Lone"',
      ]);
    });

    it('a user holding the weapon in two sets, changed in one: clone, and only that set\'s slot is rewritten', () => {
      const { overlay } = run([gun('TankC', 'primaryDamage', '90')]);
      expect(lines(overlay)).toEqual([
        'clone weapons ov.CrusaderGun_MOD_TankC from zh.CrusaderGun',
        'set weapons ov.CrusaderGun_MOD_TankC damage.primary=90',
        'set objects zh.TankC weaponSets[key=].weapons[slot=primary].ref="ov.CrusaderGun_MOD_TankC"',
      ]);
    });

    it('a PLAYER_UPGRADE context rewrites the slot of the playerUpgrade set', () => {
      const { overlay } = run([gun('TankC', 'primaryDamage', '90', 'CrusaderGun', 'Conditions=PLAYER_UPGRADE')]);
      expect(lines(overlay)).toContain('set objects zh.TankC weaponSets[key=playerUpgrade].weapons[slot=primary].ref="ov.CrusaderGun_MOD_TankC"');
    });

    it('both sets of one user changed alike share the clone: one clone, two ref sets', () => {
      const { overlay, report } = run([
        gun('TankC', 'primaryDamage', '90'), gun('TankC', 'attackRange', '200', 'CrusaderGun', 'Conditions=PLAYER_UPGRADE'),
      ]);
      expect(report.cloned).toEqual(['ov.CrusaderGun_MOD_TankC']);
      expect(lines(overlay).filter((l) => l.startsWith('set objects'))).toEqual([
        'set objects zh.TankC weaponSets[key=].weapons[slot=primary].ref="ov.CrusaderGun_MOD_TankC"',
        'set objects zh.TankC weaponSets[key=playerUpgrade].weapons[slot=primary].ref="ov.CrusaderGun_MOD_TankC"',
      ]);
    });

    it('a weapon the engine\'s rules do not have is reported, not written', () => {
      const { overlay, report } = run([gun('TankA', 'primaryDamage', '90', 'NoSuchGun')]);
      expect(overlay.patches).toEqual([]);
      expect(report.skipped).toEqual([{ objectName: 'TankA', attribute: 'primaryDamage', reason: "weapon zh.NoSuchGun is not in the engine's rules" }]);
    });

    it('an object that does not hold the weapon in the named set is reported, not written', () => {
      const { overlay, report } = run([gun('TankA', 'primaryDamage', '90', 'CrusaderGun', 'Conditions=PLAYER_UPGRADE')]);
      expect(overlay.patches).toEqual([]);
      expect(report.skipped[0]?.reason).toBe('zh.TankA does not hold zh.CrusaderGun in the weapon set Forge names');
    });

    it('delayBetweenShots sets min and max on the clone', () => {
      const { overlay, report } = run([gun('TankB', 'delayBetweenShots', '1200')]);
      expect(lines(overlay)).toContain('set weapons ov.CrusaderGun_MOD_TankB delayBetweenShotsMs.min=1200');
      expect(lines(overlay)).toContain('set weapons ov.CrusaderGun_MOD_TankB delayBetweenShotsMs.max=1200');
      expect(report.mapped).toBe(1);
    });
  });

  describe('locomotors: mirror, then share or clone', () => {
    it('every locomotor at the condition is cloned', () => {
      const { overlay, report } = run([loco('Burton', 'speed', '55')]);
      expect(report.cloned).toEqual(['ov.DualCliff_MOD_Burton', 'ov.DualGround_MOD_Burton']);
      expect(lines(overlay)).toEqual([
        'clone locomotors ov.DualCliff_MOD_Burton from zh.DualCliff',
        'set locomotors ov.DualCliff_MOD_Burton speed=55',
        'clone locomotors ov.DualGround_MOD_Burton from zh.DualGround',
        'set locomotors ov.DualGround_MOD_Burton speed=55',
        'set objects zh.Burton locomotorSets[set=normal].refs=["ov.DualGround_MOD_Burton","ov.DualCliff_MOD_Burton"]',
      ]);
    });

    it('the locomotor list keeps the engine\'s order and names every ref', () => {
      const { overlay } = run([loco('Burton2', 'speed', '55', 'DualCliff')]);
      const refs = overlay.patches.find((p) => p.op === 'set' && p.kind === 'objects');
      expect(refs).toMatchObject({ entry: 'zh.Burton2', path: 'locomotorSets[set=normal].refs', value: ['ov.DualGround_MOD_Burton2', 'ov.DualCliff_MOD_Burton2'] });
    });

    it('a locomotor only this object holds is patched in place', () => {
      const { overlay, report } = run([loco('Hermit', 'speed', '33', 'HermitLoco')]);
      expect(lines(overlay)).toEqual(['set locomotors zh.HermitLoco speed=33']);
      expect(report.shared).toEqual(['zh.HermitLoco']);
    });

    it('a locomotor several objects hold, changed on one, is cloned for that one', () => {
      const { overlay } = run([loco('Lone', 'acceleration', '80', 'SoloLoco')]);
      expect(lines(overlay)).toEqual([
        'clone locomotors ov.SoloLoco_MOD_Lone from zh.SoloLoco',
        'set locomotors ov.SoloLoco_MOD_Lone acceleration=80',
        'set objects zh.Lone locomotorSets[set=normal].refs=["ov.SoloLoco_MOD_Lone"]',
      ]);
    });

    it('a locomotor held in another set too is cloned when only one set is edited', () => {
      const { report } = run([loco('Burton', 'braking', '90', 'DualGround', 'SET_NORMAL_UPGRADED')]);
      // Burton holds DualGround only in normalUpgraded here; DualGround is also in normal, so it cannot be shared
      expect(report.cloned).toContain('ov.DualGround_MOD_Burton');
    });

    it('several attributes of one locomotor land on the same clone', () => {
      const { overlay } = run([loco('Burton', 'speed', '55'), loco('Burton', 'turnRate', '150')]);
      expect(lines(overlay)).toContain('set locomotors ov.DualGround_MOD_Burton speed=55');
      expect(lines(overlay)).toContain('set locomotors ov.DualGround_MOD_Burton turnRateDegPerSec=150');
      expect(lines(overlay).filter((l) => l.startsWith('clone locomotors ov.DualGround'))).toHaveLength(1);
    });

    it('a locomotor the object does not hold in that set is reported', () => {
      const { overlay, report } = run([loco('Hermit', 'speed', '33', 'DualGround')]);
      expect(overlay.patches).toEqual([]);
      expect(report.skipped[0]?.reason).toBe('zh.Hermit does not hold zh.DualGround in its normal locomotor set');
    });
  });

  describe('fields the game derives (profile.unset)', () => {
    const unset = (...pairs: [string, string][]) => pairs.map(([objectName, attribute]) => ({ objectName, attribute }));

    it('a vision edit also sets the shroud range when the INI leaves ShroudClearingRange unset', () => {
      const { overlay, report } = run([ch('Hermit', 'visionRange', 'object', '150')], { unset: unset(['Hermit', 'shroudClearingRange']) });
      expect(lines(overlay)).toEqual(['set objects zh.Hermit vision.range=150', 'set objects zh.Hermit vision.shroudClearRange=150']);
      expect(report.mapped).toBe(1);
      expect(report.skipped).toEqual([]);
    });

    it('a vision edit leaves the shroud range alone when the INI sets it (no unset entry)', () => {
      expect(lines(run([ch('Hermit', 'visionRange', 'object', '150')]).overlay)).toEqual(['set objects zh.Hermit vision.range=150']);
    });

    it('an explicit shroud edit in the profile wins over the derived one', () => {
      const { overlay } = run([ch('Hermit', 'visionRange', 'object', '150'), ch('Hermit', 'shroudClearingRange', 'object', '400')], { unset: unset(['Hermit', 'shroudClearingRange']) });
      expect(lines(overlay)).toEqual(['set objects zh.Hermit vision.range=150', 'set objects zh.Hermit vision.shroudClearRange=400']);
    });

    it('a speed edit also sets the damaged speed when the locomotor leaves SpeedDamaged unset', () => {
      const { overlay } = run([loco('Hermit', 'speed', '33', 'HermitLoco')], { unset: unset(['Hermit', 'speedDamaged']) });
      expect(lines(overlay)).toEqual(['set locomotors zh.HermitLoco speed=33', 'set locomotors zh.HermitLoco speedDamaged=33']);
    });

    it('turn rate and acceleration follow the same way', () => {
      const { overlay } = run([loco('Hermit', 'turnRate', '80', 'HermitLoco'), loco('Hermit', 'acceleration', '45', 'HermitLoco')], { unset: unset(['Hermit', 'turnRateDamaged'], ['Hermit', 'accelerationDamaged']) });
      expect(lines(overlay)).toEqual([
        'set locomotors zh.HermitLoco turnRateDegPerSec=80', 'set locomotors zh.HermitLoco turnRateDamagedDegPerSec=80',
        'set locomotors zh.HermitLoco acceleration=45', 'set locomotors zh.HermitLoco accelerationDamaged=45',
      ]);
    });

    it('a derived row is not a Forge change: it is neither counted nor reported', () => {
      const { report } = run([ch('Hermit', 'visionRange', 'object', '150')], { unset: unset(['Hermit', 'shroudClearingRange']) });
      expect(report).toEqual({ mapped: 1, shared: [], cloned: [], skipped: [] });
    });

    it('an unset entry for something that was not edited changes nothing', () => {
      expect(run([ch('Hermit', 'buildCost', 'object', '90')], { unset: unset(['Hermit', 'shroudClearingRange'], ['Hermit', 'speedDamaged']) }).overlay.patches).toHaveLength(1);
    });
  });

  describe('reporting', () => {
    it('unsupported attributes are reported', () => {
      const { overlay, report } = run([
        ch('TankA', 'neverHeal', 'object', 'Yes'), ch('TankA', 'buildCost', 'object', '700'), ch('TankB', 'volleySize', 'object', '3'),
        ch('TankA', 'speed', 'object', '30'), ch('TankA', 'primaryDamage', 'garbage', '30'),
      ]);
      expect(report.mapped).toBe(1);
      expect(report.skipped).toEqual([
        { objectName: 'TankA', attribute: 'neverHeal', reason: 'no engine field is mapped for neverHeal yet' },
        { objectName: 'TankA', attribute: 'primaryDamage', reason: 'unreadable source context "garbage"' },
        { objectName: 'TankA', attribute: 'speed', reason: 'speed has no engine field in the context "object" (the mapping reads it from a Locomotor block)' },
        { objectName: 'TankB', attribute: 'volleySize', reason: 'no engine field is mapped for volleySize yet' },
      ]);
      expect(lines(overlay)).toEqual(['set objects zh.TankA cost.money=700']);
    });

    it('every change is a patch or a skipped row: nothing disappears', () => {
      const changes = [
        ch('TankA', 'buildCost', 'object', '700'), gun('TankB', 'primaryDamage', '90'), loco('Hermit', 'speed', '33', 'HermitLoco'),
        ch('TankA', 'neverHeal', 'object', 'Yes'), gun('TankA', 'primaryDamage', '90', 'NoSuchGun'), ch('TankA', 'buildTime', 'object', 'slow'),
      ];
      const { report } = run(changes);
      expect(report.mapped + report.skipped.length).toBe(changes.length);
    });

    it('mapped counts a change once even when it becomes two patches', () => {
      expect(run([ch('TankA', 'maxSimultaneousOfType', 'object', '2')]).report.mapped).toBe(1);
    });
  });

  describe('the exported overlay applied with the reference applier', () => {
    it('the gate edit: Crusader cost 700 and Tomahawk range 400 resolve to Forge\'s values, everything else unchanged', () => {
      const { overlay } = run([
        ch('TankA', 'buildCost', 'object', '700'),
        gun('MissileA', 'attackRange', '400', 'TomahawkGun'), gun('MissileB', 'attackRange', '400', 'TomahawkGun'),
      ]);
      const before = resolvedObjects(docs);
      const after = resolvedObjects(appliedRules(docs, [overlay]));
      const changed = [...after.keys()].filter((id) => JSON.stringify(after.get(id)) !== JSON.stringify(before.get(id))).sort();
      expect(changed).toEqual(['zh.MissileA', 'zh.MissileB', 'zh.TankA']);
      expect((after.get('zh.TankA') as { cost: { money: number } }).cost.money).toBe(700);
      expect((after.get('zh.MissileB') as { weaponSets: { weapons: { ref: { range: number } }[] }[] }).weaponSets[0]!.weapons[0]!.ref.range).toBe(400);
    });

    it('a clone leaves the other users of the shared weapon exactly as they were', () => {
      const { overlay } = run([gun('TankB', 'primaryDamage', '90')]);
      const before = resolvedObjects(docs);
      const after = resolvedObjects(appliedRules(docs, [overlay]));
      expect(after.get('zh.TankA')).toEqual(before.get('zh.TankA'));
      expect(after.get('zh.TankC')).toEqual(before.get('zh.TankC'));
      expect(JSON.stringify(after.get('zh.TankB'))).toContain('"primary":90');
    });
  });
});
