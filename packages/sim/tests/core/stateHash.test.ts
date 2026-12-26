// The canonical state hash byte stream (plan 5.5, docs/components/state-hash.md) and the extra scheduler/command
// cases of WP-A acceptance criterion 1. The hash is derived here a second time, byte by byte, from the written spec.
import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS, DISABLED_WORDS, STATUS_WORDS } from '@threat-command/packs/sim';
import type { Command } from '../../src';
import { createSim, fnv1a32, registerGroupHandlers } from '../../src';
import { createRng } from '../../src/math/rng';
import { makeContent, makeWorld, newProbe, probeFactory, spec, aiRecorderFactory, TWO_PLAYERS } from '../fixtures/core';
import { flat } from '../../src';

/** Little-endian byte builder following docs/components/state-hash.md. */
class Bytes {
  readonly out: number[] = [];
  u32(v: number): this {
    for (let i = 0; i < 4; i++) this.out.push((v >>> (8 * i)) & 0xff);
    return this;
  }
  f64(v: number): this {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, v, true);
    for (let i = 0; i < 8; i++) this.out.push(dv.getUint8(i));
    return this;
  }
  u8(v: number): this {
    this.out.push(v & 0xff);
    return this;
  }
  zeros(n: number): this {
    for (let i = 0; i < n; i++) this.out.push(0);
    return this;
  }
  str(v: string): this {
    this.u32(v.length);
    for (let i = 0; i < v.length; i++) this.out.push(v.charCodeAt(i) & 0xff, v.charCodeAt(i) >>> 8);
    return this;
  }
}

/**
 * The vision and victory services' bytes for a world nobody looks in (docs/components/state-hash.md item 6): the grid size, then per real player the
 * permanent-reveal flag, the looker counts (u16 per cell) and the explored bytes, the pending unlooks, the objects' current looks; then the victory state.
 */
function visionAndVictory(b: Bytes, cellsX: number, cellsY: number, realPlayers: number): void {
  b.u32(cellsX).u32(cellsY).u32(40);
  for (let p = 0; p < realPlayers; p++) b.u8(0).zeros(2 * cellsX * cellsY).zeros(cellsX * cellsY);
  b.u32(0); // pending unlooks
  b.u32(0); // objects with a look
  b.u32(0).u32(0).u8(0).u32(0).u32(0); // victory: defeated mask, armed mask, over, end tick, winners
}

/**
 * One player's block, written from docs/components/state-hash.md item 3 with literal values: a fresh player (human, no money,
 * no power, no radar, no upgrades) holds no science and no purchase point (DEFAULT_GAME_DATA has no ranks).
 */
function playerBlock(b: Bytes, index: number): void {
  b.u32(index).u8(0); // index, type (0 human, 1 computer)
  b.f64(0).f64(0).f64(0); // money, energyProduction, energyConsumption
  b.u8(0); // brownOut
  b.u32(0).u32(0).u8(0); // radarCount, radarDisableProofCount, radarDisabled
  b.u32(0); // upgrades
  b.u32(0); // upgradesInProduction
  b.u32(0); // sciences (the engine's default rank table is empty, so a fresh player holds none)
  b.u32(1).f64(0).u32(0).f64(1); // rankLevel, skillPoints, sciencePurchasePoints, skillPointsModifier
  b.u32(0).u32(0); // kills, losses
}

describe('state hash stream', () => {
  it('an empty two-player world at tick 0 hashes exactly the bytes the spec lists', () => {
    const w = makeWorld({ seed: 9 });
    const b = new Bytes();
    b.u32(0); // tick
    for (const word of createRng(9).getState()) b.u32(word); // rng state, 4 words
    b.u32(3); // players: neutral + two
    for (let i = 0; i < 3; i++) playerBlock(b, i);
    b.u32(0); // object count (the phase 0 build assistant and resource manager stubs write no bytes of their own)
    visionAndVictory(b, 20, 15, 2); // 800 x 600 playable extent at the 40-unit partition cell
    expect(w.hash()).toBe(fnv1a32(Uint8Array.from(b.out)));
  });

  it('one object adds id, template index, owner, position, yaw, status words, condition words, component count, then per component its next-call tick and state', () => {
    const w2 = createSim({ seed: 9, content: makeContent([{ id: 't', components: [{ type: 'test.counter', key: 'c', config: { start: 7 } }] }]), map: flat(10, 10), players: TWO_PLAYERS, factories: [{ type: 'test.counter', phase: 'normal', status: 'ported', create: (_o, cfg) => ({ type: 'test.counter', key: 'c', writeHash: (h) => h.u32((cfg as { start: number }).start) }) }] });
    w2.create('t', 2, { x: 1.5, y: -2, z: 3 }, 0.25);
    const b = new Bytes();
    b.u32(0);
    for (const word of createRng(9).getState()) b.u32(word);
    b.u32(3);
    for (let i = 0; i < 3; i++) playerBlock(b, i);
    b.u32(1); // one object
    b.u32(1).u32(0).u32(2); // id, template index, owner
    b.f64(1.5).f64(-2).f64(3).f64(0.25);
    for (let i = 0; i < STATUS_WORDS; i++) b.u32(0);
    for (let i = 0; i < CONDITION_WORDS; i++) b.u32(0);
    for (let i = 0; i < DISABLED_WORDS; i++) b.u32(0); // disabled words
    b.f64(-1); // constructionPercent: CONSTRUCTION_COMPLETE
    b.u32(0).u32(0).u32(0); // producer, builder, containedBy (0 = none)
    b.u32(0); // object upgrades
    b.str(''); // command set (none)
    b.u32(1); // components
    b.f64(0); // nextCallTick of component 0 (created at tick 0)
    b.u32(7); // the component's own state
    visionAndVictory(b, 3, 3, 2); // the 100 x 100 extent is 3 x 3 cells
    expect(w2.hash()).toBe(fnv1a32(Uint8Array.from(b.out)));
  });

  it('player upgrades are hashed sorted, so insertion order does not matter', () => {
    const a = makeWorld();
    const b = makeWorld();
    a.players[1]!.upgrades.add('up.b');
    a.players[1]!.upgrades.add('up.a');
    b.players[1]!.upgrades.add('up.a');
    b.players[1]!.upgrades.add('up.b');
    expect(a.hash()).toBe(b.hash());
    b.players[1]!.upgrades.add('up.c');
    expect(a.hash()).not.toBe(b.hash());
  });

  it('kills and losses are hashed', () => {
    const a = makeWorld();
    const b = makeWorld();
    b.players[1]!.kills = 1;
    expect(a.hash()).not.toBe(b.hash());
  });
});

