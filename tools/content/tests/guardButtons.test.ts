// Guard and Guard Area on the 2050 military units (solar.io, 2026-10-25): the rule that picks the units (lib/guard.ts), what it picks on the generated ruleset, and the command sets it builds.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, entriesOf, objectOf, toolchain } from './helpers';
import { GUARD_AREA_SLOT, GUARD_SLOT, addGuardButtons, isBareAttacker, isMilitaryUnit } from '../lib/guard';

type Any = Record<string, any>;
const unit = (over: Any = {}): Any => ({
  id: 'x.U', kinds: ['selectable', 'score', 'vehicle', 'canAttack'], locomotorSets: [{ refs: ['x.L'] }], weaponSets: [{ weapons: [{ slot: 'primary', ref: 'x.W' }] }], commandSet: null, ...over,
});

describe('the rule: a selectable, mobile object that carries a weapon, and is not a builder, a gatherer or a structure', () => {
  it('takes a tank, a soldier and an aircraft', () => {
    expect(isMilitaryUnit(unit())).toBe(true);
    expect(isMilitaryUnit(unit({ kinds: ['selectable', 'infantry', 'canAttack'] }))).toBe(true);
    expect(isMilitaryUnit(unit({ kinds: ['selectable', 'vehicle', 'aircraft', 'canAttack'] }))).toBe(true);
  });

  it.each([
    ['a dozer with a weapon (the Mason)', { kinds: ['selectable', 'vehicle', 'dozer', 'canAttack'] }],
    ['a harvester with a weapon', { kinds: ['selectable', 'vehicle', 'harvester'] }],
    ['a structure with a weapon (a turret)', { kinds: ['selectable', 'structure', 'canAttack'] }],
    ['an immobile object with a weapon', { kinds: ['selectable', 'immobile', 'canAttack'] }],
    ['an object the player cannot select (a missile, a mine)', { kinds: ['projectile'] }],
    ['a unit with no weapon (a medic truck)', { weaponSets: [] }],
    ['a unit whose weapon sets are all empty', { weaponSets: [{ weapons: [] }] }],
    ['an object with no locomotor', { locomotorSets: [] }],
  ])('refuses %s', (_what, over) => {
    expect(isMilitaryUnit(unit(over))).toBe(false);
  });
});

describe('addGuardButtons', () => {
  const wiring = { guard: 'x.Cmd_Guard', guardArea: 'x.Cmd_GuardArea', ns: 'x' };

  it('extends a set only military units use, copies a set shared with an unarmed object, and gives a unit with no set the shared one', () => {
    const objects = [
      unit({ id: 'x.Own', commandSet: 'x.Set_Own' }),
      unit({ id: 'x.Shared1', commandSet: 'x.Set_Shared' }),
      unit({ id: 'x.Shared2', kinds: ['selectable', 'vehicle', 'transport'], weaponSets: [], commandSet: 'x.Set_Shared' }),
      unit({ id: 'x.Bare' }),
      unit({ id: 'x.Builder', kinds: ['selectable', 'vehicle', 'dozer'], commandSet: 'x.Set_Builder' }),
    ];
    const sets: Any[] = [
      { id: 'x.Set_Own', slots: [{ slot: 1, command: 'x.Cmd_A' }] },
      { id: 'x.Set_Shared', slots: [{ slot: 1, command: 'x.Cmd_Evacuate' }] },
      { id: 'x.Set_Builder', slots: [{ slot: 1, command: 'x.Cmd_Build' }] },
    ];
    const wired = addGuardButtons(objects, sets, wiring);
    expect(wired).toEqual(['x.Bare', 'x.Own', 'x.Shared1']);
    const slots = (id: string): string[] => (sets.find((s) => s['id'] === id) as Any)['slots'].map((s: Any) => `${s['slot']}:${s['command']}`);
    expect(slots('x.Set_Own')).toEqual(['1:x.Cmd_A', `${GUARD_SLOT}:x.Cmd_Guard`, `${GUARD_AREA_SLOT}:x.Cmd_GuardArea`]);
    expect(slots('x.Set_Shared')).toEqual(['1:x.Cmd_Evacuate']); // the unarmed object's set is untouched
    expect(slots('x.Set_SharedArmed')).toEqual(['1:x.Cmd_Evacuate', `${GUARD_SLOT}:x.Cmd_Guard`, `${GUARD_AREA_SLOT}:x.Cmd_GuardArea`]);
    expect(slots('x.Set_Military')).toEqual([`${GUARD_SLOT}:x.Cmd_Guard`, `${GUARD_AREA_SLOT}:x.Cmd_GuardArea`]);
    expect(slots('x.Set_Builder')).toEqual(['1:x.Cmd_Build']); // a builder gets nothing
    expect(objects.map((o) => o['commandSet'])).toEqual(['x.Set_Own', 'x.Set_SharedArmed', 'x.Set_Shared', 'x.Set_Military', 'x.Set_Builder']);
  });

  it('a canAttack object with no weapon and no command set is a bare attacker; one with a set of its own is not', () => {
    expect(isBareAttacker(unit({ weaponSets: [] }))).toBe(true);
    expect(isBareAttacker(unit({ weaponSets: [], commandSet: 'x.Set_Latch' }))).toBe(false);
    expect(isBareAttacker(unit())).toBe(false); // armed: the military rule has it
    expect(isBareAttacker(unit({ weaponSets: [], kinds: ['selectable', 'vehicle'] }))).toBe(false);
  });

  it('refuses a set whose last two slots are already taken', () => {
    expect(() => addGuardButtons([unit({ commandSet: 'x.Set_Full' })], [{ id: 'x.Set_Full', slots: [{ slot: GUARD_SLOT, command: 'x.Cmd_Other' }] }], wiring)).toThrow(/slot 13/);
  });
});

