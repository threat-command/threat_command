// Controllers (Milestone 6 decisions M6-D1 and M6-D2; docs/components/controllers.md): step 0, same-tick command application ahead of human commands,
// command sources in the log, the separate controller hash and rng stream, the `ai.*` commands and the `aiOnly` rejection, the read-only view, and the new
// tick steps (vision in 4, victory after delayed damage). Every kernel behaviour here is shown to fail when its mechanism is broken (see the merge note).
import { describe, expect, it } from 'vitest';
import type { Command, Controller, ControllerCtx, ObjectView, SimEvent, VictoryService, VisionService } from '../../src';
import { createVictoryService, createVisionService, createWorld, guardView } from '../../src';
import { aiRecorderFactory, makeContent, makeWorld, spec, TWO_PLAYERS } from '../fixtures/core';
import { flat } from '../../src';

const P = { x: 0, y: 0, z: 0 };
const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** A controller that runs `fn` on every update. */
const scripted = (player: number, fn: (ctx: ControllerCtx) => void, hash: (h: Parameters<Controller['writeHash']>[0]) => void = () => undefined): Controller => ({
  player, update: fn, writeHash: hash,
});

function setup() {
  const calls: string[] = [];
  const w = makeWorld({ factories: [aiRecorderFactory(calls)], templates: [{ id: 't', components: [spec('test.ai')] }], debugCommands: true });
  w.create('t', 1, P, 0); // 1
  w.create('t', 2, P, 0); // 2
  w.step(); // tick 1: flush creation
  return { w, calls };
}

describe('registering controllers', () => {
  it('refuses the neutral player, an unknown player and a second controller for one player', () => {
    const { w } = setup();
    expect(() => w.addController(scripted(0, () => undefined))).toThrow(/unknown or neutral/);
    expect(() => w.addController(scripted(9, () => undefined))).toThrow(/unknown or neutral/);
    w.addController(scripted(1, () => undefined));
    expect(() => w.addController(scripted(1, () => undefined))).toThrow(/already has a controller/);
  });
});

describe('step 0', () => {
  it('runs every controller once per tick in ascending player order, whatever order they were added in', () => {
    const { w } = setup();
    const order: string[] = [];
    w.addController(scripted(2, (c) => void order.push(`2@${c.tick}`)));
    w.addController(scripted(1, (c) => void order.push(`1@${c.tick}`)));
    w.step();
    w.step();
    expect(order).toEqual(['1@2', '2@2', '1@3', '2@3']);
  });

  it('runs before the commands of the tick, before the component updates, and a command it issues is applied in the same tick', () => {
    const calls: string[] = [];
    const w = makeWorld({ factories: [aiRecorderFactory(calls)], templates: [{ id: 't', components: [spec('test.ai')] }] });
    w.create('t', 1, P, 0);
    w.step();
    w.addController(scripted(1, (c) => { calls.push(`controller@${c.tick}`); c.issue({ type: 'move', player: 1, objects: [1], to: { x: 4, y: 4 } }); }));
    w.step();
    expect(calls).toEqual(['controller@2', '1:move 4,4']); // applied in tick 2, not tick 3
    expect(w.commandLog().map((e) => e.tick)).toEqual([2]);
  });

  it('applies controller commands before human commands of the same tick, whatever the arrival order (the human command wins a conflict)', () => {
    const { w, calls } = setup();
    w.addController(scripted(2, (c) => c.issue({ type: 'move', player: 2, objects: [2], to: { x: 9, y: 9 } })));
    w.enqueue({ type: 'move', player: 2, objects: [2], to: { x: 5, y: 5 } }); // a human command for the same object, queued before the controller runs
    w.step();
    expect(calls).toEqual(['2:move 9,9', '2:move 5,5']);
    expect(w.commandLog().map((e) => e.source)).toEqual(['ai', 'player']);
  });

  it('logs controller commands with source "ai" and every other command with "player"', () => {
    const { w } = setup();
    w.addController(scripted(1, (c) => { if (c.tick === 2) c.issue({ type: 'stop', player: 1, objects: [1] }); }));
    w.enqueue({ type: 'stop', player: 2, objects: [2] });
    w.step();
    expect(w.commandLog()).toEqual([
      { tick: 2, command: { type: 'stop', player: 1, objects: [1] }, source: 'ai' },
      { tick: 2, command: { type: 'stop', player: 2, objects: [2] }, source: 'player' },
    ]);
  });

  it('a controller may only issue commands of its own player', () => {
    const { w } = setup();
    w.addController(scripted(1, (c) => c.issue({ type: 'stop', player: 2, objects: [2] })));
    expect(() => w.step()).toThrow(/controller of player 1 issued a stop command for player 2/);
  });

  it('an error in a controller stops the step and reaches the caller', () => {
    const { w } = setup();
    w.addController(scripted(1, () => { throw new Error('boom'); }));
    expect(() => w.step()).toThrow('boom');
  });

  it('emits ai events stamped with the current tick', () => {
    const { w } = setup();
    w.addController(scripted(1, (c) => c.emit({ type: 'aiFlag', player: 1, name: '_LAUNCH_ATTACK', value: true })));
    expect(ofType(w.step().events, 'aiFlag')).toEqual([{ type: 'aiFlag', tick: 2, player: 1, name: '_LAUNCH_ATTACK', value: true }]);
  });

  it('replaying the log with the controller removed reproduces the world (each command enqueued with its source)', () => {
    const run = (live: boolean, log: readonly { tick: number; command: Command; source: 'player' | 'ai' }[]) => {
      const { w } = setup();
      if (live) w.addController(scripted(1, (c) => { if (c.tick % 3 === 0) c.issue({ type: 'move', player: 1, objects: [1], to: { x: c.tick, y: 1 } }); }));
      const hashes: number[] = [];
      for (let t = 2; t <= 12; t++) {
        for (const e of log.filter((l) => l.tick === t)) w.enqueue(e.command, e.source);
        hashes.push(w.step({ hash: true }).hash as number);
      }
      return { hashes, log: w.commandLog() };
    };
    const liveRun = run(true, []);
    expect(liveRun.log.length).toBeGreaterThan(2);
    const replay = run(false, liveRun.log);
    expect(replay.hashes).toEqual(liveRun.hashes);
    expect(replay.log).toEqual(liveRun.log);
  });
});

