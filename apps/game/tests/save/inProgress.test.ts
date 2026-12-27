// "Start in progress" (docs/decisions.md): the worker plays the match with a controller on the person's side as well up to a stage, then hands the side over. The tests drive the real
// SimHost on the real 2050 ruleset (four Hard AIs, a generated 4-player map): the handover leaves a side with a base, an army, money and a rank; the game carries on as an ordinary one
// (saved and loaded by checkpoint and by replay it reaches the same hashes and plays on with the same hashes as the game that was never saved); a report's command log replays across
// the handover; a fast-forward that loses its side says so.
import { describe, expect, it } from 'vitest';
import { setup2050 } from './fixtures2050';
import type { FromSim, RestorePlan, RestoreResult, SimSaveState, SimSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import { freshPlan, needsArmy, nextOpening } from '../../src/sim/inProgress';
import type { World } from '@threat-command/sim';

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const MIN = 1800;

let baseSetup: Promise<SimSetup> | null = null;
/** The 4-player setup with the person (slot 1) as `faction`, the three others Hard AIs, and an opening of `minutes` (the same map and seed every time). */
async function opening(faction: string, minutes: number, patch: Record<string, unknown> = {}, quiet = false): Promise<SimSetup> {
  baseSetup ??= setup2050();
  const base = await baseSetup;
  const sk = (base as { skirmish: { slots: { kind: string; difficulty: string | null; faction: string }[]; autopilot?: string } }).skirmish;
  const slots = sk.slots.map((s, i) => (i === 0 ? { ...s, kind: 'human', difficulty: null, faction } : s));
  const { autopilot: _gone, ...rest } = sk;
  return { ...base, skirmish: { ...rest, slots, prelude: { ticks: minutes * MIN, difficulty: 'hard', ...(quiet ? { quiet: true } : {}) }, ...patch } } as SimSetup;
}

function host() {
  const posted: FromSim[] = [];
  return { h: new SimHost({ now: () => 0 }, (m) => void posted.push(m)), posted };
}
const restoredOf = (posted: FromSim[]): RestoreResult | undefined => (posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result;

/** The fast-forward of a new game, as the page starts it. */
function fastForward(setup: SimSetup, ticks: number, needArmy = false) {
  const x = host();
  x.h.handle({ t: 'init', setup, restore: freshPlan(ticks, needArmy) });
  for (let i = 0; i < 1000 && x.h.isRestoring; i++) x.h.pump(i);
  return { ...x, result: restoredOf(x.posted), world: x.h.currentWorld as World };
}

function planOf(state: SimSaveState, withState: boolean): RestorePlan {
  const plan: RestorePlan = { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string };
  return withState ? { ...plan, state: { simVersion: state.simVersion, format: 1, checkpoints: [{ tick: state.tick, json: state.checkpoint as string }] } } : plan;
}
function saveOf(x: { h: SimHost; posted: FromSim[] }): SimSaveState {
  x.h.handle({ t: 'save', id: 1 });
  return (x.posted.filter((p) => p.t === 'save').at(-1) as { state: SimSaveState }).state;
}
function load(setup: SimSetup, plan: RestorePlan) {
  const x = host();
  x.h.handle({ t: 'init', setup, restore: plan });
  for (let i = 0; i < 1000 && x.h.isRestoring; i++) x.h.pump(i);
  return { ...x, result: restoredOf(x.posted), world: x.h.currentWorld as World };
}
const ofAi = (w: World, player: number, from: number): number => w.commandLog().filter((c) => c.source === 'ai' && c.tick > from && (c.command as { player: number }).player === player).length;

/** The first seed from 61 whose plain opening to `minutes` loses the person's side (the AIs' luck decides, so the tests look for one rather than name it). */
async function wipedSeed(faction: string, minutes: number): Promise<{ seed: number; at: number }> {
  for (let seed = 61; seed < 67; seed++) {
    // an Easy controller on the person's side against three Hard AIs: the weakest side loses, and fast
    const base = await opening(faction, minutes);
    const weak = { ...base, seed, skirmish: { ...(base as { skirmish: object }).skirmish, prelude: { ticks: minutes * MIN, difficulty: 'easy' } } } as SimSetup;
    const r = fastForward(weak, minutes * MIN).result;
    if (r !== undefined && !r.ok && r.code === 'wiped') return { seed, at: r.tick };
  }
  throw new Error(`no seed from 61 to 66 loses ${faction} before ${minutes}:00`);
}

describe('start in progress: the fast-forward and the handover', () => {
  it('hands over a side with structures, units, money and a rank at the chosen minute, and the AIs keep playing', async () => {
    const T = 5 * MIN;
    const armedOf = (w: World): number => w.objects().filter((o) => o.owner === 1 && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack')).length;
    const sideOf = (w: World) => ({
      objects: w.objects().filter((o) => o.owner === 1).map((o) => `${o.id} ${o.template.id}`).sort(),
      money: w.players[1]!.money,
      rank: w.players[1]!.rankLevel,
      sciences: [...w.players[1]!.sciences].sort(),
    });
    // Whether the side still has an army at 5:00 is the fights' outcome (some seeds lose it all), so the seed is the first from 61 whose AI has one. It is chosen on the reference, the same
    // match stopped at 5:00 with its handover a minute later, never on the handed-over world: a handover that loses units cannot make the test skip to another seed.
    let found: { setup: SimSetup; before: World } | null = null;
    for (let seed = 61; seed < 67 && found === null; seed++) {
      const unhanded = fastForward({ ...(await opening('u2050.FactionArgent', 6)), seed } as SimSetup, T);
      expect(unhanded.result).toMatchObject({ ok: true, tick: T });
      if (armedOf(unhanded.world) > 0) found = { setup: { ...(await opening('u2050.FactionArgent', 5)), seed } as SimSetup, before: unhanded.world };
    }
    if (found === null) throw new Error('no seed from 61 to 66 has an armed unit on the person\'s side at 5:00');
    expect(found.before.players[1]?.type).toBe('computer'); // the reference really is not handed over yet

    const { result, world: w } = fastForward(found.setup, T);
    expect(result).toMatchObject({ ok: true, tick: T, via: 'replay' });
    expect(w.tick).toBe(T);
    const me = w.players[1]!;
    const mine = w.objects().filter((o) => o.owner === 1);
    expect(me.type).toBe('human'); // the person's side is a human player again, not the computer player it was for the opening
    expect(me.difficulty).toBeNull();
    // one tick on both before comparing (a destroyed object leaves the list only in the next step); what either controller orders in that tick has not run yet
    w.step();
    found.before.step();
    expect(sideOf(w)).toEqual(sideOf(found.before)); // the handover takes nothing from the side
    expect(mine.filter((o) => o.template.kinds.includes('structure')).length).toBeGreaterThanOrEqual(4);
    expect(armedOf(w)).toBeGreaterThanOrEqual(1);
    expect(me.money).toBeGreaterThan(0);
    // slot 1 had a controller for the opening and none after it; the three AIs go on
    expect(ofAi(w, 1, 0)).toBeGreaterThan(40);
    for (let i = 0; i < 900; i++) w.step();
    expect(ofAi(w, 1, T)).toBe(0);
    expect(ofAi(w, 2, T) + ofAi(w, 3, T) + ofAi(w, 4, T)).toBeGreaterThan(3);
    // and the three others are still computer players
    expect([2, 3, 4].map((p) => w.players[p]?.type)).toEqual(['computer', 'computer', 'computer']);
  }, 240_000);

  it('turns down an opening that hands the person no armed unit, and the next seed hands over an army (Argent at 5:00 on seed 61 keeps its base and money and has lost its army)', async () => {
    const T = 5 * MIN;
    const setup = await opening('u2050.FactionArgent', 5);
    const armedOf = (w: World): number => w.objects().filter((o) => o.owner === 1 && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack')).length;
    const bare = fastForward(setup, T, true);
    expect(bare.result).toMatchObject({ ok: false, code: 'unarmed', tick: T });
    // not asked (a load, a replay, the last try), the same opening is handed over as it is
    const asIs = fastForward(setup, T);
    expect(asIs.result).toMatchObject({ ok: true, tick: T });
    expect(armedOf(asIs.world)).toBe(0);
    const wipes = [{ seed: setup.seed, ticks: T, at: T, unarmed: true }];
    const next = nextOpening({ ticks: T, difficulty: 'hard', seed: setup.seed }, wipes)!;
    const again = fastForward({ ...setup, seed: next.opening.seed } as SimSetup, T, needsArmy(wipes));
    expect(again.result).toMatchObject({ ok: true, tick: T });
    expect(armedOf(again.world)).toBeGreaterThanOrEqual(1);
  }, 240_000);

  it('hands over the rank and sciences the opening earned (minute 9, with the first seed from 61 whose four Hard AIs still have the person\'s side at 9:00: a Hard four-way match is chaos that any change to the fights moves, and a side overrun before the stage hands nothing over, which is the wiped case the test below covers; the person is Null Directive)', async () => {
    const T = 9 * MIN;
    let seen = 'no seed tried';
    for (let seed = 61; seed < 71; seed++) {
      const base = await opening('u2050.FactionNullDirective', 9);
      const { result, world: w } = fastForward({ ...base, seed } as SimSetup, T);
      if (result === undefined || !result.ok) { seen = `seed ${seed}: ${JSON.stringify(result)}`; continue; }
      expect(result).toMatchObject({ ok: true, tick: T, via: 'replay' });
      const me = w.players[1]!;
      expect(me.type).toBe('human');
      // a seed whose opening earned too little for this side (a defence that turns to aim moved the fights, so seed 61 now earns rank 1) is skipped like one that lost the side; a handover that
      // never carries rank would still fail all ten
      if (me.rankLevel < 2 || me.sciences.size < 1) { seen = `seed ${seed}: rank ${me.rankLevel}, ${me.sciences.size} sciences`; continue; }
      return;
    }
    throw new Error(`no seed from 61 to 70 keeps the person's side to 9:00 (last: ${seen})`);
  }, 300_000);

  it('a game with no opening is unchanged: the person is a human player with no controller', async () => {
    const base = await opening('u2050.FactionArgent', 5);
    const { prelude: _p, ...plain } = (base as unknown as { skirmish: Record<string, unknown> }).skirmish;
    const x = host();
    x.h.handle({ t: 'init', setup: { ...base, skirmish: plain } as SimSetup });
    const w = x.h.currentWorld as World;
    for (let i = 0; i < 600; i++) x.h.stepOnce(true);
    expect(w.players[1]?.type).toBe('human');
    expect(ofAi(w, 1, 0)).toBe(0);
  }, 60_000);

  it('a fast-forward that loses the person\'s side before the stage says wiped, and the page can ask again', async () => {
    const lost = await wipedSeed('u2050.FactionFray', 20);
    expect(lost.at).toBeLessThan(20 * MIN);
    expect(lost.at).toBeGreaterThan(MIN);
    // another seed, or a shorter stage, is a new init on the same host
    const again = host();
    again.h.handle({ t: 'init', setup: await opening('u2050.FactionFray', 5), restore: freshPlan(5 * MIN) });
    for (let i = 0; i < 1000 && again.h.isRestoring; i++) again.h.pump(i);
    expect(restoredOf(again.posted)).toMatchObject({ ok: true, tick: 5 * MIN });
  }, 300_000);
});

describe('start in progress: the quiet opening', () => {
  // every slot's losses: in the no-rush window the computer players shoot nothing outside their own ground (docs/decisions.md, "No rush: no shooting outside the own ground"), so the quiet opening loses nothing
  const lossesOf = (w: World): number => w.players.reduce((n, p) => n + (p?.losses ?? 0), 0);

  it('holds the AIs\' attacks until the handover: a fraction of the units are lost in 8 minutes that a plain opening fights through, and a longer no-rush window of the setup wins', async () => {
    const plain = fastForward(await opening('u2050.FactionArgent', 8), 8 * MIN);
    expect(lossesOf(plain.world)).toBeGreaterThan(0);
    const quiet = fastForward(await opening('u2050.FactionArgent', 8, {}, true), 8 * MIN);
    expect(quiet.result).toMatchObject({ ok: true, tick: 8 * MIN });
    expect(quiet.world.noRushTicks).toBe(8 * MIN);
    // the window holds the AIs' attacks: a computer player shoots out of its own ground nothing, and shoots on its own ground only what stands there (the base circle plus its margin,
    // combat/quietOpening.ts). An enemy that stands inside a computer's base is answered, so a few losses in the window are its defence; the attacks are held, and far fewer units die
    expect(lossesOf(quiet.world)).toBeLessThan(lossesOf(plain.world) / 2);
    expect(quiet.world.players[1]?.type).toBe('human');
    const longer = host();
    longer.h.handle({ t: 'init', setup: await opening('u2050.FactionFray', 3, { noRushTicks: 20 * MIN }, true) });
    expect((longer.h.currentWorld as World).noRushTicks).toBe(20 * MIN);
  }, 300_000);
});

describe('start in progress: the handed-over game is an ordinary game', () => {
  /** A new game's opening to `minutes`, then the person plays: one move order after 40 ticks, and `extra` more ticks. */
  async function played(faction: string, minutes: number, extra: number) {
    const setup = await opening(faction, minutes);
    const a = fastForward(setup, minutes * MIN);
    expect(a.result?.ok).toBe(true);
    a.h.handle({ t: 'control', action: 'resume' });
    if (extra > 0) {
      const units = a.world.objects().filter((o) => o.owner === 1 && o.slots.locomotion !== undefined).map((o) => o.id);
      expect(units.length).toBeGreaterThan(0);
      for (let i = 0; i < 40; i++) a.h.stepOnce(true);
      a.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: units, to: { x: 300, y: 300 } } });
      for (let i = 0; i < extra - 40; i++) a.h.stepOnce(true);
    }
    return { setup, a, state: saveOf(a) };
  }

  it('saved after the handover, it loads by checkpoint and by replay to the same hashes and plays on with the same hashes as the game that was never saved', async () => {
    // 4:00 is a multiple of 300 ticks: the hash list records the handed-over world at the handover tick, which the checkpoint of a later save is checked against
    for (const withState of [true, false]) {
      const { setup, a, state } = await played('u2050.FactionKiln', 4, 600);
      expect(state.tick).toBe(4 * MIN + 600);
      expect(state.log.filter((c) => c.source === 'player').length).toBe(1);
      expect(state.checkpoints.map((c) => c[0])).toContain(4 * MIN);
      const b = load(setup, planOf(state, withState));
      expect(b.result, withState ? 'checkpoint' : 'replay').toMatchObject({ ok: true, tick: 4 * MIN + 600, hash: state.hash, controllersHash: state.controllersHash, via: withState ? 'checkpoint' : 'replay' });
      expect(b.world.players[1]?.type).toBe('human');
      const straight: string[] = [];
      const loaded: string[] = [];
      for (let i = 0; i < 300; i++) {
        a.h.stepOnce(true); straight.push(hex(a.world.hash()));
        b.h.stepOnce(true); loaded.push(hex(b.world.hash()));
      }
      expect(loaded).toEqual(straight);
      expect(hex(b.world.controllersHash())).toBe(hex(a.world.controllersHash()));
    }
  }, 240_000);

  it('saved on the handover tick itself it loads by checkpoint (a world with no controller for slot 1) and by replay across the handover', async () => {
    for (const withState of [true, false]) {
      const { setup, a, state } = await played('u2050.FactionArgent', 3, 0);
      expect(state.tick).toBe(3 * MIN);
      const b = load(setup, planOf(state, withState));
      expect(b.result, withState ? 'checkpoint' : 'replay').toMatchObject({ ok: true, tick: 3 * MIN, hash: state.hash, controllersHash: state.controllersHash, via: withState ? 'checkpoint' : 'replay' });
      expect(b.world.players[1]?.type).toBe('human');
      for (let i = 0; i < 200; i++) { a.h.stepOnce(true); b.h.stepOnce(true); }
      expect(hex(b.world.hash())).toBe(hex(a.world.hash()));
    }
  }, 240_000);

  it('a report of the game replays: the setup builds the world, the logged player commands go in, and the handover happens in the step loop', async () => {
    const T = 3 * MIN;
    const setup = await opening('u2050.FactionArgent', 3);
    const a = fastForward(setup, T);
    a.h.handle({ t: 'control', action: 'resume' });
    const units = a.world.objects().filter((o) => o.owner === 1 && o.slots.locomotion !== undefined).map((o) => o.id);
    for (let i = 0; i < 20; i++) a.h.stepOnce(true);
    a.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: units, to: { x: 400, y: 400 } } });
    for (let i = 0; i < 100; i++) a.h.stepOnce(true);
    a.h.handle({ t: 'report', id: 1, pause: true });
    const report = a.posted.find((p) => p.t === 'report') as unknown as { tick: number; hash: string; commandLog: { tick: number; source: string; command: unknown }[] };
    expect(report.tick).toBe(T + 120);
    expect(report.commandLog.filter((c) => c.source === 'player')).toHaveLength(1);

    // the replay recipe of docs/formats/report.md: the same setup, a plain init (no restore plan), the logged player commands queued before the tick they ran on
    const r = host();
    r.h.handle({ t: 'init', setup });
    const wr = r.h.currentWorld as World;
    const byTick = new Map<number, typeof report.commandLog>();
    for (const c of report.commandLog.filter((c) => c.source === 'player')) byTick.set(c.tick, [...(byTick.get(c.tick) ?? []), c]);
    for (let t = 1; t <= report.tick; t++) {
      for (const c of byTick.get(t) ?? []) wr.enqueue(c.command as never, c.source as never);
      r.h.stepOnce(true);
    }
    expect(r.h.tick).toBe(report.tick);
    expect(hex(wr.hash())).toBe(report.hash);
    expect(wr.players[1]?.type).toBe('human');
  }, 240_000);
});
