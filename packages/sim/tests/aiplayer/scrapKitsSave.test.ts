// The scrap-kit rule is saved (aiplayer/doctrine/scrapKits.ts, `ScrapKitPass`). The pass keeps one field between ticks, `wishes`: the plan's kit lists read once from `ai.lists`, on the first tick the side
// has scrap, and kept (a lazy cache, `null` until then). It writes nothing to the hash and holds no unit. The kit itself is bought with the sim's `fitKit` command, which takes effect at once (scrap
// spent and the upgrade on the unit in the same step), so the state of a purchase lives in the sim, not in the AI. This test checkpoints the real Fray AI (2050 rules) while the rule is waiting:
// the cache is filled, a Hail stands beside a Chop Shop, and the side's scrap is under the price of the kit its plan wants (Weld Rig). Then both worlds get the scrap and run on: the same kit is
// bought on the same tick, the hashes agree every tick, and the whole state graph agrees at the end. The pass is stateless in effect: `wishes` is derived from the plan and would be rebuilt if it were dropped from the save
// (checked by hand with it marked transient: the first test still passes). The second test only pins that it is saved as a plain field today.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;
const SIZE = 2400;
const WELD_RIG = 'u2050.Upgrade_WeldRig';
const hex = (n: number): string => (n >>> 0).toString(16);

const setScrap = (w: World, n: number): void => { (w.players[FRAY] as { scrap?: number }).scrap = n; };

function build(): World {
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
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.Hail', FRAY, 500, 500);
  make('u2050.ChopShop', FRAY, 500, 580);
  make('u2050.CommandHub', KILN, 2200, 1200);
  setScrap(world, 10); // the plan wants a kit; the scrap does not cover it
  return world;
}

const pass = (w: World): { wishes: unknown } => {
  const p = aiControllerOf(createReadonlyView(w), FRAY)?.doctrine.abilities.passes.find((x) => x.name === 'scrapKits');
  if (p === undefined) throw new Error('no scrapKits pass');
  return p as unknown as { wishes: unknown };
};
const hail = (w: World): SimObject => w.objects().find((o) => o.template.id === 'u2050.Hail' && o.owner === FRAY)!;

/** Runs the Fray AI until the rule has read its wishes (and, with no scrap to spare, bought nothing), checkpoints (leaving `omit` out), restores a twin, gives both the scrap, and runs both on. */
function conform(omit?: 'wishes'): { waitingAtCheckpoint: boolean; fittedA: boolean; fittedT: boolean; failure: string | null } {
  const a = build();
  for (let i = 0; i < 60; i++) a.step();
  // the scrap is short: the rule has been looking and has bought nothing
  const waitingAtCheckpoint = pass(a).wishes !== null && !hail(a).upgrades.has(WELD_RIG);
  const cp = a.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'ScrapKitPass' && omit in v } });
  const t = build();
  t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  const out = (failure: string | null) => ({ waitingAtCheckpoint, fittedA: hail(a).upgrades.has(WELD_RIG), fittedT: hail(t).upgrades.has(WELD_RIG), failure });
  if (hex(a.hash()) !== hex(t.hash())) return out(`world hash after the restore: ${hex(t.hash())} vs ${hex(a.hash())}`);
  if (hex(a.controllersHash()) !== hex(t.controllersHash())) return out(`controllers hash after the restore: ${hex(t.controllersHash())} vs ${hex(a.controllersHash())}`);
  setScrap(a, 300);
  setScrap(t, 300);
  for (let i = 0; i < 90; i++) {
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

describe('the scrap-kit rule is saved', () => {
  it('a checkpoint taken while the rule waits for scrap restores to the same hashes, and the restored game buys the same kit on the same tick', () => {
    const r = conform();
    expect(r.waitingAtCheckpoint, 'the rule has read its wishes and bought nothing yet').toBe(true);
    expect(r.failure).toBeNull();
    expect(r.fittedA, 'the original game fitted the Weld Rig once it had the scrap').toBe(true);
    expect(r.fittedT, 'the restored game fitted it too').toBe(true);
  }, 300_000);

  it('a checkpoint that leaves the wishes cache out cannot run (the field is saved as a plain field of the pass)', () => {
    let failure: string | null = null;
    try {
      failure = conform('wishes').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure, 'the twin without its wishes differs from the original or cannot run').not.toBeNull();
  });
});
