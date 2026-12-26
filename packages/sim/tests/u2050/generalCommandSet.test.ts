// 2050 generals, slice S4 (docs/plans/2050-generals-build.md amendment 5): a command-set swap that a general's upgrade triggers follows the structure's owner when it is captured, and a swap that no
// general triggers (every one of Zero Hour's) is left exactly as the upgrade mux leaves it. Hand-built content on the committed 2050 rules (a test general `test.Upgrade_General` on Argent, a Foundry
// swap it triggers, and a Depot swap a plain player upgrade triggers); the expected sets are written out.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const GEN = 'test.Upgrade_General';
const PLAIN = 'test.Upgrade_Plain';
type Entry = Record<string, unknown> & { id: string; components?: Record<string, unknown>[]; slots?: unknown[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

function edit(files: RulesFiles, generalListed = true): void {
  for (const id of [GEN, PLAIN]) entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [] });
  const sets = entries(files, 'commandSets');
  for (const [base, swap] of [['u2050.Set_Foundry', 'u2050.Set_Foundry_Test'], ['u2050.Set_Depot', 'u2050.Set_Depot_Test']] as const) {
    const from = sets.find((s) => s.id === base)!;
    sets.push({ id: swap, slots: (from.slots as unknown[]).slice(0, 2), unmapped: [] });
  }
  const module = (key: string, trigger: string, commandSet: string): Record<string, unknown> => ({ key, type: 'upgrade.commandSet', config: { triggeredBy: [trigger], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, commandSet, commandSetAlt: null, triggerAlt: null } });
  entries(files, 'objects').find((o) => o.id === 'u2050.Foundry')!.components!.push(module('general.test.commandSet', GEN, 'u2050.Set_Foundry_Test'));
  entries(files, 'objects').find((o) => o.id === 'u2050.Depot')!.components!.push(module('plain.test.commandSet', PLAIN, 'u2050.Set_Depot_Test'));
  if (generalListed) entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!['generals'] = [{ id: 'test', label: 'Test', upgrade: GEN, purchaseScienceSets: [] }];
}

/** Player 1 (Argent) owns the general and the plain upgrade; player 2 (Kiln) owns neither. */
function scene(generalListed = true): U2050World {
  const w = u2050World(1, (files) => edit(files, generalListed));
  w.world.services.economy.addPlayerUpgrade(1, GEN);
  w.world.services.economy.addPlayerUpgrade(1, PLAIN);
  return w;
}

describe('a swap a general triggers follows the owner of a captured structure', () => {
  it('the general\'s owner has the swap; captured by a player without the general it goes back to the template\'s set, and back again when recaptured', () => {
    const w = scene();
    const foundry = w.make('u2050.Foundry', 1, 300, 300);
    expect(foundry.commandSet).toBe('u2050.Set_Foundry_Test');
    expect(w.world.changeOwner(foundry, 2, 'capture')).toBe(true);
    expect(foundry.commandSet).toBe('u2050.Set_Foundry');
    expect(w.world.changeOwner(foundry, 1, 'capture')).toBe(true);
    expect(foundry.commandSet).toBe('u2050.Set_Foundry_Test');
  });

  it('a structure the general\'s owner captures takes the swap although the mux never fired it for that owner', () => {
    const w = scene();
    const foundry = w.make('u2050.Foundry', 2, 300, 300);
    expect(foundry.commandSet).toBe('u2050.Set_Foundry');
    w.world.changeOwner(foundry, 1, 'capture');
    expect(foundry.commandSet).toBe('u2050.Set_Foundry_Test');
  });

  it('a swap no general triggers is left alone by a capture (the Zero Hour behaviour): it stays where the mux put it', () => {
    const w = scene();
    const depot = w.make('u2050.Depot', 1, 300, 300);
    expect(depot.commandSet).toBe('u2050.Set_Depot_Test');
    w.world.changeOwner(depot, 2, 'capture');
    expect(depot.commandSet, 'the previous owner\'s plain upgrade swap is kept').toBe('u2050.Set_Depot_Test');
    const other = w.make('u2050.Depot', 2, 600, 300);
    w.world.changeOwner(other, 1, 'capture');
    expect(other.commandSet, 'and a swap is not given to a new owner who holds the plain upgrade').toBe('u2050.Set_Depot');
  });

  it('with no general listed on any faction (a ruleset like Zero Hour\'s) even the Foundry swap is left alone', () => {
    const w = scene(false);
    const foundry = w.make('u2050.Foundry', 1, 300, 300);
    expect(foundry.commandSet).toBe('u2050.Set_Foundry_Test');
    w.world.changeOwner(foundry, 2, 'capture');
    expect(foundry.commandSet).toBe('u2050.Set_Foundry_Test');
  });
});
