// `power.blackout` (docs/components/blackout.md): the Null Directive's Blackout, below the scenario level. The behaviour on the real rules is in the scenarios
// `u2050/power/blackout-*.json` (run by tools/content/tests/blackout.scenario.test.ts); this file pins the gate, the ledger and who is told. Hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { HashWriter, SimEvent } from '../../src';
import { compileContent, eventVisibleTo } from '../../src';
import { BLACKOUT_CATEGORY, HackLedger } from '../../src/combat/hackLedger';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import { rulesetFromFiles } from '../../src';

/** A hash writer that records what it is given, so "writes nothing" is a fact. */
function recorder() {
  const out: string[] = [];
  const h = { u8: (n: number) => out.push(`u8:${n}`), u32: (n: number) => out.push(`u32:${n}`), str: (s: string) => out.push(`str:${s}`) } as unknown as HashWriter;
  return { h, out };
}

describe('the gate: the factory exists only for content that configures it', () => {
  it('the 2050 content registers power.blackout; a Zero Hour-shaped ruleset does not', () => {
    const real = compileContent(rulesetFromFiles(loadU2050Files()));
    expect(partsU2050(real).factories.map((f) => f.type)).toContain('power.blackout');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('power.blackout');
  });
});

describe('the ledger: one record per victim, moved to the later end, told once', () => {
  it('writes nothing to the hash while empty, and a Blackout\'s record is part of it while pending', () => {
    const l = new HackLedger();
    const empty = recorder();
    l.writeHash(empty.h);
    expect(empty.out).toEqual([]);
    l.addBlackout(450, 3, 1, 0);
    const one = recorder();
    l.writeHash(one.h);
    expect(one.out).toEqual(['u32:1', 'u32:450', 'u8:3', 'u8:1', `str:${BLACKOUT_CATEGORY}`]);
  });

  it('a second Blackout on the same victim moves the end later (and to the later launcher); an earlier end changes nothing; another victim has its own record', () => {
    const l = new HackLedger();
    l.addBlackout(450, 3, 1, 0);
    l.addBlackout(400, 3, 4, 0); // earlier: ignored
    expect(l.size).toBe(1);
    l.addBlackout(510, 3, 4, 0); // later: moved, now by 4
    expect(l.size).toBe(1);
    l.addBlackout(450, 2, 1, 0);
    expect(l.size).toBe(2);
    const r = recorder();
    l.writeHash(r.h);
    expect(r.out).toEqual(['u32:2', 'u32:450', 'u8:2', 'u8:1', `str:${BLACKOUT_CATEGORY}`, 'u32:510', 'u8:3', 'u8:4', `str:${BLACKOUT_CATEGORY}`]);
  });

  it('on the real rules each victim is told once, on the tick its power returns, and a hack\'s record still ends as hackEnded', () => {
    const g = u2050World(1);
    const world = g.world;
    const ledger = (world.services.combat as unknown as { runtime: { hacks: HackLedger } }).runtime.hacks;
    ledger.addBlackout(world.tick + 3, 2, 1, world.tick);
    ledger.add(world.tick + 3, 3, 1, 'power');
    g.run(2);
    expect(g.events.filter((e) => e.type === 'blackoutEnded' || e.type === 'hackEnded')).toEqual([]);
    g.run(2);
    expect(g.events.filter((e) => e.type === 'blackoutEnded')).toEqual([{ type: 'blackoutEnded', target: 2, by: 1, tick: 3 }]);
    expect(g.events.filter((e) => e.type === 'hackEnded')).toEqual([{ type: 'hackEnded', target: 3, by: 1, category: 'power', tick: 3 }]);
  });
});

describe('who is told', () => {
  it('both Blackout events go to every viewer, the ones in it or not (a superweapon launch is public)', () => {
    const started: SimEvent = { type: 'blackoutStarted', tick: 5, by: 1, victims: [2], durationTicks: 150 };
    const ended: SimEvent = { type: 'blackoutEnded', tick: 155, target: 2, by: 1 };
    const world = {} as never; // neither event reads the world
    for (const viewer of [1, 2, 3, 4]) {
      expect(eventVisibleTo(world, viewer, started), `started ${viewer}`).toBe(true);
      expect(eventVisibleTo(world, viewer, ended), `ended ${viewer}`).toBe(true);
    }
  });
});
