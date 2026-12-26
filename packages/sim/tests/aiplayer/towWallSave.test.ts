// Save and reload inside a Fray wall tow (FI-5g G4, risky tier). The Defensive Fray AI of towWall.test.ts is run until its Tinker has a wreck on its hitch (the tow is `carry`); the world
// is checkpointed there, rebuilt from the same setup, restored from the JSON, and both run on side by side: the world hash, the controllers hash every tick for 600 ticks, and the whole
// state graph at the end must agree. Mutation: leave the tow (or the wall line) out of the checkpoint and the check must fail by name.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const SIZE = 2400;

interface Built { world: World }

function build(): Built {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(SIZE, SIZE, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(FRAY, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const fray = world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer';
  fray.upgrades.add('u2050.Upgrade_GeneralGhostCell');
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.Hideout', FRAY, 300, 1200);
  make('u2050.ChopShop', FRAY, 300, 1400);
  make('u2050.CommandHub', ARGENT, 2000, 1200);
  make('u2050.Tinker', FRAY, 340, 1150);
  make('u2050.Tinker', FRAY, 340, 1250);
  for (const [x, y] of [[600, 1200], [620, 1300], [640, 1100], [560, 1420], [520, 950], [700, 1350]] as const) make('u2050.Ram', KILN, x, y).slots.body?.kill();
  return { world };
}

const towState = (b: Built): string | undefined => aiControllerOf(createReadonlyView(b.world), FRAY)?.doctrine.abilities.tow?.state;

/**
 * Runs the game to the first tick the tow is in `state`, checkpoints (leaving `omit` out when it names a field of the doctrine), restores a twin, runs both on, and returns what
 * differed (null: nothing).
 */
function conform(state: string, omit?: 'tow' | 'line'): { atTick: number; failure: string | null } {
  const a = build();
  let atTick = -1;
  for (let i = 0; i < 4000 && atTick < 0; i++) {
    a.world.step();
    if (towState(a) === state) atTick = a.world.tick;
  }
  if (atTick < 0) throw new Error(`the tow never reached ${state}`);
  const cp = a.world.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'Abilities' && omit in v } });
  const t = build();
  t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  const hex = (n: number): string => (n >>> 0).toString(16);
  if (hex(a.world.hash()) !== hex(t.world.hash())) return { atTick, failure: `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}` };
  if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return { atTick, failure: `controllers hash after the restore: ${hex(t.world.controllersHash())} vs ${hex(a.world.controllersHash())}` };
  for (let i = 0; i < 600; i++) {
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

describe('save and reload inside a Fray wall tow (FI-5g G4)', () => {
  it('while the Tinker carries its wreck to the line (state carry): the restored game agrees tick for tick and state for state', () => {
    const r = conform('carry');
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('a checkpoint that leaves the tow out fails (the tow really is saved)', () => {
    let failure: string | null;
    try {
      failure = conform('carry', 'tow').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).not.toContain('never reached'); // it failed as a save, not because the setup was wrong
  });
});
