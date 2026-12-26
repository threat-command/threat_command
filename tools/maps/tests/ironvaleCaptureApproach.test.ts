// The neutral war factory on the committed Ironvale, taken from the outer starts by one ordinary Warden capture order
// (docs/components/special-ability.md, docs/components/objective.md). The stock approach aims at a point on the line from
// the factory through the capturer; from starts 1 and 6 that point is inside the bay wall, and the old walk ended on a
// back-off cell at the wall where the unit was wedged: the ability re-aimed there for ever and a later move could not
// start. These runs are the headless engine alone: no waypoint, no `changeOwner`, the six armed structures untouched.
//
// The fixture is compiled committed Ironvale, with the neutral factory (object 33, now in outer bay B), all
// six cannons and drone towers live and undamaged, and one regular Warden at each exact start (3000, 800 and
// 4905.3, 1900) ordered at tick 201, when its capture power is ready.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../packages/mapkit/src';
import { readCoreFolder } from '../../../packages/mapkit/cli/coreMaps';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Content, u2050Parts } from '../../../packages/mapkit/cli/u2050Host';
import { TICKS_PER_SECOND, createSim, fromMapPack, hasStatus, spawnMapObjects } from '../../../packages/sim/src';
import type { SimEvent, SimObject, World } from '../../../packages/sim/src';

/** The four playable 2050 factions, cycled over the map's six starts; the start under test is always Argent, the Warden's own side. */
const FACTION = ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionNullDirective'] as const;
const WARDEN_CAPTURE = 'u2050.Ability_WardenCapture';
/** The first tick the Warden's capture is ready (6 s reload after it is made at tick 0), and the tick the evidence ordered. */
const READY = 6 * TICKS_PER_SECOND;
const ORDER_TICK = 200;
/** The tick the old walk first reported the stand point unreachable from start 1 (evidence `ironvale-path-end-v6`), when a player stop and move must still free the unit. */
const STRANDED_TICK = 1026;
const PAD = { x: 3925.1, y: 1397.6 };
const ARMED = /^u2050\.obj\.(MisfireCannon|DroneTower)$/;

interface Run { world: World; unit: SimObject; factory: SimObject; events: SimEvent[]; step(n?: number): SimEvent[]; faction: string }

/** The evidence world: six enemy players, the committed map, and one Warden of `player` (1-based start index) at its start. */
async function ironvale(player: number): Promise<Run> {
  const folder = await readCoreFolder('ironvale');
  const compiled = await compile(folder, { palette: loadPalette('u2050') });
  const map = fromMapPack(compiled.mapInput());
  const content = u2050Content();
  const parts = u2050Parts(map, content);
  const ids = folder.doc.players.map((_, i) => i + 1);
  const players = ids.map((index) => ({
    index,
    // The Warden under test belongs to an actual Argent player, at every start (the old fixture cycled the tested
    // start 6 to Kiln while the unit itself was Argent).
    faction: index === player ? ('u2050.FactionArgent' as const) : FACTION[(index - 1) % FACTION.length],
    color: index,
    money: 0,
    relations: ids.filter((j) => j !== index).map((withPlayer) => ({ with: withPlayer, relation: 'enemies' as const })),
  }));
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  spawnMapObjects(world, map);
  world.step();
  const [x, y] = folder.doc.players[player - 1]!.start;
  const unit = world.create('u2050.Warden', player, { x, y, z: world.services.terrain.heightAt(x, y) }, 0);
  world.buildComplete(unit);
  const factory = world.get(33);
  if (factory === undefined) throw new Error('Ironvale has no war factory at id 33');
  const events: SimEvent[] = [];
  const step = (n = 1): SimEvent[] => {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      const now = world.step().events;
      events.push(...now);
      out.push(...now);
    }
    return out;
  };
  for (let i = 0; i < ORDER_TICK; i++) step();
  return { world, unit, factory, events, step, faction: players[player - 1]!.faction };
}

