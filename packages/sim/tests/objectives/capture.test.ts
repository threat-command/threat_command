// O2 of the 2050 objectives build (docs/plans/2050-objectives-build.md, sections 1 and 2, "Capture and recapture"): the four 2050 capture buttons (Warden, Partisan, Stalker, and the Levy's
// claim) take a neutral objective and an enemy-held `capturable` structure, and nothing else that an enemy owns; a prop, a wreck or a supply dock is never a target; and a player who is
// eliminated gives its objectives back to player 0, alive.
//
// The objective itself is the O1 component's job. Until that lands the test uses the smallest stand-in: a structure with the kinds `capturable` and `objective` (the kinds the note gives all
// four structures), built from the Supply Dock row with its dock modules taken out.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { claimsOf } from '../../src/combat/claims';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const OBJ = 'test.Objective';
const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as never;

interface Row { id: string; kinds: string[]; components: { type: string }[] }

/** Adds the stand-in objective to the objects file. */
function withObjective(files: RulesFiles): void {
  const rows = files['objects']?.entries as Row[];
  const dock = rows.find((r) => r.id === 'u2050.SupplyDock') as Row;
  const row = JSON.parse(JSON.stringify(dock)) as Row;
  row.id = OBJ;
  row.kinds = ['structure', 'selectable', 'immobile', 'capturable', 'objective', 'unattackable'];
  row.components = row.components.filter((c) => c.type === 'body.structure' || c.type === 'death.destroy');
  rows.push(row);
}

const world = (seed = 3): U2050World => u2050World(seed, withObjective);

const rejects = (w: U2050World): string[] => w.events.filter((e) => e.type === 'commandRejected').map((e) => (e as unknown as { reason: string }).reason);
const button = (w: U2050World, o: SimObject, power: string): CommandDef => powerButton(w.world, o, power) as CommandDef;
const verdict = (w: U2050World, o: SimObject, power: string, target: SimObject): string | null => powerTargetVerdict(w.world, o.owner, button(w, o, power), { obj: target.id }, o);
const press = (w: U2050World, o: SimObject, power: string, target: SimObject): void => {
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power, target: target.id } as never);
  w.run(1);
};

const BUTTONS: [string, string][] = [
  ['u2050.Warden', 'u2050.Ability_WardenCapture'],
  ['u2050.Partisan', 'u2050.Ability_PartisanCapture'],
  ['u2050.Stalker', 'u2050.Ability_StalkerCapture'],
];

describe('what an infantry capture button takes', () => {
  it.each(BUTTONS)('%s: a neutral objective and an enemy-held objective; not a prop, a wreck, a supply dock, an own, an allied or an ordinary enemy structure', (unit, power) => {
    const w = world();
    const u = w.make(unit, ARGENT, 700, 800);
    const neutral = w.make(OBJ, 0, 800, 800);
    const held = w.make(OBJ, KILN, 800, 900);
    const own = w.make(OBJ, ARGENT, 800, 1000);
    expect(verdict(w, u, power, neutral)).toBeNull();
    expect(verdict(w, u, power, held)).toBeNull();
    expect(verdict(w, u, power, own)).toBe('invalidTarget');
    for (const t of ['u2050.prop.Barn', 'u2050.Wreck', 'u2050.SupplyDock']) expect(verdict(w, u, power, w.make(t, 0, 900, 800)), `neutral ${t}`).toBe('invalidTarget');
    for (const t of ['u2050.Depot', 'u2050.Foundry']) expect(verdict(w, u, power, w.make(t, KILN, 900, 900)), `enemy ${t}`).toBe('invalidTarget');
  });

  it('the Depot of an unallied, unhostile third player is still a target (scenarios/u2050/capture/neutral-by-infantry.json), and a wall of an enemy is not', () => {
    const w = u2050World(3, withObjective, 300, undefined, [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
      { index: 3, faction: 'u2050.FactionFray', color: 3, money: 0 },
    ]);
    const u = w.make('u2050.Warden', ARGENT, 700, 800);
    expect(verdict(w, u, 'u2050.Ability_WardenCapture', w.make('u2050.Depot', FRAY, 900, 1000))).toBeNull();
    expect(verdict(w, u, 'u2050.Ability_WardenCapture', w.make('u2050.Depot', KILN, 900, 1100))).toBe('invalidTarget');
  });

  it('an ally\'s objective is not a target', () => {
    const w = u2050World(3, withObjective, 300, undefined, [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'allies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: 1, relation: 'allies' }] },
    ]);
    const u = w.make('u2050.Warden', ARGENT, 700, 800);
    expect(w.world.relationship(ARGENT, KILN)).toBe('allies');
    expect(verdict(w, u, 'u2050.Ability_WardenCapture', w.make(OBJ, KILN, 800, 800))).toBe('invalidTarget');
  });
});