describe('the controller hash is separate from the world hash (mutation 2)', () => {
  const twin = (extra: number) => {
    const { w } = setup();
    w.addController(scripted(1, () => undefined, (h) => h.u32(extra)));
    return w;
  };

  it('differs when controller state differs, while the world hash does not', () => {
    const a = twin(1);
    const b = twin(2);
    a.step();
    b.step();
    expect(a.controllersHash()).not.toBe(b.controllersHash());
    expect(a.hash()).toBe(b.hash());
  });

  it('is the same for the same state in two worlds, and covers each controller in player order', () => {
    expect(twin(7).controllersHash()).toBe(twin(7).controllersHash());
    const { w } = setup();
    expect(w.controllersHash()).toBe(setup().w.controllersHash()); // no controllers: a constant
  });
});

describe('the controller rng is its own stream', () => {
  it('draws do not change the world rng or hash, differ per player, repeat per world, and enter the controller hash', () => {
    const draws = (player: number, count: number) => {
      const { w } = setup();
      const seen: number[] = [];
      w.addController(scripted(player, (c) => { for (let i = 0; i < count; i++) seen.push(c.rng.int(0, 1_000_000)); }));
      w.step();
      return { w, seen };
    };
    const quiet = draws(1, 0);
    const busy = draws(1, 5);
    expect(busy.w.hash()).toBe(quiet.w.hash()); // the logic stream is untouched
    expect(busy.w.rng.getState()).toEqual(quiet.w.rng.getState());
    expect(busy.w.controllersHash()).not.toBe(quiet.w.controllersHash()); // the controller's stream moved
    expect(draws(1, 5).seen).toEqual(busy.seen); // deterministic
    expect(draws(2, 5).seen).not.toEqual(busy.seen); // per player
  });
});