describe('on the generated 2050 ruleset', () => {
  const built = (): ReturnType<typeof toolchain>['built'] => toolchain().built;
  const sets = (): Map<string, Any> => new Map(entriesOf(built(), 'commandSets').map((s) => [s['id'] as string, s as Any]));
  const commandsOf = (id: string): string[] => {
    const set = sets().get(objectOf(built(), id)['commandSet'] ?? '');
    return set === undefined ? [] : set['slots'].map((s: Any) => s['command']);
  };

  it('every selectable armed mobile unit has both buttons, and nothing else does', () => {
    const all = entriesOf(built(), 'objects') as Any[];
    const has = (o: Any): boolean => { const c = commandsOf(o['id']); return c.includes('u2050.Cmd_Guard') && c.includes('u2050.Cmd_GuardArea'); };
    const withButtons = all.filter(has).map((o) => o['id'] as string);
    expect(withButtons.length).toBeGreaterThan(40); // not vacuous: the 2050 factions field about 55 armed units
    for (const o of all) expect(has(o), o['id']).toBe(isMilitaryUnit(o) || ['u2050.Hush', 'u2050.Static', 'u2050.Canopy'].includes(o['id']));
  });

  it('the named cases: armour, infantry, aircraft and the combat drones have them; builders, gatherers, structures and the unarmed support units do not', () => {
    for (const n of ['Sabre', 'Anvil', 'Warden', 'Vesper', 'Mantis', 'Shrike', 'Comet', 'SwarmDrone', 'Hush', 'Static']) expect(commandsOf(`u2050.${n}`), n).toEqual(expect.arrayContaining(['u2050.Cmd_Guard', 'u2050.Cmd_GuardArea']));
    for (const n of ['Mason', 'Rigger', 'Ferry', 'Hauler', 'Tinker', 'Mender', 'Snoop', 'Hive', 'Ark', 'Kite', 'Bandit']) expect(commandsOf(`u2050.${n}`), n).not.toContain('u2050.Cmd_GuardArea'); // the Kite has no weapon after the Zero Hour strip (FI-1), nor has the Bandit (FI-6c-1)
    for (const o of entriesOf(built(), 'objects') as Any[]) if (o['kinds'].includes('structure')) expect(commandsOf(o['id']), o['id']).not.toContain('u2050.Cmd_GuardArea');
  });

  it('the Static and the Canopy (kinded canAttack, no weapon) take the shared military set, so their bar is not empty; the Hush keeps its own set for its pulse, with Guard beside it; the Tick and an unarmed transport keep their own bars', () => {
    for (const n of ['Static', 'Canopy']) expect(objectOf(built(), `u2050.${n}`)['commandSet'], n).toBe('u2050.Set_Military');
    expect(commandsOf('u2050.Hush')).toEqual(['u2050.Cmd_HushPulse', 'u2050.Cmd_Guard', 'u2050.Cmd_GuardArea']); // the Canopy (generals U2) carries a dome, not a gun, and stands guard over a spot the same way
    expect(commandsOf('u2050.Bandit')).toEqual(['u2050.Cmd_Evacuate']);
    expect(commandsOf('u2050.Tick')).not.toContain('u2050.Cmd_Guard');
  });

  it('the commands: Guard is the ruleset action "guard", Guard Area is "guardZone"; both in the last two slots of the bar', () => {
    const cmds = new Map((entriesOf(built(), 'commands') as Any[]).map((c) => [c['id'], c]));
    expect(cmds.get('u2050.Cmd_Guard')?.['action']).toBe('guard');
    expect(cmds.get('u2050.Cmd_GuardArea')?.['action']).toBe('guardZone');
    const sabre = sets().get('u2050.Set_Military') as Any; // the Sabre's set: the escort-drone buttons are cut (FI-1), so the shared military set
    expect(sabre['slots'].slice(-2)).toEqual([{ slot: 13, command: 'u2050.Cmd_Guard' }, { slot: 14, command: 'u2050.Cmd_GuardArea' }]);
  });

  it('their labels and tooltips are in the strings', () => {
    const doc = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as { strings: { key: string; value: string }[] }; // committed.test.ts pins it to the build
    const value = (k: string): string | undefined => doc.strings.find((x) => x.key === k)?.value;
    expect(value('u2050.cmd_guard.label')).toBe('Guard');
    expect(value('u2050.cmd_guardarea.label')).toBe('Guard area');
    expect(value('u2050.cmd_guardarea.tip')).toMatch(/Drag out a circle/);
  });
});
