import { beforeAll, describe, expect, it } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { createSnapshotDecoder, SNAPSHOT_SIGHT_OBSCURED } from '@threat-command/sim';
import { ReplayService } from '../../src/replay/service';
import type { SaveStart } from '../../src/save/types';
import { freshPlan } from '../../src/sim/inProgress';
import type { FromSim, ReplayFinish, ReplayTape, SimSetup, ToSim } from '../../src/sim/protocol';
import { REPLAY_SEEK_MAX_TICKS, SimHost } from '../../src/sim/simHost';
import { SimClient, type WorkerLike } from '../../src/sim/client';
import { setup2050 } from '../save/fixtures2050';

const VERSION = 'replay-test';
const MAP = 'map-test';
const ID = 'match-test';
const HANDOVER = 11;
const END = 305;
const hex = (n: number): string => n.toString(16).padStart(8, '0');

function host(simVersion = VERSION, debugCommands = true) {
  const messages: FromSim[] = [];
  let dispatch = (_m: FromSim): void => undefined;
  const sim = new SimHost({ now: () => 0, simVersion, debugCommands }, (m) => { messages.push(m); dispatch(m); });
  const worker: WorkerLike = {
    postMessage: (m) => sim.handle(m), terminate: () => undefined,
    addEventListener: (t, fn) => { if (t === 'message') dispatch = (m) => (fn as (ev: { data: FromSim }) => void)({ data: m }); },
  };
  const latest = <T extends FromSim['t']>(type: T): Extract<FromSim, { t: T }> | undefined => messages.findLast((m) => m.t === type) as Extract<FromSim, { t: T }> | undefined;
  return { sim, messages, latest, worker };
}

// Worker turns and main-thread delivery are independent FIFO queues, as with a browser Worker.
function queuedTransport() {
  const requests: ToSim[] = [];
  const replies: FromSim[] = [];
  let receive: (msg: { data: FromSim }) => void = () => undefined;
  const sim = new SimHost({ now: () => 0, simVersion: VERSION, debugCommands: true }, (m) => { replies.push(m); });
  const worker: WorkerLike = {
    postMessage: (m) => { requests.push(m); }, terminate: () => undefined,
    addEventListener: (t, fn) => { if (t === 'message') receive = fn; },
  };
  const deliver = () => { for (const data of replies.splice(0)) receive({ data }); };
  const work = () => { for (const request of requests.splice(0)) sim.handle(request); };
  return { sim, client: new SimClient(worker, () => 0), replies, work, deliver };
}

let setup: SimSetup;
let finish: ReplayFinish;
let live: ReturnType<typeof host>;

beforeAll(async () => {
  const base = await setup2050();
  const { autopilot: _autopilot, ...sk } = base.skirmish!;
  setup = { ...base, skirmish: { ...sk, prelude: { ticks: HANDOVER, difficulty: 'hard', quiet: true } } };
  live = host();
  live.sim.handle({ t: 'init', setup, restore: freshPlan(HANDOVER), recording: { id: ID, mapHash: MAP } });
  live.sim.pump(0);
  expect(live.latest('restored')?.result).toMatchObject({ ok: true, tick: HANDOVER });
  for (const player of [1, 2]) {
    const building = live.latest('ready')!.skirmish!.players[player - 1]!.building!;
    live.sim.handle({ t: 'command', command: { type: 'debug.setUpgrade', player, objects: [building], upgrade: 'u2050.Upgrade_BaseStealth', on: true } });
  }
  live.sim.handle({ t: 'command', command: { type: 'setRetaliation', player: 1, on: true } });
  live.sim.stepOnce();
  live.sim.stepOnce();
  expect(live.sim.currentWorld?.players[1]?.retaliation).toBe(true);
  // Shorten the test through the same worker command ledger a developer game uses; the real 2050 victory service still decides the match.
  live.sim.handle({ t: 'qa', action: 'killStructures', player: 1 });
  live.sim.stepOnce();
  expect(live.latest('gameOver')).toMatchObject({ over: false, tick: 14 });
  expect(live.latest('replay.finished')).toBeUndefined();
  while (live.sim.tick < END - 1) live.sim.stepOnce(true);
  live.sim.handle({ t: 'qa', action: 'killStructures', player: 3 });
  live.sim.handle({ t: 'qa', action: 'killStructures', player: 4 });
  live.sim.stepOnce();
  const captured = live.latest('replay.finished');
  expect(captured).toBeDefined();
  finish = captured!.finish;
}, 30_000);

const open = (tape: ReplayTape = finish.tape, x = host(), mapHash = MAP) => {
  x.sim.handle({ t: 'init', setup, replay: { tape, mapHash }, recording: { id: 'not-a-new-match', mapHash } });
  return x;
};

