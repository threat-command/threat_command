// Save and reload inside a Tap mission and inside a flush mission (FI-5g pieces G2 and G3, risky tier). A real 2050 Argent skirmish AI with the `abilities` doctrine is run until its
// hacker is in the state the scene names; the world is checkpointed there, rebuilt from the same setup, restored from the JSON, and both run on side by side: the world hash, the
// controllers hash every tick for 600 ticks, and the whole state graph at the end must agree. Mutation: leave the missions (or the flushes) out of the checkpoint and the check must fail.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SIZE = 2400;

/** `tap`: a Cipher walks to a Depot of Kiln's (missions). `flush`: a Kiln Splicer is inside an Argent Depot, marked, and the Argent Cipher goes to flush it (flushes). */
type Scene = 'tap' | 'flush';
interface Built { world: World; cipher: SimObject; patrol: SimObject }

/** FI-8 D7: the shipped Argent plan has no Hackers team, and the flush looks for the faction's hacker in its teams. The scene gives the plan the team it used to carry (never produced here: it has no condition to fire). */
function withHackerTeam(files: RulesFiles): RulesFiles {
  const argent = (files.skirmishAi?.entries as { id: string; teams: Record<string, unknown>[] }[]).find((e) => e.id === 'u2050.FactionArgent')!;
  argent.teams.push({
    name: 'u2050.FactionArgent Hackers', units: [{ template: 'u2050.Cipher', min: 2, max: 2 }], priority: 4, successIncrease: 1, failureDecrease: 1, maxInstances: 1, productionCondition: null,
    onCreate: null, genericHooks: [], initialIdleFrames: 0, autoReinforce: false, recruitable: false, executeActionsOnCreate: false, aggressiveness: 0, onDestroyed: null, onIdle: null,
    enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 0, singleton: false,
  });
  return files;
}

function build(scene: Scene): Built {
  const content = compileContent(rulesetFromFiles(withHackerTeam(loadU2050Files())));
  const map = flat(SIZE, SIZE, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ARGENT, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  if (scene === 'flush') {
    const cipher = make('u2050.Cipher', ARGENT, 300, 1200);
    make('u2050.MusterPoint', ARGENT, 300, 600); // trains Ciphers
    const depot = make('u2050.Depot', ARGENT, 1000, 1200);
    make('u2050.ForwardRelay', ARGENT, 1000, 1330); // a detector of the owner: the Tap is marked
    const splicer = make('u2050.Splicer', KILN, 1000, 1000);
    world.enqueue({ type: 'enterAndCollide', player: KILN, objects: [splicer.id], target: depot.id, kind: 'tap' });
    return { world, cipher, patrol: splicer };
  }
  const cipher = make('u2050.Cipher', ARGENT, 300, 1200);
  make('u2050.Depot', KILN, 2000, 1200);
  const patrol = make('u2050.Lancer', KILN, 1500, 2300); // far off the route until it is sent
  return { world, cipher, patrol };
}

const stateOf = (b: Built, scene: Scene): string | undefined => {
  const ab = aiControllerOf(createReadonlyView(b.world), ARGENT)?.doctrine.abilities;
  return scene === 'flush' ? ab?.flushes.get(b.cipher.id)?.state : ab?.missions.get(b.cipher.id)?.state;
};

/** Both worlds get the same commands from tick `PATROL_AT` on: the patrol walks onto the Cipher's route (the tap scene only). */
const PATROL_AT = 120;
function act(b: Built, scene: Scene): void {
  if (scene === 'tap' && b.world.tick === PATROL_AT) b.world.enqueue({ type: 'move', player: KILN, objects: [b.patrol.id], to: { x: 1000, y: 1200 } });
}

/**
 * Runs the game to the first tick the mission is in `state`, checkpoints (leaving `omit` out when it names a field of the doctrine), restores a twin, runs both on, and returns
 * what differed (null: nothing).
 */
function conform(scene: Scene, state: string, omit?: 'missions' | 'flushes'): { atTick: number; failure: string | null } {
  const a = build(scene);
  let atTick = -1;
  for (let i = 0; i < 4000 && atTick < 0; i++) {
    act(a, scene);
    a.world.step();
    if (stateOf(a, scene) === state) atTick = a.world.tick;
  }
  if (atTick < 0) throw new Error(`the mission never reached ${state}`);
  const cp = a.world.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'Abilities' && omit in v } });
  const t = build(scene);
  t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  const hex = (n: number): string => (n >>> 0).toString(16);
  if (hex(a.world.hash()) !== hex(t.world.hash())) return { atTick, failure: `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}` };
  if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return { atTick, failure: `controllers hash after the restore: ${hex(t.world.controllersHash())} vs ${hex(a.world.controllersHash())}` };
  for (let i = 0; i < 600; i++) {
    act(a, scene);
    act(t, scene);
    a.world.step();
    t.world.step();
    if (hex(a.world.hash()) !== hex(t.world.hash())) return { atTick, failure: `world hash ${i + 1} ticks on: ${hex(t.world.hash())} vs ${hex(a.world.hash())}` };
    if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return { atTick, failure: `controllers hash ${i + 1} ticks on` };
  }
  const ca = a.world.checkpoint();
  const cb = t.world.checkpoint();
  const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
  return { atTick, failure: d === null ? null : `${d.path}: ${d.a} vs ${d.b}` };
}

describe('save and reload inside a Tap mission', () => {
  it('while the Cipher walks its route (state move): the restored game agrees tick for tick and state for state', () => {
    const r = conform('tap', 'move');
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('while the Cipher stands frozen for a patrol (state freeze): the same', () => {
    const r = conform('tap', 'freeze');
    expect(r.atTick).toBeGreaterThan(PATROL_AT);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('a checkpoint that leaves the missions out fails (the missions really are saved)', () => {
    let failure: string | null;
    try {
      failure = conform('tap', 'move', 'missions').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).not.toContain('never reached'); // it failed as a save, not because the setup was wrong
  });
});

describe('save and reload inside a flush mission (FI-5g G3)', () => {
  it('while the flushing Cipher walks to the Tap (state move): the restored game agrees tick for tick and state for state', () => {
    const r = conform('flush', 'move');
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('a checkpoint that leaves the flushes out fails (the flush missions really are saved)', () => {
    let failure: string | null;
    try {
      failure = conform('flush', 'move', 'flushes').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).not.toContain('never reached');
  });
});
