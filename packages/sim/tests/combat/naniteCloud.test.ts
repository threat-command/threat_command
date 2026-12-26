// The Nanite Cloud (the Argent superweapon, rules ids still `DroneCloud`; docs/components/drone-cloud.md) on the real 2050 rules. The cloud object (`u2050.DroneCloudSwarm`) lives 20 s (600 ticks)
// and, every 0.5 s while it lives, does 37.5 unresistable damage (75 a second) to every ENEMY object on the ground whose bounding sphere lies within 225 of the cloud's centre, soldiers,
// machines and buildings alike. Hard-coded expected values: Jack 90 hit points, Sabre 240, Assembly Plant 1,500, Command Bunker 2,600; the cloud hovers 60 up, so the measure is 3D (docs/components/drone-cloud.md).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const CLOUD = 'u2050.DroneCloudSwarm';
const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const NEUTRAL_ALLY = 4;
const C = { x: 600, y: 600 };

const players: PlayerSetup[] = [
  { index: ARGENT, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: KILN, relation: 'enemies' }, { with: FRAY, relation: 'allies' }, { with: NEUTRAL_ALLY, relation: 'enemies' }] },
  { index: KILN, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: FRAY, relation: 'enemies' }, { with: NEUTRAL_ALLY, relation: 'enemies' }] },
  { index: FRAY, faction: 'u2050.FactionFray', color: 3, money: 100000, relations: [{ with: NEUTRAL_ALLY, relation: 'enemies' }] },
  { index: NEUTRAL_ALLY, faction: 'u2050.FactionKiln', color: 4, money: 100000 },
];

const world = (edit?: (f: RulesFiles) => void) => u2050World(1, edit, 300, undefined, players);
const hp = (o: { slots: { body?: { health: number } } }): number => o.slots.body!.health;

describe('the Nanite Cloud: 75 damage a second for 20 seconds to enemy soldiers, machines and buildings within 225 on the ground under it', () => {
  it('an enemy Assembly Plant under it is at exactly 1,500 - 750 after 10 s, a soldier dies, a machine is hurt by the same 75 a second whatever its armour', () => {
    const w = world();
    w.make(CLOUD, ARGENT, C.x, C.y);
    const plant = w.make('u2050.AssemblyPlant', KILN, C.x + 40, C.y);
    const sabre = w.make('u2050.Sabre', KILN, C.x, C.y + 40);
    const jack = w.make('u2050.Jack', KILN, C.x - 40, C.y);
    w.run(300);
    // 37.5 every 15 ticks: 20 hits in the first 300 ticks
    expect(hp(plant)).toBeCloseTo(1500 - 750, 9);
    expect(w.world.get(sabre.id)).toBeUndefined(); // 240 hit points: dead after 7 hits (262.5), by tick 90
    expect(w.world.get(jack.id)).toBeUndefined(); // 90 hit points: dead after 3 hits (112.5), by tick 30
    // the soldier is dead before tick 35 (its third hit lands on tick 30)
    const early = world();
    early.make(CLOUD, ARGENT, C.x, C.y);
    const j = early.make('u2050.Jack', KILN, C.x - 40, C.y);
    early.run(34);
    expect(early.world.get(j.id)).toBeUndefined();
  });

  it('is gone at tick 600 after it is made, and the damage stops: a Command Bunker under it ends at exactly 2,600 - 40 x 37.5', () => {
    const w = world();
    const cloud = w.make(CLOUD, ARGENT, C.x, C.y);
    const bunker = w.make('u2050.CommandBunker', KILN, C.x + 40, C.y);
    w.run(599);
    expect(w.world.get(cloud.id)).toBeDefined();
    w.run(2);
    expect(w.world.get(cloud.id)).toBeUndefined();
    const at = hp(bunker);
    expect(at).toBeCloseTo(2600 - 40 * 37.5, 9);
    w.run(300);
    expect(hp(bunker)).toBe(at);
  });

  it('hurts an enemy soldier 215 from the cloud and spares one 240 away (3D radius: the cloud hovers 60 up)', () => {
    const w = world();
    w.make(CLOUD, ARGENT, C.x, C.y);
    const inside = w.make('u2050.Jack', KILN, C.x + 215, C.y);
    const outside = w.make('u2050.Jack', KILN, C.x - 240, C.y);
    w.run(200); // the cloud has risen to its 60 by now
    expect(w.world.get(inside.id) === undefined || hp(inside) < 90).toBe(true);
    expect(hp(outside)).toBe(90);
    w.run(400);
    expect(hp(outside)).toBe(90);
  });

  it('spares its own, allied units and structures, and enemy aircraft in the air', () => {
    const w = world();
    w.make(CLOUD, ARGENT, C.x, C.y);
    const own = w.make('u2050.Sabre', ARGENT, C.x + 20, C.y);
    const ownPlant = w.make('u2050.AssemblyPlant', ARGENT, C.x + 40, C.y + 60);
    const ally = w.make('u2050.Jack', FRAY, C.x - 40, C.y);
    const jet = w.make('u2050.Comet', KILN, C.x, C.y - 40, 60);
    w.run(1);
    const jetBefore = hp(jet);
    w.run(300);
    expect(hp(own)).toBe(240);
    expect(hp(ownPlant)).toBe(1500);
    expect(hp(ally)).toBe(90);
    expect(hp(jet)).toBe(jetBefore);
  });
});