function seek(x: ReturnType<typeof host>, tick: number) {
  x.sim.handle({ t: 'replay.seek', tick });
  for (let i = 0; i < 10 && x.latest('replay.status')?.state.phase === 'seeking'; i++) x.sim.pump(i);
  return x.latest('replay.status')?.state;
}

describe('finished 2050 skirmish replay', () => {
  it('captures the terminal tick once, after early defeat and terminal stats, not after watching on', () => {
    expect(finish).toMatchObject({ matchId: ID, winners: [2], tape: { tick: END }, setup: { seed: 61, skirmish: { prelude: { ticks: HANDOVER } } } });
    expect(finish.stats).toEqual(live.latest('gameOver')?.stats);
    expect(finish.tape.hash).toBe(hex(live.sim.currentWorld!.hash()));
    expect(finish.tape.controllersHash).toBe(hex(live.sim.currentWorld!.controllersHash()));
    expect(finish.tape.controllersHash).not.toBe('00000000');
    expect(Object.keys(finish.tape).sort()).toEqual(['checkpoints', 'contentHash', 'controllersHash', 'hash', 'log', 'mapHash', 'simVersion', 'tick']);
    live.sim.stepOnce();
    live.sim.stepOnce();
    expect(live.messages.filter((m) => m.t === 'replay.finished')).toHaveLength(1);
    expect(finish.tape.tick).toBe(END);
  });

  it('plays from tick zero, bounds seeks, rewinds across handover, and verifies both terminal hashes repeatedly', () => {
    const x = open();
    expect(x.latest('replay.status')?.state).toMatchObject({ phase: 'ready', tick: 0, paused: true, speed: 1, viewer: 1 });
    expect(x.sim.currentWorld?.players[1]?.type).toBe('computer');
    x.sim.handle({ t: 'replay.seek', tick: END });
    x.sim.pump(0);
    expect(x.sim.tick).toBe(REPLAY_SEEK_MAX_TICKS);
    expect(x.latest('replay.status')?.state.phase).toBe('seeking');
    x.sim.handle({ t: 'replay.seek', tick: HANDOVER - 1 }); // cancel the old target, before handover
    expect(x.sim.tick).toBe(0);
    x.sim.pump(1);
    expect(x.sim.tick).toBe(HANDOVER - 1);
    expect(x.sim.currentWorld?.players[1]?.type).toBe('computer');
    expect(seek(x, HANDOVER)).toMatchObject({ phase: 'ready', tick: HANDOVER, paused: true });
    expect(x.sim.currentWorld?.players[1]?.type).toBe('human');
    const expected = { phase: 'ended', tick: END, paused: true, verified: { hash: finish.tape.hash, controllersHash: finish.tape.controllersHash } };
    expect(seek(x, END + 500)).toMatchObject(expected);
    expect(seek(x, 0)).toMatchObject({ phase: 'ready', tick: 0 });
    expect(seek(x, END)).toMatchObject(expected);
    expect(x.messages.filter((m) => m.t === 'replay.finished' || m.t === 'gameOver')).toHaveLength(0);
  });

  it('does not change profile totals after playing a recorded match through its terminal tick', async () => {
    const store = new MemoryContentStore();
    const x = host();
    const client = new SimClient(x.worker, () => 0);
    const replays = new ReplayService({ store: async () => store, simVersion: VERSION,
      send: (control) => client.replayControl(control), stopMatch: () => undefined, warn: () => undefined });
    const start: SaveStart = { kind: '2050.skirmish', replayMatchId: ID, setup: {}, slots: [], map: { id: 'map', label: 'Map', logicHash: 'a'.repeat(64) } };
    client.onReplayStatus = (status) => replays.status(status);
    client.onReplayFinish = (completed) => replays.capture(start, completed);
    replays.capture(start, finish);
    const before = await replays.loadProfile();
    expect(before.history).toHaveLength(1);
    expect(before.factions).toEqual([{ faction: 'u2050.FactionArgent', general: null, played: 1, won: 0 }]);
    expect(before.generals).toEqual([{ faction: 'u2050.FactionArgent', general: 'standard', played: 1, won: 0 }]);
    const writes = store.writes;

    await replays.open(ID, async () => {
      await client.init(setup, undefined, { tape: replays.recording!.finish.tape, mapHash: MAP }, { id: 'not-a-new-match', mapHash: MAP });
    });
    expect(seek(x, END)).toMatchObject({ phase: 'ended', tick: END });
    replays.exit();
    expect(await replays.loadProfile()).toEqual(before);
    expect(store.writes).toBe(writes);
  });

  it('fails verification by name when the effective player setRetaliation command is dropped', () => {
    const log = finish.tape.log.filter((c) => c.source !== 'player' || c.command.type !== 'setRetaliation');
    expect(log).toHaveLength(finish.tape.log.length - 1);
    const x = open({ ...finish.tape, log });
    expect(seek(x, END)).toMatchObject({ phase: 'error', tick: 300, paused: true, message: 'Replay verification failed at tick 300: world checkpoint differs.' });
  });

  it('refuses separate version, rules, map and terminal AI hash mismatches', () => {
    expect(open(finish.tape, host('other')).latest('error')?.message).toContain('different version of the simulation');
    expect(open({ ...finish.tape, contentHash: 'wrong' }).latest('error')?.message).toContain('different game rules or overlays');
    expect(open(finish.tape, host(), 'wrong').latest('error')?.message).toContain('map of this replay has changed');
    expect(open(finish.tape, host(VERSION, false)).latest('error')?.message).toContain('developer orders');
    const x = open({ ...finish.tape, controllersHash: 'bad00000' });
    expect(seek(x, END)).toMatchObject({ phase: 'error', tick: END, message: `Replay verification failed at tick ${END}: final AI controller hash differs.` });
  });

  it('paces all four speeds, stops on pause and terminal, rejects mutations, and exits to a new live game', async () => {
    const x = host();
    const client = new SimClient(x.worker, () => 0);
    await client.init(setup, undefined, { tape: finish.tape, mapHash: MAP });
    let now = 0;
    for (const [speed, expected] of [[0.5, 0], [1, 1], [2, 2], [4, 4]] as const) {
      const from = x.sim.tick;
      client.replayControl({ t: 'replay.speed', speed });
      client.replayControl({ t: 'replay.pause', paused: false });
      x.sim.pump(now);
      x.sim.pump(now += 34);
      expect(x.sim.tick - from).toBe(expected);
      client.replayControl({ t: 'replay.pause', paused: true });
      x.sim.pump(now += 100);
      expect(x.sim.tick).toBe(from + expected);
    }
    const tick = x.sim.tick;
    const hash = x.sim.currentWorld?.hash();
    client.command({ type: 'setRetaliation', player: 1, on: true });
    client.applyOverlayStack([]);
    client.qaKillStructures(1);
    client.stepOnce();
    client.freezeAt(400);
    client.resume();
    x.sim.handle({ t: 'init', setup });
    x.sim.pump(now + 500);
    expect(x.sim.tick).toBe(tick);
    expect(x.sim.currentWorld?.hash()).toBe(hash);
    expect(await client.saveState()).toMatchObject({ world: false, checkpointError: 'a replay is read-only' });
    expect(seek(x, END - 1)).toMatchObject({ tick: END - 1 });
    client.replayControl({ t: 'replay.pause', paused: false });
    x.sim.pump(now += 510);
    x.sim.pump(now += 34);
    x.sim.pump(now += 34);
    expect(x.latest('replay.status')?.state).toMatchObject({ phase: 'ended', tick: END, paused: true });
    client.replayControl({ t: 'replay.exit' });
    expect(x.sim.currentWorld).toBeNull();
    await client.init(setup);
    client.stepOnce();
    expect(x.sim.tick).toBe(1);
    expect((await client.saveState()).world).toBe(true);
  });

  it('drops queued replay tick and status after Exit before initializing a live world', async () => {
    const x = queuedTransport();
    const opening = x.client.init(setup, undefined, { tape: finish.tape, mapHash: MAP });
    x.work(); x.deliver();
    await opening;
    const ticks: number[] = [];
    const statusTicks: number[] = [];
    x.client.onTick = (tick) => ticks.push(tick);
    x.client.onReplayStatus = ({ tick }) => statusTicks.push(tick);
    x.client.replayControl({ t: 'replay.pause', paused: false });
    x.work();
    x.sim.pump(0); x.sim.pump(34);
    expect(x.replies.map((m) => m.t)).toEqual(['replay.status', 'tick', 'replay.status']);

    // Both answers are already in flight when Exit clears the snapshot decoder.
    const saved = x.client.saveState();
    const reported = x.client.report(false);
    x.work();
    x.client.replayControl({ t: 'replay.exit' });
    const starting = x.client.init(setup);
    x.deliver();
    expect(ticks).toEqual([]);
    expect(statusTicks).toEqual([]);
    expect(x.client.store.cur.size).toBe(0);
    await expect(saved).resolves.toMatchObject({ world: false, checkpointError: 'a replay is read-only' });
    await expect(reported).resolves.toMatchObject({ t: 'report', world: false, commandLog: [] });

    x.work(); x.deliver();
    await expect(starting).resolves.toMatchObject({ contentHash: finish.tape.contentHash });
    expect(ticks).toEqual([0]);
    expect(x.client.store.prev.size).toBe(0);
    expect(x.client.paused).toBe(false);
  });

  it('acknowledges Exit even when replay init was rejected before it built a world', async () => {
    const x = queuedTransport();
    const opening = x.client.init(setup, undefined, { tape: { ...finish.tape, simVersion: 'unsupported' }, mapHash: MAP });
    x.work(); x.deliver();
    await expect(opening).rejects.toThrow('different version of the simulation');
    x.client.replayControl({ t: 'replay.exit' });
    x.work();
    expect(x.replies.map((m) => m.t)).toEqual(['replay.closed']);
    const starting = x.client.init(setup);
    x.work(); x.deliver();
    await expect(starting).resolves.toMatchObject({ contentHash: finish.tape.contentHash });
    expect(x.client.store.tick).toBe(0);
  });

  it('refreshes paused player views and Everything without changing the world or carrying old fog or interpolation', async () => {
    const x = host();
    const client = new SimClient(x.worker, () => 0);
    await client.init(setup, undefined, { tape: finish.tape, mapHash: MAP });
    const shieldTick = HANDOVER + 2;
    seek(x, shieldTick);
    const hash = x.sim.currentWorld?.hash();
    for (const viewer of [2, null, 1] as const) {
      client.replayControl({ t: 'replay.viewer', viewer });
      const shot = x.latest('tick')!;
      const decoded = createSnapshotDecoder().decode(shot.buffer);
      expect(x.latest('replay.status')?.state).toMatchObject({ viewer, tick: shieldTick, paused: true });
      expect(client.store.prev.size).toBe(0);
      expect(client.drainEvents()).toEqual([]);
      expect(x.sim.currentWorld?.hash()).toBe(hash);
      if (viewer === null) {
        expect(client.store.shroud).toBeNull();
        expect(decoded.count).toBe(x.sim.currentWorld!.objects().length);
        expect([...decoded.sight]).not.toContain(SNAPSHOT_SIGHT_OBSCURED);
        expect(shot.shields?.every((m) => m.kind === 'cleared')).toBe(true);
      } else {
        expect(client.store.shroud).not.toBeNull();
        expect(shot.shields?.some((m) => m.owner === viewer && m.kind === 'friend')).toBe(true);
        expect(shot.shields?.some((m) => m.owner !== viewer && m.kind === 'enemy')).toBe(true);
      }
    }
  });
});

