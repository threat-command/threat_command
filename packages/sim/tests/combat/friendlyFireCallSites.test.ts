// Friendly fire off, the damage paths that carry a shooter's player but neither a weapon id nor a `laidBy` (the rule blocks "shots": a weapon id or `laidBy`, combat/friendlyFire.ts). Every call of
// `attemptDamage` / `world.damage` in packages/sim/src was read (the table is in docs/components/friendly-fire.md). The ones a 2050 object can reach and a friend can be the victim of are brought
// under the rule and tested here; the ones no 2050 object can reach are pinned as unreachable, so a pack that adds the component fails this file until the path is looked at.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const ALLY = 2;
const FOE = 3;

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionFray', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionKiln', color: 3, money: 100000 },
];
const world = (switchOff: boolean): U2050World =>
  u2050World(1, (f: RulesFiles) => {
    for (const p of f.specialPowers!.entries as { reloadMs: number; requiredScience: string | null }[]) { p.reloadMs = 0; p.requiredScience = null; }
    if (!switchOff) delete (f.gameData!.entries[0] as { friendlyFire?: boolean }).friendlyFire;
  }, 400, undefined, PLAYERS);
const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;

describe('Contagion: an infected machine that changes hands keeps the virus, and the virus does not hurt its new side', () => {
  // The seed infects the enemy's machines once; the infection then ticks 20 a second on whatever it holds. A Hauler of the Kiln is infected, then comes over to the Fray (a capture, an Override or a
  // hack all end in `changeOwner`): the ticks still name the seed's owner as the source, and the unit is now the owner's own.
  const scene = (switchOff: boolean) => {
    const g = world(switchOff);
    const hail = g.make('u2050.Hailstorm', ME, 300, 300);
    const hauler = g.world.create('u2050.Hauler', FOE, { x: 1200, y: 800, z: 0 }, 0);
    g.world.enqueue({ type: 'specialPower', player: ME, objects: [hail.id], power: 'u2050.Power_Contagion', pos: { x: 1200, y: 800 } } as never);
    g.run(70);
    const infected = hp(g, hauler);
    g.world.changeOwner(hauler, ME, 'capture');
    g.run(1);
    const atTurn = hp(g, hauler);
    g.run(300);
    return { g, hauler, infected, atTurn, after: hp(g, hauler) };
  };

  it('the virus was working on the enemy Hauler before it changed hands (the scene is not standing still)', () => {
    const s = scene(true);
    expect(s.infected).toBeLessThan(240);
    expect(s.hauler.owner).toBe(ME);
  });

  it('with the switch off the Hauler, now the owner\'s, takes nothing more', () => {
    const s = scene(true);
    expect(s.after).toBe(s.atTurn);
  });

  it('with the switch absent the same Hauler keeps burning down, as before', () => {
    const s = scene(false);
    expect(s.after).toBeLessThan(s.atTurn);
  });
});

describe('the paths no 2050 object can reach are pinned as unreachable', () => {
  const objects = (loadU2050Files().objects?.entries ?? []) as { id: string; kinds: string[]; components: { type: string; config: Record<string, unknown> }[] }[];
  const types = new Set(objects.flatMap((o) => o.components.map((c) => c.type)));

  // component type of the call site : the file and line of the call it guards
  const UNREACHABLE: Record<string, string> = {
    'infiltrate.commandCenter': 'infiltrate/sabotage.ts', 'infiltrate.fakeBuilding': 'infiltrate/sabotage.ts', 'infiltrate.internetCenter': 'infiltrate/sabotage.ts',
    'infiltrate.militaryFactory': 'infiltrate/sabotage.ts', 'infiltrate.powerPlant': 'infiltrate/sabotage.ts',
    'container.parachute': 'payload/parachute.ts (falling)', bunkerBuster: 'payload/smartBomb.ts', smartBombTargetHoming: 'payload/smartBomb.ts',
    bridge: 'bridge/index.ts', bridgeScaffold: 'bridge/index.ts', bridgeTower: 'bridge/index.ts', 'ai.railroad': 'train/index.ts', minefield: 'mines/index.ts', mineDetonated: 'mines/index.ts',
    particleUplinkCannon: 'superweapon/particleUplink.ts', neutronBlast: 'superweapon/neutron.ts', neutronMissile: 'superweapon/neutron.ts', 'death.spawn': 'ocl/deathSpawn.ts', emp: 'power/effects/emp.ts',
  };

  it('no 2050 object carries a component of the Zero Hour-only paths (sabotage, parachute fall, smart bombs, bridges, trains, mines, the Zero Hour superweapons, death spawn, EMP)', () => {
    expect(Object.keys(UNREACHABLE).filter((t) => types.has(t))).toEqual([]);
  });

  it('no projectile of the pack kills garrisoned occupants on a hit (`garrisonHitKill` count is 0 everywhere), so combat/projectileCollide.ts `killGarrisoned` is not reached', () => {
    const counts = objects.flatMap((o) => o.components.map((c) => (c.config['garrisonHitKill'] as { count?: number } | null | undefined)?.count ?? 0));
    expect(counts.filter((n) => n > 0)).toEqual([]);
  });
});
