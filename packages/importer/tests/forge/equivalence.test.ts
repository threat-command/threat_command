// forge.equivalence: Forge-style edits exported as an overlay and applied (reference applier) give EXACTLY what the same edits give
// when written as INI the way Forge's `.big` export writes them and imported by the engine's rules import (plan AC5.3, synthetic
// fixture; the real-data version is tests/realdata/forge.real.test.ts). Compared per object after following every weapon, armour
// and locomotor reference, so clone ids do not matter, only what each object ends up with.
import { beforeAll, describe, expect, it } from 'vitest';
import type { RulesDocs } from '@threat-command/packs';
import { forgeProfileToOverlay, referenceIndexFromRuleset } from '../../src/forge';
import type { ForgeChange, ReferenceIndex } from '../../src/forge';
import { rulesDocsFromArchive } from '../../src/forge/references';
import { FIXTURE_FILES, fixtureArchive } from './fixture';
import { forgeBigFiles, unsetAttributes, withDerived } from './iniOracle';
import { appliedRules, resolvedObjects } from './resolve';

let base: RulesDocs;
let index: ReferenceIndex;
beforeAll(async () => {
  base = await rulesDocsFromArchive(fixtureArchive());
  index = referenceIndexFromRuleset(base);
});

const ch = (objectName: string, attribute: string, context: string, value: string): ForgeChange => ({
  objectName, attribute, iniKey: attribute, context, value, defaultValue: null,
});
const gun = (o: string, attribute: string, value: string, weapon = 'CrusaderGun', cond = 'None'): ForgeChange => ch(o, attribute, `weapon:${weapon}:PRIMARY:Conditions=${cond}`, value);
const loco = (o: string, attribute: string, value: string, name = 'DualGround', set = 'SET_NORMAL'): ForgeChange => ch(o, attribute, `locomotor:${name}:${set}`, value);

async function viaOverlay(changes: ForgeChange[]): Promise<Map<string, unknown>> {
  const unset = unsetAttributes(FIXTURE_FILES, changes);
  const { overlay } = forgeProfileToOverlay({ id: 'p', name: 'eq', changes, unset, exportedAt: '2026-10-19T00:00:00Z' }, index);
  return resolvedObjects(appliedRules(base, [overlay]));
}
async function viaIni(changes: ForgeChange[]): Promise<Map<string, unknown>> {
  const files = forgeBigFiles(FIXTURE_FILES, withDerived(changes, unsetAttributes(FIXTURE_FILES, changes)));
  return resolvedObjects(await rulesDocsFromArchive(fixtureArchive(files)));
}
function diff(a: Map<string, unknown>, b: Map<string, unknown>): string[] {
  const out: string[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) if (JSON.stringify(a.get(id)) !== JSON.stringify(b.get(id))) out.push(id);
  return out.sort();
}
const changedFromBase = (r: Map<string, unknown>): string[] => diff(r, resolvedObjects(base));

const SCENARIOS: Record<string, ForgeChange[]> = {
  'gate: cost on one tank, range on every Tomahawk user': [
    ch('TankA', 'buildCost', 'object', '675'), gun('MissileA', 'attackRange', '402.5', 'TomahawkGun'), gun('MissileB', 'attackRange', '402.5', 'TomahawkGun'),
  ],
  'one of three users of a shared gun': [gun('TankB', 'primaryDamage', '90'), gun('TankB', 'attackRange', '210'), gun('TankB', 'delayBetweenShots', '1400')],
  'two of three users, different values': [gun('TankA', 'primaryDamage', '70'), gun('TankB', 'primaryDamage', '80')],
  'every user of the Tomahawk, different attributes': [gun('MissileA', 'clipSize', '3', 'TomahawkGun'), gun('MissileB', 'clipReloadTime', '5000', 'TomahawkGun')],
  'a weapon an object creation list also fires': [gun('Lone', 'primaryDamage', '55', 'OclGun'), gun('Lone', 'attackRange', '120', 'OclGun')],
  'a gun held in two sets, only the upgraded set edited': [gun('TankC', 'primaryDamage', '120', 'CrusaderGun', 'PLAYER_UPGRADE')],
  'a gun held in two sets, both edited': [gun('TankC', 'primaryDamage', '95'), gun('TankC', 'attackRange', '190', 'CrusaderGun', 'PLAYER_UPGRADE')],
  'damage type and weapon speed': [gun('TankA', 'damageType', 'FLAME'), gun('TankA', 'weaponSpeed', '250')],
  'object-level cost, time, vision, shroud, transport and crush': [
    ch('TankA', 'buildTime', 'object', '8.5'), ch('TankA', 'visionRange', 'object', '175'), ch('TankA', 'shroudClearingRange', 'object', '260'),
    ch('TankB', 'transportSlotCount', 'object', '5'), ch('TankB', 'crushableLevel', 'object', '2'), ch('Burton', 'buildCost', 'object', '450'),
  ],
  'body health on one tank': [ch('TankA', 'maxHealth', 'body:ActiveBody:ModuleTag_02', '640'), ch('TankA', 'initialHealth', 'body:ActiveBody:ModuleTag_02', '320')],
  'a two-locomotor unit': [loco('Burton', 'speed', '55'), loco('Burton', 'turnRate', '140'), loco('Burton', 'acceleration', '90')],
  'a locomotor only one object holds': [loco('Hermit', 'speed', '33', 'HermitLoco'), loco('Hermit', 'braking', '50', 'HermitLoco')],
  'a locomotor several objects hold': [loco('Lone', 'speed', '44', 'SoloLoco'), loco('Lone', 'speedDamaged', '30', 'SoloLoco')],
  'the upgraded locomotor set': [loco('Burton', 'speed', '48', 'DualGround', 'SET_NORMAL_UPGRADED')],
};

describe('forge.equivalence', () => {
  it.each(Object.entries(SCENARIOS))('%s', async (_name, changes) => {
    const a = await viaOverlay(changes);
    const b = await viaIni(changes);
    expect(diff(a, b), 'objects whose effective data differs between the overlay and the INI').toEqual([]);
    expect(changedFromBase(a).length, 'the scenario must change something').toBeGreaterThan(0);
  });

  it('only the edited objects differ from the base', async () => {
    const changes = SCENARIOS['one of three users of a shared gun']!;
    expect(changedFromBase(await viaOverlay(changes))).toEqual(['zh.TankB']);
    expect(changedFromBase(await viaIni(changes))).toEqual(['zh.TankB']);
  });

  it('one big profile with every kind of edit at once', async () => {
    const changes = Object.values(SCENARIOS).flat().filter((c) => !(c.objectName === 'TankC' && c.attribute === 'primaryDamage' && c.context.endsWith('None')));
    const a = await viaOverlay(changes);
    const b = await viaIni(changes);
    expect(diff(a, b)).toEqual([]);
    expect(changedFromBase(a).length).toBeGreaterThanOrEqual(8);
  });

  it('the oracle can fail: an edit applied to the wrong value is found', async () => {
    const changes = [gun('TankB', 'primaryDamage', '90')];
    const a = await viaOverlay(changes);
    const b = await viaIni([gun('TankB', 'primaryDamage', '91')]);
    expect(diff(a, b)).toEqual(['zh.TankB']);
  });
});
