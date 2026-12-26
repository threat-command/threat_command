// The running powers in each player block of the snapshot (power/runs.ts, `PlayerBlock.runs`, snapshot layout v13): a timed power that runs is sent with the tick it is over, so a client that
// was not told of its launch (a load, a late join) can show it. Who is sent it follows the events (ui/events.ts): a launch is public, Lean Draw is its owner's and allies' only. Reading
// the rows changes no state: the world hashes the same with and without the encode.
import { describe, expect, it, vi } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { noticeEnds } from '../../src/combat/finalNotice';
import { createSnapshotEncoder } from '../../src/snapshot/encode';
import { decodeSnapshot } from '../../src/snapshot/decode';
import { runShownTo } from '../../src/power/runs';
import { hacksOf } from '../../src/combat/hackLedger';
import type { HackLedger } from '../../src/combat/hackLedger';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const UNBROKEN = 'u2050.Power_Unbroken';
const MOBILISE = 'u2050.Power_TotalMobilisation';

/** Kiln is allied with Argent; Fray is the enemy of both. */
const ALLIED: PlayerSetup[] = [
  { index: ARGENT, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: KILN, relation: 'allies' }, { with: FRAY, relation: 'enemies' }] },
  { index: KILN, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: ARGENT, relation: 'allies' }, { with: FRAY, relation: 'enemies' }] },
  { index: FRAY, faction: 'u2050.FactionFray', color: 3, money: 100000, relations: [{ with: ARGENT, relation: 'enemies' }, { with: KILN, relation: 'enemies' }] },
];

/** A Kiln Command Bunker holds the two capstones (as in tests/u2050/generalsK6.test.ts). */
function scene(setups?: PlayerSetup[]): { g: U2050World; bunker: SimObject } {
  const g = u2050World(11, undefined, 300, undefined, setups);
  const bunker = g.make('u2050.CommandBunker', KILN, 100, 100);
  g.make('u2050.FusionPlant', KILN, 500, 500);
  for (const science of ['u2050.Science_Unbroken', 'u2050.Science_TotalMobilisation']) g.world.services.economy.addScience(KILN, science);
  g.run(2);
  return { g, bunker };
}
const press = (g: U2050World, bunker: SimObject, power: string): void => {
  g.world.enqueue({ type: 'specialPower', player: KILN, objects: [bunker.id], power } as never);
  g.run(1);
};
/** The player block of `player` in the snapshot `viewer` is sent (omniscient when undefined). */
const runsOf = (g: { readonly world: U2050World['world'] }, player: number, viewer?: number) => decodeSnapshot(createSnapshotEncoder().encode(g.world, viewer)).players[player]!.runs;