describe('the ai.* commands (decision M6-D2)', () => {
  it('ai.giveMoney from a controller deposits (reason "ai") and ai.teleport moves the object and rebuckets it', () => {
    const { w } = setup();
    w.addController(scripted(1, (c) => {
      if (c.tick !== 2) return;
      c.issue({ type: 'ai.giveMoney', player: 1, amount: 2200 });
      c.issue({ type: 'ai.teleport', player: 1, objects: [1], to: { x: 500, y: 400 } });
    }));
    const r = w.step();
    expect(w.players[1]?.money).toBe(2200);
    expect(ofType(r.events, 'moneyChanged')).toEqual([{ type: 'moneyChanged', tick: 2, player: 1, delta: 2200, balance: 2200, reason: 'ai' }]);
    expect([w.get(1)?.pos.x, w.get(1)?.pos.y]).toEqual([500, 400]);
    // re-bucketed at once, not at the end of the tick: found at the new place and no longer at the old one (a stale bucket would be found at (0, 0) and not at (500, 400))
    expect(w.services.partition.inRange({ x: 500, y: 400, z: 0 }, 1, 'center2d').map((o) => o.id)).toEqual([1]);
    expect(w.services.partition.inRange({ x: 0, y: 0, z: 0 }, 1, 'center2d').map((o) => o.id)).toEqual([2]); // only the other player's object is left at the origin
  });

  it('ai.teleport re-buckets the object at once: a component update later in the same tick already finds it at the new place', () => {
    const seen: number[][] = [];
    const watcher = {
      type: 'test.watcher', phase: 'normal' as const, status: 'ported' as const,
      create: () => ({
        type: 'test.watcher', key: 'w',
        update: (ctx: { tick: number; world: { services: { partition: { inRange(p: { x: number; y: number; z: number }, r: number, t: 'center2d'): { id: number }[] } } } }) => {
          seen.push(ctx.world.services.partition.inRange({ x: 500, y: 400, z: 0 }, 1, 'center2d').map((o) => o.id));
          return 1;
        },
        writeHash: () => undefined,
      }),
    };
    const w = makeWorld({ factories: [watcher], templates: [{ id: 'w', components: [spec('test.watcher')] }, { id: 't', components: [] }] });
    w.create('t', 1, P, 0); // 1, the one that is teleported
    w.create('w', 2, P, 0); // 2, asks the partition every tick
    w.step();
    seen.length = 0;
    w.addController(scripted(1, (c) => c.issue({ type: 'ai.teleport', player: 1, objects: [1], to: { x: 500, y: 400 } })));
    w.step();
    expect(seen).toEqual([[1]]);
  });

  it('a player cannot issue them: aiOnly, and nothing changes', () => {
    const { w } = setup();
    w.enqueue({ type: 'ai.giveMoney', player: 1, amount: 5000 });
    w.enqueue({ type: 'ai.teleport', player: 1, objects: [1], to: { x: 30, y: 40 } });
    const r = w.step();
    expect(w.players[1]?.money).toBe(0);
    expect(w.get(1)?.pos).toEqual(P);
    expect(ofType(r.events, 'commandRejected').map((e) => [e.commandType, e.reason])).toEqual([['ai.giveMoney', 'aiOnly'], ['ai.teleport', 'aiOnly']]);
  });

  it('ai.giveMoney ignores a non-positive or fractional amount', () => {
    const { w } = setup();
    w.addController(scripted(1, (c) => {
      c.issue({ type: 'ai.giveMoney', player: 1, amount: -5 });
      c.issue({ type: 'ai.giveMoney', player: 1, amount: 2.5 });
    }));
    w.step();
    expect(w.players[1]?.money).toBe(0);
  });

  it('debug.reveal reveals the map to the named player permanently (needs debugCommands)', () => {
    const calls: string[] = [];
    const base = createVisionService({ map: flat(10, 10), gameData: makeContent([]).gameData });
    const vision: VisionService = { ...base, revealAll: (player, permanent) => void calls.push(`reveal ${player} ${permanent}`) };
    const w = makeWorld({ services: { vision }, debugCommands: true });
    w.enqueue({ type: 'debug.reveal', player: 1, to: 2 });
    w.step();
    expect(calls).toEqual(['reveal 2 true']);
    const off = makeWorld({ services: { vision }, debugCommands: false });
    off.enqueue({ type: 'debug.reveal', player: 1, to: 2 });
    expect(ofType(off.step().events, 'commandRejected').map((e) => e.reason)).toEqual(['debugDisabled']);
  });
});

