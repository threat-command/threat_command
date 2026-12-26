// Wall segments are saved (the action `buildWallSegment`, aiplayer/base/index.ts and base/walls.ts). `wallSpot` is a pure function (the caller passes the taken spots), so the state the rule leaves
// between ticks is the wall's entry in the base builder's `entries` (a priority build with its spot, its builder and its progress), which the base hashes entry by entry. The real Argent AI of the
// 2050 rules is registered in the world; its shipped `Build Walls` script is kept, with its conditions replaced by "credits of at least 1000" so it fires at once. The world is checkpointed while
// wall segments are ordered and not all built, restored into a twin made from the same setup, and both run on: hashes every tick, and the whole state graph at the end, must agree. A checkpoint that
// leaves the base's `entries` out must fail.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SIZE = 2400;
const WALL = 'u2050.ArgentWall';
const hex = (n: number): string => (n >>> 0).toString(16);

/** The shipped Argent plan with its `Build Walls` script firing as soon as the side has 1000 credits. */
function withEagerWalls(files: RulesFiles): RulesFiles {
  const argent = (files.skirmishAi?.entries as { id: string; scripts: { name: string; when: unknown[] }[] }[]).find((e) => e.id === 'u2050.FactionArgent')!;
  const s = argent.scripts.find((x) => x.name === 'Build Walls');
  if (s === undefined) throw new Error('the Argent plan has no Build Walls script');
  s.when = [[{ kind: 'credits', args: [1000, { cmp: 'le' }] }]];
  return files;
}

function build(): World {
  const content = compileContent(rulesetFromFiles(withEagerWalls(loadU2050Files())));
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
  make('u2050.CommandHub', ARGENT, 1200, 1200);
  make('u2050.FusionPlant', ARGENT, 1320, 1200);
  make('u2050.MusterPoint', ARGENT, 1080, 1200);
  make('u2050.Mason', ARGENT, 1250, 1250);
  make('u2050.CommandHub', KILN, 2200, 1200);
  return world;
}

const wallEntries = (w: World) => aiControllerOf(createReadonlyView(w), ARGENT)!.base.entries.filter((e) => e.template === WALL);
const wallObjects = (w: World): number => w.objects().filter((o) => o.owner === ARGENT && o.template.id === WALL).length;

/** Runs to the first tick two wall segments are ordered, checkpoints (leaving `omit` out), restores a twin, runs both on, and returns what differed. */
function conform(omit?: 'entries'): { ordered: number; building: number; standingAtCheckpoint: number; standingAtEnd: number; failure: string | null } {
  const a = build();
  let atTick = -1;
  for (let i = 0; i < 6000 && atTick < 0; i++) {
    a.step();
    if (wallEntries(a).length >= 2 && wallObjects(a) >= 1) atTick = a.tick; // ordered, and the Mason has put the first one on the ground
  }
  if (atTick < 0) throw new Error('the AI never began a wall segment');
  for (let i = 0; i < 10; i++) a.step();
  const ordered = wallEntries(a).length;
  const standingAtCheckpoint = wallObjects(a);
  const building = wallEntries(a).filter((e) => e.underConstruction).length;
  const cp = a.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'BaseBuilder' && omit in v } });
  const t = build();
  t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  const out = (failure: string | null) => ({ ordered, building, standingAtCheckpoint, standingAtEnd: wallObjects(a), failure });
  if (hex(a.hash()) !== hex(t.hash())) return out(`world hash after the restore: ${hex(t.hash())} vs ${hex(a.hash())}`);
  if (hex(a.controllersHash()) !== hex(t.controllersHash())) return out(`controllers hash after the restore: ${hex(t.controllersHash())} vs ${hex(a.controllersHash())}`);
  for (let i = 0; i < 900; i++) {
    a.step();
    t.step();
    if (hex(a.hash()) !== hex(t.hash())) return out(`world hash ${i + 1} ticks on`);
    if (hex(a.controllersHash()) !== hex(t.controllersHash())) return out(`controllers hash ${i + 1} ticks on`);
  }
  const ca = a.checkpoint();
  const cb = t.checkpoint();
  const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
  return out(d === null ? null : `${d.path}: ${d.a} vs ${d.b}`);
}

describe('wall segments are saved', () => {
  it('a checkpoint taken while wall segments are ordered and being built restores to the same hashes, tick for tick and state for state', () => {
    const r = conform();
    expect(r.ordered, 'segments were ordered at the checkpoint').toBeGreaterThanOrEqual(2);
    expect(r.building, 'one is under construction at the checkpoint').toBe(1);
    expect(r.standingAtCheckpoint, 'the others are not on the ground yet').toBe(1);
    expect(r.standingAtEnd, 'the segments get built on after the restore').toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('a checkpoint that leaves the base entries out fails (the ordered segments really are saved)', () => {
    let failure: string | null = null;
    try {
      failure = conform('entries').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure, 'the twin without the entries differs from the original').not.toBeNull();
    expect(failure).not.toContain('never began');
  });
});