describe('the running powers in the snapshot', () => {
  it('a running Unbroken and Total Mobilisation are in the Kiln block with the tick each is over, for every viewer', () => {
    const { g, bunker } = scene();
    press(g, bunker, UNBROKEN);
    press(g, bunker, MOBILISE);
    const p = g.world.players[KILN]!;
    expect(p.unbrokenUntil! - g.world.tick, 'Unbroken is 20 s').toBe(599);
    expect(p.mobiliseUntil! - g.world.tick, 'Total Mobilisation is 45 s').toBe(1350);
    const want = [
      { kind: 'unbroken', until: p.unbrokenUntil!, off: p.unbrokenUntil!, target: 0 },
      { kind: 'mobilise', until: p.mobiliseUntil!, off: p.mobiliseUntil!, target: 0 },
    ];
    for (const viewer of [undefined, ARGENT, FRAY, KILN]) expect(runsOf(g, KILN, viewer), `viewer ${viewer}`).toEqual(want);
    for (const viewer of [undefined, ARGENT, FRAY]) expect(runsOf(g, ARGENT, viewer), `no rows in another block, viewer ${viewer}`).toEqual([]);
  });

  it('a row goes when its power is over; the others stay until theirs is', () => {
    const { g, bunker } = scene();
    press(g, bunker, UNBROKEN);
    press(g, bunker, MOBILISE);
    const unbrokenEnd = g.world.players[KILN]!.unbrokenUntil!;
    g.run(unbrokenEnd - g.world.tick);
    expect(g.world.players[KILN]!.unbrokenUntil, 'the timer is cleared on its end tick').toBeUndefined();
    expect(runsOf(g, KILN, FRAY).map((r) => r.kind)).toEqual(['mobilise']);
    g.run(g.world.players[KILN]!.mobiliseUntil! - g.world.tick);
    expect(runsOf(g, KILN, FRAY)).toEqual([]);
    expect(runsOf(g, KILN)).toEqual([]);
  });

  it('Lean Draw is sent to its owner and its allies, and to no enemy', () => {
    const { g } = scene(ALLIED);
    g.world.services.economy.startPowerCard(KILN, 'leanDraw', 15, 0);
    g.run(1);
    const until = g.world.players[KILN]!.powerCards!.leanUntil;
    const lean = [{ kind: 'lean', until, off: until, target: 0 }];
    expect(runsOf(g, KILN, KILN)).toEqual(lean);
    expect(runsOf(g, KILN, ARGENT), 'an ally').toEqual(lean);
    expect(runsOf(g, KILN, FRAY), 'an enemy is told of nothing').toEqual([]);
    expect(runsOf(g, KILN, undefined), 'omniscient').toEqual(lean);
    expect(runShownTo(g.world, FRAY, KILN, lean[0]!)).toBe(false);
    expect(runShownTo(g.world, ARGENT, KILN, lean[0]!)).toBe(true);
  });

  it('a Final Notice is sent with the object it is on and its tick, to a viewer who sees that object and to no other', () => {
    const w = finalNoticeWorld();
    const launched = w.world.tick;
    const until = noticeEnds(w.writ);
    expect(until - launched, 'Final Notice is 15 s').toBe(450);
    const want = [{ kind: 'notice', until, off: until, target: w.writ.id }];
    const seen = vi.spyOn(w.world.vision, 'sightOf');
    for (const sight of ['visible', 'obscured'] as const) {
      seen.mockReturnValue(sight);
      for (const viewer of [undefined, ND, FOE]) expect(runsOf(w, ND, viewer), `${sight}, viewer ${viewer}`).toEqual(want);
    }
    seen.mockImplementation((viewer) => (viewer === FOE ? 'hidden' : 'visible'));
    expect(runsOf(w, ND, FOE), 'out of sight').toEqual([]);
    expect(runsOf(w, ND, ND), 'its owner').toEqual(want);
    seen.mockRestore();
  });

  it('reading the rows changes nothing: a world encoded every tick hashes the same as one never encoded', () => {
    const run = (encode: boolean): string[] => {
      const { g, bunker } = scene();
      press(g, bunker, UNBROKEN);
      const enc = createSnapshotEncoder();
      const out: string[] = [];
      for (let t = 0; t < 40; t++) {
        g.run(1);
        if (encode) enc.encode(g.world, KILN);
        out.push(g.world.hash());
      }
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });
});

// The Final Notice scene of tests/u2050/finalNotice.test.ts: a Writ is marked and a Core's Lean Draw slot is the capstone.
type Entry = { id: string; components?: { type: string; config: Record<string, unknown> }[]; options?: string[] };
const entries = (files: RulesFiles, k: string): Entry[] => files[k]!.entries as Entry[];
function finalNoticeWorld(): NdWorld & { writ: SimObject } {
  const w = ndWorld(1, (files: RulesFiles) => {
    entries(files, 'objects').find((o) => o.id === 'u2050.Writ')!.components!.push({ type: 'finalNotice', config: {} });
    for (const sp of files['specialPowers']!.entries as { id: string; reloadMs: number }[]) if (sp.id === 'u2050.Power_LeanDraw') sp.reloadMs = 1000;
    const card = entries(files, 'objects').find((o) => o.id === 'u2050.Core')!.components!.find((c) => c.type === 'power.nullCard')!;
    card.type = 'power.finalNotice';
    card.config = { specialPower: 'u2050.Power_LeanDraw', startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 15 };
    entries(files, 'commands').find((c) => c.id === 'u2050.Cmd_PowerLeanDraw')!.options!.push('needTargetOwnObject:u2050.Writ');
  });
  const core = w.make('u2050.Core', ND, 100, 100);
  w.make('u2050.CommandBunker', FOE, 2800, 2800);
  const writ = w.make('u2050.Writ', ND, 600, 600);
  w.run(2);
  w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
  w.run(2);
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw', target: writ.id });
  w.run(1);
  return Object.assign(w, { writ });
}

describe('a Blackout and a hack in the snapshot (the ledger keeps their launch)', () => {
  const HACK_POWER = 'u2050.Power_MeshHack';
  /** The ledger of a fresh 2050 world, and a Blackout by player 1 on player 2 and a hack by player 1 on player 3 launched now (tick `from`). */
  const launched = (until: { blackout: number; hack: number }) => {
    const g = u2050World(1);
    g.run(5);
    const from = g.world.tick;
    const ledger = hacksOf(g.world) as HackLedger;
    ledger.addBlackout(from + until.blackout, 2, 1, from);
    ledger.add(from + until.hack, 3, 1, 'power', { from, power: HACK_POWER });
    return { g, from };
  };

  it('a Blackout is in its launcher\'s block for every viewer, with its launch tick, its victim and the tick its outage ends', () => {
    const { g, from } = launched({ blackout: 150, hack: 90 });
    const blackout = { kind: 'blackout', until: from + 150, off: from + 150, target: 0, from, victim: 2 };
    for (const viewer of [undefined, 1, 2, 3, 4]) expect(runsOf(g, 1, viewer), `viewer ${viewer}`).toContainEqual(blackout);
  });

  it('a hack is sent to its two players only: the hacker and the victim', () => {
    const { g, from } = launched({ blackout: 150, hack: 90 });
    const hack = { kind: 'hack', until: from + 90, off: from + 90, target: 0, from, victim: 3, category: 'power', power: HACK_POWER };
    for (const viewer of [undefined, 1, 3]) expect(runsOf(g, 1, viewer), `viewer ${viewer}`).toContainEqual(hack);
    for (const viewer of [2, 4]) expect(runsOf(g, 1, viewer).filter((r) => r.kind === 'hack'), `viewer ${viewer} is not told of the hack`).toEqual([]);
  });

  it('a record with no launch tick (a save made before it was kept) sends no row, and its hash input is the same as a record with one', () => {
    const { g } = launched({ blackout: 150, hack: 90 });
    const ledger = hacksOf(g.world) as HackLedger;
    ledger.add(g.world.tick + 60, 4, 1, 'power');
    expect(runsOf(g, 1, 4).filter((r) => r.kind === 'hack' && r.victim === 4)).toEqual([]);
    const hashed = (l: HackLedger): string[] => { const out: string[] = []; l.writeHash({ u8: (n: number) => out.push(`u8:${n}`), u32: (n: number) => out.push(`u32:${n}`), str: (x: string) => out.push(`str:${x}`) } as never); return out; };
    const bare = new (ledger.constructor as new () => HackLedger)();
    bare.add(g.world.tick + 60, 4, 1, 'power');
    const launch = new (ledger.constructor as new () => HackLedger)();
    launch.add(g.world.tick + 60, 4, 1, 'power', { from: g.world.tick, power: HACK_POWER });
    expect(hashed(launch)).toEqual(hashed(bare));
  });

  it('both survive a save and a load: the restored world sends the same rows, and its hash checks', () => {
    const { g } = launched({ blackout: 150, hack: 90 });
    const cp = g.world.checkpoint();
    const t = u2050World(1);
    t.world.restore(JSON.parse(JSON.stringify(cp)));
    for (const viewer of [undefined, 1, 2, 3]) expect(runsOf(t, 1, viewer), `viewer ${viewer}`).toEqual(runsOf(g, 1, viewer));
    expect(runsOf(t, 1, 3).some((r) => r.kind === 'hack')).toBe(true);
  });

  it('a save made before the launch was kept (a record with no launch) loads, and its restored world sends no row for it', () => {
    const { g } = launched({ blackout: 150, hack: 90 });
    hacksOf(g.world)!.add(g.world.tick + 60, 4, 1, 'power');
    const cp = g.world.checkpoint();
    const t = u2050World(1);
    t.world.restore(JSON.parse(JSON.stringify(cp)));
    expect(hacksOf(t.world)!.records()).toHaveLength(3);
    expect(runsOf(t, 1, 4), 'the victim of the record with no launch').toEqual(runsOf(g, 1, 4));
    expect(runsOf(t, 1, 4).filter((r) => r.victim === 4)).toEqual([]);
    expect(runsOf(t, 1, 3).some((r) => r.kind === 'hack')).toBe(true);
  });
});