describe('the order', () => {
  it('a Warden ordered at a neutral prop or a supply dock is refused and nothing changes hands', () => {
    const w = world();
    const warden = w.make('u2050.Warden', ARGENT, 700, 800);
    const barn = w.make('u2050.prop.Barn', 0, 800, 800);
    const dock = w.make('u2050.SupplyDock', 0, 700, 900);
    w.run(200);
    press(w, warden, 'u2050.Ability_WardenCapture', barn);
    press(w, warden, 'u2050.Ability_WardenCapture', dock);
    expect(rejects(w)).toEqual(['invalidTarget', 'invalidTarget']);
    w.run(600);
    expect(barn.owner).toBe(0);
    expect(dock.owner).toBe(0);
  });

  it('a Warden takes a neutral objective, and another player\'s Warden takes it back', () => {
    const w = world();
    const mine = w.make('u2050.Warden', ARGENT, 700, 800);
    const theirs = w.make('u2050.Warden', KILN, 900, 800);
    const obj = w.make(OBJ, 0, 800, 800);
    w.run(200);
    press(w, mine, 'u2050.Ability_WardenCapture', obj);
    expect(w.until(() => obj.owner === ARGENT, 600)).toBe(true);
    w.world.kill(mine.id, KILL); // the two Wardens would shoot one another
    press(w, theirs, 'u2050.Ability_WardenCapture', obj);
    expect(w.until(() => obj.owner === KILN, 600)).toBe(true);
    expect(rejects(w)).toEqual([]);
    expect(w.events.filter((e) => e.type === 'ownerChanged').map((e) => (e as unknown as { from: number; to: number; reason: string }))).toMatchObject([
      { from: 0, to: ARGENT, reason: 'capture' },
      { from: ARGENT, to: KILN, reason: 'capture' },
    ]);
  });

  it('a Warden ordered at an ordinary enemy structure is refused', () => {
    const w = world();
    const warden = w.make('u2050.Warden', ARGENT, 700, 800);
    const depot = w.make('u2050.Depot', KILN, 800, 800);
    w.run(200);
    press(w, warden, 'u2050.Ability_WardenCapture', depot);
    expect(rejects(w)).toEqual(['invalidTarget']);
    w.run(600);
    expect(depot.owner).toBe(KILN);
  });
});

describe('the Levy\'s claim', () => {
  const CLAIM = 'u2050.Ability_LevyCapture';

  it('takes a neutral or an enemy-held objective; refuses a prop, a supply dock, a wreck and an ordinary enemy structure', () => {
    const w = world();
    const levy = w.make('u2050.Levy', KILN, 700, 800);
    expect(verdict(w, levy, CLAIM, w.make(OBJ, 0, 800, 800))).toBeNull();
    expect(verdict(w, levy, CLAIM, w.make(OBJ, ARGENT, 800, 900))).toBeNull();
    expect(verdict(w, levy, CLAIM, w.make(OBJ, KILN, 800, 1000))).toBe('invalidTarget');
    for (const t of ['u2050.prop.Barn', 'u2050.Wreck', 'u2050.SupplyDock']) expect(verdict(w, levy, CLAIM, w.make(t, 0, 900, 800)), `neutral ${t}`).toBe('invalidTarget');
    for (const t of ['u2050.Depot', 'u2050.Foundry']) expect(verdict(w, levy, CLAIM, w.make(t, ARGENT, 900, 900)), `enemy ${t}`).toBe('invalidTarget');
  });

  it('a Levy beside an enemy-held objective holds it for 30 s and it changes hands (capture)', () => {
    const w = world();
    const obj = w.make(OBJ, ARGENT, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 770, 800);
    w.run(195);
    press(w, levy, CLAIM, obj);
    expect(rejects(w)).toEqual([]);
    expect(claimsOf(w.world)?.of(obj.id)?.player).toBe(KILN);
    w.run(300);
    expect(obj.owner).toBe(ARGENT);
    w.run(1000);
    expect(obj.owner).toBe(KILN);
    expect(claimsOf(w.world)?.size).toBe(0);
  });

  it('the holder\'s infantry beside it stops the clock; once it is gone the claim runs', () => {
    const w = world();
    const obj = w.make(OBJ, ARGENT, 800, 800);
    const levy = w.make('u2050.Levy', KILN, 770, 800);
    const guard = w.make('u2050.Cipher', ARGENT, 850, 800); // unarmed, so the Levy lives
    w.run(195);
    press(w, levy, CLAIM, obj);
    w.run(240);
    expect(claimsOf(w.world)?.of(obj.id)?.arrived).toBe(true);
    expect(claimsOf(w.world)?.of(obj.id)?.progress).toBe(0);
    w.world.kill(guard.id, KILL);
    w.run(60);
    expect(claimsOf(w.world)?.of(obj.id)?.progress).toBeGreaterThan(0);
  });
});

describe('elimination', () => {
  it('a defeated player\'s objectives go back to player 0, alive and not killed; its other structures are killed', () => {
    const w = world();
    const depot = w.make('u2050.Depot', ARGENT, 400, 400);
    w.make('u2050.Depot', KILN, 2400, 2400);
    const held = w.make(OBJ, ARGENT, 800, 800);
    const foundry = w.make('u2050.Foundry', ARGENT, 500, 500);
    const other = w.make(OBJ, KILN, 1600, 1600);
    w.run(5);
    expect(w.world.victory.isDefeated(ARGENT)).toBe(false);
    w.world.kill(depot.id, KILL);
    w.world.kill(foundry.id, KILL);
    w.run(5);
    expect(w.world.victory.isDefeated(ARGENT)).toBe(true);
    expect(held.owner).toBe(0);
    expect(hasStatus(held.status, 'destroyed') || hasStatus(held.status, 'dying')).toBe(false);
    expect(w.world.get(held.id)).toBe(held);
    expect(w.events.filter((e) => e.type === 'ownerChanged' && (e as unknown as { id: number }).id === held.id)).toMatchObject([{ from: ARGENT, to: 0, reason: 'revert' }]);
    expect(other.owner).toBe(KILN);
  });

  it('an objective held by a player who is still in the game stays put', () => {
    const w = world();
    w.make('u2050.Depot', ARGENT, 400, 400);
    w.make('u2050.Depot', KILN, 2400, 2400);
    const held = w.make(OBJ, ARGENT, 800, 800);
    w.run(60);
    expect(held.owner).toBe(ARGENT);
  });
});