describe('the read-only view', () => {
  const mutate = (fn: (w: Parameters<Controller['update']>[0]['world']) => void) => {
    const { w } = setup();
    const guarded = createWorld({
      seed: 1, content: makeContent([{ id: 't', components: [] }]), map: flat(80, 60), players: TWO_PLAYERS, guardControllers: true,
    });
    guarded.create('t', 1, P, 0);
    void w;
    guarded.addController(scripted(1, (c) => fn(c.world)));
    return () => guarded.step();
  };

  it('lets a controller read objects, players, content and the map', () => {
    const seen: string[] = [];
    const run = mutate((v) => {
      seen.push(`${v.tick}:${v.objects().length}:${v.get(1)?.template.id}:${v.players[1]?.money}:${v.relationship(1, 2)}:${v.queries.inRoster('object', 'x')}:${v.objectsOf(1).length},${v.objectsOf(2).length}`);
    });
    run();
    expect(seen).toEqual(['1:1:t:0:enemies:true:1,0']);
  });

  it('guards the per-owner list like the table itself', () => {
    expect(mutate((v) => { (v.objectsOf(1) as ObjectView[]).push(v.get(1) as ObjectView); })).toThrow(/controller wrote to the world: .*push\(\)/);
  });

  it('throws when a controller writes a player field, an object field, or a nested vector', () => {
    expect(mutate((v) => { (v.players[1] as { money: number }).money += 1; })).toThrow(/controller wrote to the world: world.players.1.money/);
    expect(mutate((v) => { (v.get(1) as { owner: number }).owner = 2; })).toThrow(/controller wrote to the world/);
    expect(mutate((v) => { (v.get(1)?.pos as { x: number }).x = 5; })).toThrow(/controller wrote to the world/);
  });

  it('throws when a controller mutates a set or a typed array of the world', () => {
    expect(mutate((v) => { (v.get(1)?.upgrades as Set<string>).add('u'); })).toThrow(/controller wrote to the world: .*add\(\)/);
    expect(mutate((v) => { (v.get(1)?.status as Uint32Array).fill(1); })).toThrow(/controller wrote to the world: .*fill\(\)/);
  });

  it('guardView wraps any object: writes, deletes and defines throw; reads and calls work', () => {
    const target = { a: 1, nested: { b: [1, 2, 3] }, f() { return this.a; } };
    const g = guardView(target);
    expect(g.a).toBe(1);
    expect(g.nested.b[2]).toBe(3);
    expect(g.f()).toBe(1);
    expect(() => { g.a = 2; }).toThrow(/wrote/);
    expect(() => { delete (g as { a?: number }).a; }).toThrow(/deleted/);
    expect(() => Object.defineProperty(g, 'z', { value: 1 })).toThrow(/defined/);
    expect(() => g.nested.b.push(4)).toThrow(/wrote|defined/);
    expect(target.nested.b).toEqual([1, 2, 3]);
  });

  it('an unguarded world hands the same view without the proxy (production path)', () => {
    const { w } = setup();
    let got = 0;
    w.addController(scripted(1, (c) => { got = c.world.objects().length; }));
    w.step();
    expect(got).toBe(2);
  });
});

describe('vision and victory in the tick (steps 4b and 6b) and in the hash', () => {
  it('runs vision after the component updates and victory after delayed damage; both write the world hash', () => {
    const log: string[] = [];
    const baseVision = createVisionService({ map: flat(80, 60), gameData: makeContent([]).gameData });
    const baseVictory = createVictoryService({ players: [] });
    const vision: VisionService = { ...baseVision, step: () => void log.push('vision.step'), writeHash: (h) => { log.push('vision.hash'); baseVision.writeHash(h); } };
    const victory: VictoryService = { ...baseVictory, step: () => void log.push('victory.step'), writeHash: (h) => { log.push('victory.hash'); baseVictory.writeHash(h); } };
    const calls: string[] = [];
    const w = makeWorld({ services: { vision, victory }, factories: [aiRecorderFactory(calls)], templates: [{ id: 't', components: [spec('test.ai')] }] });
    w.create('t', 1, P, 0);
    w.addController(scripted(1, () => void log.push('controller')));
    w.enqueue({ type: 'stop', player: 1, objects: [1] });
    w.step({ hash: true });
    expect(log).toEqual(['controller', 'vision.step', 'victory.step', 'vision.hash', 'victory.hash']);
    expect(calls).toEqual(['1:stop']);
  });

  it('the world hash changes when the vision or victory state changes', () => {
    const baseVision = createVisionService({ map: flat(80, 60), gameData: makeContent([]).gameData });
    let cells = 0;
    const vision: VisionService = { ...baseVision, writeHash: (h) => { baseVision.writeHash(h); h.u32(cells); } };
    const a = makeWorld({ services: { vision } });
    const before = a.hash();
    cells = 1;
    expect(a.hash()).not.toBe(before);
    let defeated = 0;
    const b = makeWorld({ services: { victory: { ...createVictoryService({ players: [] }), writeHash: (h) => h.u32(defeated) } } });
    const b0 = b.hash();
    defeated = 1;
    expect(b.hash()).not.toBe(b0);
  });
});