// Ways to win: a match ended by a surrender. Players 3 and 4 fall first, so the surrender of player 1 leaves player 2 alone and ends the match on that tick.
describe('surrendered 2050 skirmish replay', () => {
  let surrendered: { finish: ReplayFinish; over: Extract<FromSim, { t: 'gameOver' }> };

  beforeAll(async () => {
    const base = await setup2050();
    const { autopilot: _autopilot, ...sk } = base.skirmish!;
    const x = host();
    x.sim.handle({ t: 'init', setup: { ...base, skirmish: { ...sk, prelude: { ticks: HANDOVER, difficulty: 'hard', quiet: true } } }, restore: freshPlan(HANDOVER), recording: { id: 'match-surrender', mapHash: MAP } });
    x.sim.pump(0);
    expect(x.latest('restored')?.result).toMatchObject({ ok: true, tick: HANDOVER });
    x.sim.handle({ t: 'qa', action: 'killStructures', player: 3 });
    x.sim.handle({ t: 'qa', action: 'killStructures', player: 4 });
    x.sim.stepOnce();
    expect(x.latest('replay.finished')).toBeUndefined();
    x.sim.handle({ t: 'command', command: { type: 'surrender', player: 1 } });
    x.sim.stepOnce();
    const over = x.latest('gameOver');
    const captured = x.latest('replay.finished');
    expect(captured).toBeDefined();
    surrendered = { finish: captured!.finish, over: over! };
  }, 30_000);

  it('records the surrender as a player command and ends the match on that tick with cause surrender', () => {
    const { finish, over } = surrendered;
    expect(over).toMatchObject({ over: true, winners: [2], cause: 'surrender' });
    expect(finish).toMatchObject({ matchId: 'match-surrender', winners: [2], cause: 'surrender', tape: { tick: over.tick } });
    expect(finish.tape.log).toContainEqual(expect.objectContaining({ source: 'player', command: { type: 'surrender', player: 1 } }));
  });

  it('replays the surrender, verifies the same hashes and reaches the same winner', () => {
    const { finish } = surrendered;
    const x = open(finish.tape);
    expect(seek(x, finish.tape.tick)).toMatchObject({
      phase: 'ended', tick: finish.tape.tick, paused: true, verified: { hash: finish.tape.hash, controllersHash: finish.tape.controllersHash },
    });
    const victory = x.sim.currentWorld!.services.victory;
    expect(victory.isDefeated(1)).toBe(true);
    expect(victory.winners()).toEqual([2]);
    expect(x.messages.filter((m) => m.t === 'replay.finished')).toHaveLength(0);
  });
});
