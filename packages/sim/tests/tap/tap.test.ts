// The Tap (docs/plans/2050-faction-identity.md section 5, docs/components/tap.md) on the real 2050 rules, and the gate that keeps it out of Zero Hour. The scenario files under
// packages/sim/scenarios/u2050/taps hold the timed behaviour; this file pins the verdicts, the limit, the hiding and the gate with the numbers written out by hand.
import { describe, expect, it } from 'vitest';
import { ENTER_COLLIDE_ACTIONS, ENTER_COLLIDE_KINDS, compileContent, rulesetFromFiles } from '../../src';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { partsU2050 } from '../../src/parts/u2050';
import { tapCount, tapOf } from '../../src/tap';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

const verdict = (hacker: SimObject, target: SimObject): string | null => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).validate('tap', target);
const place = (hacker: SimObject, target: SimObject): boolean => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute('tap', target);

describe('the gate: the Tap exists only for content that configures it', () => {
  it('the 2050 content registers `tap`; a Zero Hour-shaped ruleset registers nothing of it', () => {
    const real = partsU2050(compileContent(rulesetFromFiles(loadU2050Files())));
    expect(real.factories?.map((f) => f.type)).toContain('tap');
    const zh = partsU2050(compileContent(glaRuleset()));
    expect(zh.factories?.some((f) => f.type === 'tap')).toBe(false);
  });

  it('the new enter-collide kind is appended, so the three Zero Hour kinds keep their hashed index', () => {
    expect(ENTER_COLLIDE_KINDS).toEqual(['hijack', 'carBomb', 'sabotage', 'tap', 'latch']);
    expect(ENTER_COLLIDE_ACTIONS.tap).toBe('tapBuilding');
  });
});

describe('who may enter what', () => {
  it('a hacker takes an enemy structure, and refuses an enemy soldier, an own structure and a hacker that is already inside', () => {
    const w = u2050World(1);
    const cipher = w.make('u2050.Cipher', ARGENT, 100, 100);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 100);
    const levy = w.make('u2050.Levy', KILN, 500, 200);
    const hub = w.make('u2050.CommandHub', ARGENT, 100, 300);
    w.run(2);
    expect(verdict(cipher, furnace)).toBeNull();
    expect(verdict(cipher, levy)).toBe('invalidTarget');
    expect(verdict(cipher, hub)).toBe('invalidTarget');
    expect(place(cipher, furnace)).toBe(true);
    expect(verdict(cipher, furnace)).toBe('invalidTarget');
  });

  it('a Mite takes a Depot (it makes no power: it will draw 2 and slow it) as well as a Fusion Furnace', () => {
    const w = u2050World(1);
    const mite = w.make('u2050.Mite', ARGENT, 100, 100);
    const depot = w.make('u2050.Depot', KILN, 500, 100);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 200);
    w.run(2);
    expect(verdict(mite, depot)).toBeNull();
    expect(verdict(mite, furnace)).toBeNull();
  });

  it('a player holds three Taps and one per structure; two players may each tap the same structure', () => {
    const w = u2050World(1);
    const hackers = [100, 160, 220, 280].map((y) => w.make('u2050.Cipher', ARGENT, 100, y));
    const furnaces = [100, 160, 220, 280].map((y) => w.make('u2050.FusionFurnace', KILN, 500, y));
    w.run(2);
    expect(hackers.slice(0, 3).map((h, i) => place(h, furnaces[i] as SimObject))).toEqual([true, true, true]);
    expect(tapCount(w.world, ARGENT)).toBe(3);
    expect(verdict(hackers[3] as SimObject, furnaces[3] as SimObject)).toBe('maxSimultaneous');
    // the Fray Wire may tap what the Argent Ciphers tapped: one Tap per structure per player, not per structure
    const wire = w.make('u2050.Wire', FRAY, 100, 400);
    expect(verdict(wire, furnaces[0] as SimObject)).toBeNull();
    expect(place(wire, furnaces[0] as SimObject)).toBe(true);
    expect(tapCount(w.world, FRAY)).toBe(1);
    expect(tapCount(w.world, ARGENT)).toBe(3);
    // the Argent hacker already inside it cannot go in twice, and a fourth structure is still refused
    expect(verdict(hackers[0] as SimObject, furnaces[0] as SimObject)).toBe('invalidTarget');
  });
});

describe('what a hacker inside is', () => {
  it('hidden, out of the partition, and placed on the structure', () => {
    const w = u2050World(1);
    const splicer = w.make('u2050.Splicer', KILN, 100, 100);
    const depot = w.make('u2050.Depot', ARGENT, 500, 100);
    w.run(2);
    expect(tapOf(splicer)?.building).toBe(0);
    expect(place(splicer, depot)).toBe(true);
    w.run(1);
    expect(tapOf(splicer)?.building).toBe(depot.id);
    expect(splicer.pos.x).toBe(500);
    expect(splicer.pos.y).toBe(100);
    for (const s of ['noCollisions', 'masked', 'unselectable'] as const) expect(hasStatus(splicer.status, s), s).toBe(true);
    expect(w.world.services.partition.inRange({ x: 500, y: 100, z: 0 }, 5, 'center2d', (o) => o === splicer)).toEqual([]);
  });

  it('dies with its structure and is counted out of the limit', () => {
    const w = u2050World(1);
    const cipher = w.make('u2050.Cipher', ARGENT, 100, 100);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 100);
    w.run(2);
    place(cipher, furnace);
    expect(tapCount(w.world, ARGENT)).toBe(1);
    furnace.slots.body?.kill();
    w.run(3);
    expect(w.world.get(cipher.id)).toBeUndefined();
    expect(tapCount(w.world, ARGENT)).toBe(0);
    expect(w.events.filter((e) => e.type === 'tapEnded').map((e) => (e as { reason: string }).reason)).toEqual(['buildingLost']);
  });
});