describe('scheduler order under heavier churn (mutation 2: swap-remove or insertion-order iteration breaks it)', () => {
  it('stays in ascending id order after destroying objects from the middle and creating new ones', () => {
    const probe = newProbe();
    const w = makeWorld({ factories: [probeFactory('c.normal', 'normal', probe)], templates: [{ id: 't', components: [spec('c.normal')] }] });
    for (let i = 0; i < 6; i++) w.create('t', 1, { x: i, y: 0, z: 0 }, 0);
    w.step();
    w.destroy(2);
    w.destroy(4);
    w.step();
    w.create('t', 1, { x: 9, y: 0, z: 0 }, 0); // id 7
    w.destroy(1);
    w.step();
    w.create('t', 1, { x: 10, y: 0, z: 0 }, 0); // id 8
    probe.calls.length = 0;
    w.step();
    expect(probe.calls.map((c) => c.split(':')[1])).toEqual(['3', '5', '6', '7', '8']);
    expect(w.objects().map((o) => o.id)).toEqual([3, 5, 6, 7, 8]);
  });

  it('shared-RNG consumers see the same draws in the same order after churn (state diverges if the order changes)', () => {
    const run = (): number[] => {
      const w = makeWorld({
        seed: 4,
        factories: [{ type: 'c.draw', phase: 'normal', status: 'ported', create: (obj) => ({ type: 'c.draw', key: 'd', update: () => { obj.pos.x = w.rng.int(0, 1000); return 1; }, writeHash: () => {} }) }],
        templates: [{ id: 't', components: [spec('c.draw')] }],
      });
      for (let i = 0; i < 6; i++) w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
      w.step();
      w.destroy(2);
      w.destroy(4);
      w.step();
      w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
      w.step();
      return w.objects().map((o) => o.pos.x);
    };
    expect(run()).toEqual(run());
    // Independent derivation: tick 1 draws once per object (ids 1-6); tick 2 draws for 1, 3, 5, 6 (2 and 4 are marked destroyed);
    // tick 3 draws for 1, 3, 5, 6 and the new 7. Each object keeps its last draw, always taken in ascending id order.
    const draws = createRng(4);
    const all = Array.from({ length: 15 }, () => draws.int(0, 1000));
    expect(run()).toEqual([all[10], all[11], all[12], all[13], all[14]]);
  });
});

describe('group command order', () => {
  it('move and attack-move go to the units nearest the goal first, ties by id', () => {
    const calls: string[] = [];
    const w = createSim({
      seed: 1,
      content: makeContent([{ id: 't', components: [spec('test.ai')] }]),
      map: flat(80, 60),
      players: TWO_PLAYERS,
      factories: [aiRecorderFactory(calls)],
    });
    const at = [300, 100, 200, 100, 500];
    at.forEach((x) => w.create('t', 1, { x, y: 0, z: 0 }, 0));
    const ids = w.objects().map((o) => o.id);
    w.enqueue({ type: 'move', player: 1, objects: ids, to: { x: 0, y: 0 } });
    w.step();
    // distances to the origin: id1 300, id2 100, id3 200, id4 100, id5 500 -> 2, 4 (tie by id), 3, 1, 5
    expect(calls).toEqual(['2:move 0,0', '4:move 0,0', '3:move 0,0', '1:move 0,0', '5:move 0,0']);
    calls.length = 0;
    w.enqueue({ type: 'attackMove', player: 1, objects: ids, to: { x: 1000, y: 0 } } satisfies Command);
    w.step();
    expect(calls.map((c) => c.split(':')[0])).toEqual(['5', '1', '3', '2', '4']);
    // a registered handler can be replaced: the dispatcher is a plain command handler
    registerGroupHandlers(w);
  });
});
