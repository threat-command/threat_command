// The forward retreat is saved (aiplayer/doctrine/caravan.ts: the open mission `missions_` and the rule's own lock `forwardLock`). The real Kiln AI (player 2) of the 2050 rules is registered in the
// world, so a checkpoint holds it. Two checkpoints of the layout of forwardRetreat.test.ts (a Hive unpacked into a Drill Yard at the front, the Yard hurt to 30% with Rams near):
//   mid-retreat   the Yard has packed and drives home: the mission is open. The restored game agrees with the original tick for tick, and a checkpoint that leaves the missions out does not.
//   after it      the Yard has unpacked at the Command Bunker, the mission is closed and only `forwardLock` (180 s) is set. The Yard is hurt again with Rams beside it; the lock must hold in the restored
//                 game as in the original (no second pack), and a checkpoint that leaves `forwardLock` out lets the twin pack again, so its hashes differ.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import type { CaravanPass } from '../../src/aiplayer/doctrine/caravan';
import { loadU2050Files } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SIZE = 2400;
const FRONT = { x: 1000, y: 1200 };
const UNPACK = 'u2050.Ability_HiveUnpack';
const hex = (n: number): string => (n >>> 0).toString(16);

function make(world: World, template: string, owner: number, x: number, y: number): SimObject {
  const o = world.create(template, owner, { x, y, z: 0 }, 0);
  world.buildComplete(o);
  return o;
}

/** A Hive at the front unpacked into a Drill Yard (hurt to 30%), an own Command Bunker 850 west, three Argent Rams 350 east of the Yard; the real Kiln controller is in the world. */
function build(unpacked = true): World {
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
  const controller = parts.controllers?.(KILN, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const kiln = world.players[KILN];
  if (kiln === undefined) throw new Error('no Kiln player');
  kiln.type = 'computer';
  const hive = make(world, 'u2050.Hive', KILN, FRONT.x, FRONT.y);
  make(world, 'u2050.CommandBunker', KILN, 150, 1200);
  make(world, 'u2050.CommandHub', ARGENT, 2200, 300);
  if (!unpacked) return world; // a twin to restore into: a checkpoint loads into a world at tick 0, whatever its objects
  world.enqueue({ type: 'specialPower', player: KILN, objects: [hive.id], power: UNPACK } as never);
  for (let i = 0; i < 185; i++) world.step();
  rams(world, FRONT.x + 350);
  return world;
}

function rams(world: World, x: number): void {
  for (const y of [1150, 1200, 1250]) make(world, 'u2050.Ram', ARGENT, x, y);
  make(world, 'u2050.Levy', ARGENT, x + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
}

/** Holds every own Drill Yard at exactly 30% health, as forwardRetreat.test.ts does, so the siege stays on whatever the Rams do. */
function hold(world: World): void {
  for (const o of world.objects()) if (o.owner === KILN && o.template.id === 'u2050.DrillYard') o.slots.body!.health = o.slots.body!.maxHealth * 0.3;
}

function step(world: World): void {
  hold(world);
  world.step();
}

const caravan = (world: World): CaravanPass => {
  const p = aiControllerOf(createReadonlyView(world), KILN)?.doctrine.abilities.passes.find((x) => x.name === 'caravan');
  if (p === undefined) throw new Error('no caravan pass');
  return p as CaravanPass;
};

type When = 'mid-retreat' | 'after-retreat';

/** Runs to the checkpoint moment, checkpoints (leaving `omit` out), restores a twin, runs both on, and returns what differed. */
function conform(when: When, omit?: 'missions_' | 'forwardLock'): { atTick: number; failure: string | null; packedAgain: boolean } {
  const a = build();
  let atTick = -1;
  for (let i = 0; i < 3000 && atTick < 0; i++) {
    step(a);
    const p = caravan(a);
    if (when === 'mid-retreat' ? p.missions_.length > 0 : p.forwardLock !== 0 && p.missions_.length === 0) atTick = a.tick;
  }
  if (atTick < 0) throw new Error(`the forward retreat never reached ${when}`);
  if (when === 'mid-retreat') for (let i = 0; i < 60; i++) step(a);
  const cp = a.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'CaravanPass' && omit in v } });
  const t = build(false);
  t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  if (hex(a.hash()) !== hex(t.hash())) return { atTick, failure: `world hash after the restore: ${hex(t.hash())} vs ${hex(a.hash())}`, packedAgain: false };
  if (hex(a.controllersHash()) !== hex(t.controllersHash())) return { atTick, failure: `controllers hash after the restore: ${hex(t.controllersHash())} vs ${hex(a.controllersHash())}`, packedAgain: false };
  let packedAgain = false;
  if (when === 'after-retreat') {
    // the Yard is under siege again at its new site, well inside the 180 s lock: only the lock stops a second pack
    const yard = a.objects().find((o) => o.owner === KILN && o.template.id === 'u2050.DrillYard');
    if (yard === undefined) throw new Error('no Drill Yard after the retreat');
    rams(a, yard.pos.x + 350);
    rams(t, yard.pos.x + 350);
  }
  for (let i = 0; i < (when === 'mid-retreat' ? 600 : 400); i++) {
    step(a);
    step(t);
    if (when === 'after-retreat' && caravan(a).missions_.length > 0) packedAgain = true;
    if (hex(a.hash()) !== hex(t.hash())) return { atTick, failure: `world hash ${i + 1} ticks on`, packedAgain };
    if (hex(a.controllersHash()) !== hex(t.controllersHash())) return { atTick, failure: `controllers hash ${i + 1} ticks on`, packedAgain };
  }
  const ca = a.checkpoint();
  const cb = t.checkpoint();
  const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
  return { atTick, failure: d === null ? null : `${d.path}: ${d.a} vs ${d.b}`, packedAgain };
}

describe('the forward retreat is saved', () => {
  it('a checkpoint taken mid-retreat (the mission open) restores to the same hashes, tick for tick and state for state', () => {
    const r = conform('mid-retreat');
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000);

  it('a checkpoint that leaves the missions out fails inside the pass that saves them (the mission really is saved)', () => {
    let thrown: Error | null = null;
    try {
      conform('mid-retreat', 'missions_');
    } catch (e) {
      thrown = e as Error; // the restored pass reads the missions it no longer has
    }
    expect(thrown, 'the omitted missions make the twin unrunnable (a clean run would be a pass, not a save)').not.toBeNull();
    expect(thrown?.stack ?? '', 'the failure is in CaravanPass.writeHash, not the setup (the Yard never packed)').toMatch(/CaravanPass\.writeHash/);
  });

  it('a checkpoint taken after the retreat, with only the 180 s lock set, restores to the same hashes, and the lock still stops a second pack', () => {
    const r = conform('after-retreat');
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
    expect(r.packedAgain, 'the hurt Yard under siege does not pack again inside the lock').toBe(false);
  }, 300_000);

  it('a checkpoint that leaves forwardLock out fails (the lock really is saved and hashed)', () => {
    let failure: string | null = null;
    try {
      failure = conform('after-retreat', 'forwardLock').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure, 'the twin without the lock differs from the original').not.toBeNull();
    expect(failure).not.toContain('never reached');
  });
});