const armed = (run: Run): SimObject[] => run.world.objects().filter((o) => o.owner === 0 && ARMED.test(o.template.id) && !hasStatus(o.status, 'destroyed'));
const commandsOf = (run: Run, player: number): string[] =>
  run.world.commandLog().filter(({ command }) => command.player === player && command.objects?.includes(run.unit.id)).map(({ command }) => command.type);

describe('Ironvale: the neutral war factory from the outer starts', () => {
  it.each([1, 6])('start %i: one capture order takes it, the six armed structures untouched and no waypoint', async (player) => {
    const run = await ironvale(player);
    expect(run.factory.template.id, 'the object at id 33 is the war factory').toBe('u2050.obj.WarFactory');
    expect(run.factory.owner, 'it starts unheld').toBe(0);
    expect(armed(run).length, 'the six cannons and drone towers are live').toBe(6);
    expect(run.unit.template.id).toBe('u2050.Warden');
    expect(run.faction, 'the start under test is an actual Argent player, not a prefixed or proxy id').toBe('u2050.FactionArgent');
    expect(run.world.players[player]?.faction, 'the world resolved the Argent player it was given').toBe('u2050.FactionArgent');
    expect(run.world.content.factions.get('u2050.FactionArgent'), 'the Argent faction is in the ruleset').toBeDefined();
    for (let index = 1; index <= 6; index++) {
      expect(FACTION as readonly string[], `player ${index} resolves one of the real 2050 factions`).toContain(run.world.players[index]?.faction);
    }

    run.world.enqueue({ type: 'specialPower', player, objects: [run.unit.id], power: WARDEN_CAPTURE, target: run.factory.id });
    const rejections = run.step(1).filter((e) => e.type === 'commandRejected');
    expect(rejections, 'the capture order is accepted').toEqual([]);

    run.step(2600);
    expect(run.factory.owner, 'the factory is the Warden\'s').toBe(player);
    expect(commandsOf(run, player), 'the one order is the capture: no waypoint was given').toEqual(['specialPower']);
    expect(armed(run).length, 'the six armed structures are still live').toBe(6);
    expect(run.events.filter((e) => e.type === 'damaged' && e.victim === run.unit.id), 'the Warden is not damaged on the way in').toEqual([]);
    expect(run.events.filter((e) => e.type === 'damaged' && armed(run).some((o) => o.id === e.victim)), 'the armed structures are not damaged').toEqual([]);
    expect(run.events.filter((e) => e.type === 'ownerChanged').map((e) => e.id), 'only the factory changes hands').toEqual([run.factory.id]);
  });

  it('start 1: at the tick the old walk first stranded, a stop and a move displace the unit and the factory stays unheld', async () => {
    const run = await ironvale(1);
    run.world.enqueue({ type: 'specialPower', player: 1, objects: [run.unit.id], power: WARDEN_CAPTURE, target: run.factory.id });
    run.step(1);
    run.step(STRANDED_TICK - run.world.tick);
    expect(run.world.tick).toBe(STRANDED_TICK);
    expect(run.factory.owner, 'the capture has not completed yet').toBe(0);
    expect(run.events.filter((e) => e.type === 'specialAbilityEnded'), 'the ability is still running').toEqual([]);
    const before = { x: run.unit.pos.x, y: run.unit.pos.y };

    run.world.enqueue({ type: 'stop', player: 1, objects: [run.unit.id] });
    run.step(1);
    run.world.enqueue({ type: 'move', player: 1, objects: [run.unit.id], to: PAD });
    // The now-nearby neutral Drone Tower can kill the Warden after the stop and move; only displacement is required.
    run.step(600);

    expect(Math.hypot(run.unit.pos.x - before.x, run.unit.pos.y - before.y), 'the move moves the unit').toBeGreaterThan(20);
    expect(run.factory.owner, 'the broken capture took nothing').toBe(0);
    expect(run.events.filter((e) => e.type === 'specialAbilityEnded').length, 'the capture ends once the player takes over').toBe(1);
    expect(commandsOf(run, 1), 'the player\'s stop and move are not replaced').toEqual(['specialPower', 'stop', 'move']);
  });
});
