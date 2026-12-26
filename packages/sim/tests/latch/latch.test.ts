// The Tick's Latch (docs/components/latch.md) on the real 2050 rules, and the gate that keeps it out of Zero Hour. The scenarios tick-latch*.json under packages/sim/scenarios/u2050/units/fray hold the
// timed behaviour end to end; this file pins the verdicts, the hiding, the ride, the way out by every road and the gate, with the numbers written out by hand.
import { describe, expect, it } from 'vitest';
import { ENTER_COLLIDE_ACTIONS, ENTER_COLLIDE_KINDS, compileContent, rulesetFromFiles } from '../../src';
import type { SimObject } from '../../src';
import { DAMAGE_UNRESISTABLE, DEATH_NORMAL, makeDamageInfo } from '../../src/combat/damage';
import { disableUntil, disablesOf } from '../../src/combat/timedDisable';
import { hasStatus } from '../../src/core/status';
import { latchOf } from '../../src/latch';
import { partsU2050 } from '../../src/parts/u2050';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const POWER = 'u2050.Ability_TickLatch';

const infiltrate = (tick: SimObject) => tick.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>;
const verdict = (tick: SimObject, target: SimObject): string | null => infiltrate(tick).validate('latch', target);
const latch = (tick: SimObject, target: SimObject): boolean => infiltrate(tick).execute('latch', target);
const hacked = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const kill = (w: U2050World, o: SimObject): void => {
  w.world.kill(o.id, { damage: makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_NORMAL, amount: 0 }), killer: null });
};

describe('the gate: the Latch exists only for content that configures it', () => {
  it('the 2050 content registers `latch`; a Zero Hour-shaped ruleset registers nothing of it', () => {
    const real = partsU2050(compileContent(rulesetFromFiles(loadU2050Files())));
    expect(real.factories?.map((f) => f.type)).toContain('latch');
    const zh = partsU2050(compileContent(glaRuleset()));
    expect(zh.factories?.some((f) => f.type === 'latch')).toBe(false);
  });

  it('the new enter-collide kind is appended, so the Zero Hour kinds and the Tap keep their hashed index', () => {
    expect(ENTER_COLLIDE_KINDS).toEqual(['hijack', 'carBomb', 'sabotage', 'tap', 'latch']);
    expect(ENTER_COLLIDE_ACTIONS.latch).toBe('latchOnto');
  });
});

describe('who may be latched onto', () => {
  it('an enemy ground vehicle is taken; an own vehicle, an enemy soldier, an enemy structure and an aircraft are refused', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    const own = w.make('u2050.Bandit', FRAY, 300, 200);
    const levy = w.make('u2050.Levy', KILN, 300, 300);
    const furnace = w.make('u2050.FusionFurnace', KILN, 500, 100);
    const flint = w.make('u2050.Flint', KILN, 300, 400);
    w.run(2);
    expect(verdict(tick, rigger)).toBeNull();
    expect(verdict(tick, own)).toBe('invalidTarget');
    expect(verdict(tick, levy)).toBe('invalidTarget');
    expect(verdict(tick, furnace)).toBe('invalidTarget');
    expect(verdict(tick, flint)).toBe('invalidTarget');
  });

  it('a vehicle carries one Tick, and a Tick that holds one vehicle takes no second', () => {
    const w = u2050World(1);
    const a = w.make('u2050.Tick', FRAY, 100, 100);
    const b = w.make('u2050.Tick', FRAY, 100, 140);
    const r1 = w.make('u2050.Rigger', KILN, 300, 100);
    const r2 = w.make('u2050.Rigger', KILN, 300, 200);
    w.run(2);
    expect(latch(a, r1)).toBe(true);
    expect(verdict(b, r1)).toBe('invalidTarget');
    expect(verdict(a, r2)).toBe('invalidTarget');
    expect(verdict(b, r2)).toBeNull();
  });

  it('a vehicle in its owner\'s Faraday field is refused, and one outside it is taken', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    w.make('u2050.Static', KILN, 500, 500);
    const inside = w.make('u2050.Rigger', KILN, 540, 500);
    const outside = w.make('u2050.Rigger', KILN, 1100, 1100);
    w.run(30); // the field sweeps
    expect(verdict(tick, inside)).toBe('invalidTarget');
    expect(verdict(tick, outside)).toBeNull();
  });
});

describe('while the Tick holds', () => {
  it('it rides at the vehicle\'s place, hidden from every scan and every weapon, but not unselectable (its owner can still pick it)', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    expect(latch(tick, rigger)).toBe(true);
    expect(latchOf(tick)?.vehicle).toBe(rigger.id);
    expect(hasStatus(tick.status, 'masked')).toBe(true);
    expect(hasStatus(tick.status, 'noCollisions')).toBe(true);
    expect(hasStatus(tick.status, 'unselectable')).toBe(false);
    expect(w.world.services.partition.inRange({ x: 300, y: 100, z: 0 }, 60, 'center2d').map((o) => o.id)).not.toContain(tick.id);
    rigger.pos.x = 420;
    rigger.pos.y = 260;
    w.run(2);
    expect(tick.pos.x).toBe(420);
    expect(tick.pos.y).toBe(260);
  });

  it('the vehicle is disabled from the clamp, and an order to the Tick does nothing', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    expect(hacked(rigger)).toBe(false);
    latch(tick, rigger);
    expect(hacked(rigger)).toBe(true);
    w.world.enqueue({ type: 'move', player: FRAY, objects: [tick.id], to: { x: 900, y: 900 } }, 'player');
    w.run(30);
    expect(tick.pos.x).toBe(rigger.pos.x);
    expect(tick.pos.y).toBe(rigger.pos.y);
  });

  it('a Tick that is not latched has no Detonate, and no attack: it stands beside an enemy and nothing blows', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 300, 100);
    const rigger = w.make('u2050.Rigger', KILN, 320, 100);
    w.run(90);
    expect(hp(tick)).toBe(135);
    expect(hp(rigger)).toBe(330);
    expect(latchOf(tick)?.targetVerdict(POWER, {})).toBe('invalidTarget');
    expect(latchOf(tick)?.initiate(POWER, {})).toBe(false);
  });
});

describe('the ways the hold ends', () => {
  it('Detonate blows the Tick: it is gone, the vehicle is hit for the blast (270 of 330) and is free', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    latch(tick, rigger);
    expect(latchOf(tick)?.targetVerdict(POWER, {})).toBeNull();
    expect(latchOf(tick)?.initiate(POWER, {})).toBe(true);
    w.run(10);
    expect(w.world.get(tick.id)).toBeUndefined();
    expect(hp(rigger)).toBe(60);
    expect(hacked(rigger)).toBe(false);
    expect(disablesOf(w.world)?.size).toBe(0);
  });

  it('a hold ends by itself after 15 seconds (450 ticks), not before', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    const at = w.world.tick;
    latch(tick, rigger);
    expect(latchOf(tick)?.until).toBe(at + 450);
    w.run(440);
    expect(w.world.get(tick.id)).toBeDefined();
    expect(hacked(rigger)).toBe(true);
    w.run(20);
    expect(w.world.get(tick.id)).toBeUndefined();
    expect(hacked(rigger)).toBe(false);
  });

  it('the vehicle dying blows the Tick where it was: a bystander beside the wreck is hit', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    const bystander = w.make('u2050.Ember', KILN, 320, 110);
    w.run(2);
    const before = hp(bystander);
    latch(tick, rigger);
    kill(w, rigger);
    w.run(15);
    expect(w.world.get(tick.id)).toBeUndefined();
    expect(hp(bystander)).toBeLessThan(before);
  });

  it('a Tick that dies by any other road lets the vehicle go, and its blast does not fire (no attack when not latched)', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    latch(tick, rigger);
    expect(hacked(rigger)).toBe(true);
    // a free Tick shot dead makes no blast, because the blast needs the latched (masked) status
    const free = w.make('u2050.Tick', FRAY, 600, 600);
    const near = w.make('u2050.Rigger', KILN, 620, 600);
    kill(w, free);
    w.run(15);
    expect(hp(near)).toBe(330);
    // the latched Tick is killed from outside: the hold is released at once
    kill(w, tick);
    w.run(2);
    expect(hacked(rigger)).toBe(false);
  });

  it('a vehicle that passes to the Tick\'s side lets the Tick off alive beside it, and the vehicle is free', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    latch(tick, rigger);
    w.world.changeOwner(rigger, FRAY, 'hijack');
    w.run(3);
    expect(w.world.get(tick.id)).toBeDefined();
    expect(hp(tick)).toBe(135);
    expect(hasStatus(tick.status, 'masked')).toBe(false);
    expect(latchOf(tick)?.vehicle).toBe(0);
    expect(hacked(rigger)).toBe(false);
  });

  it('a later disable of the same type that someone else put on the vehicle outlives the Tick\'s own end', () => {
    const w = u2050World(1);
    const tick = w.make('u2050.Tick', FRAY, 100, 100);
    const rigger = w.make('u2050.Rigger', KILN, 300, 100);
    w.run(2);
    latch(tick, rigger);
    disableUntil(w.world, rigger, 'hacked', w.world.tick + 2000);
    latchOf(tick)?.initiate(POWER, {});
    w.run(10);
    expect(w.world.get(tick.id)).toBeUndefined();
    expect(hacked(rigger)).toBe(true);
  });
});

describe('the logic RNG stream', () => {
  const stream = (w: U2050World): string => w.world.rng.getState().join(',');

  it('a free Tick beside an enemy vehicle leaves the stream where the same world without the latch leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, strip ? (files) => {
        const objects = files['objects']!.entries as { id: string; components: { type: string }[] }[];
        const t = objects.find((o) => o.id === 'u2050.Tick')!;
        t.components = t.components.filter((c) => c.type !== 'latch');
      } : undefined);
      w.make('u2050.Tick', FRAY, 300, 300);
      w.make('u2050.Rigger', KILN, 340, 300);
      w.run(300);
      return stream(w);
    };
    expect(state(false)).toBe(state(true));
  });

  it('a hold that has not ended draws nothing over 300 ticks', () => {
    const w = u2050World(9);
    const tick = w.make('u2050.Tick', FRAY, 300, 300);
    const rigger = w.make('u2050.Rigger', KILN, 340, 300);
    w.run(2);
    latch(tick, rigger);
    const before = stream(w);
    w.run(300);
    expect(latchOf(tick)?.vehicle).toBe(rigger.id);
    expect(stream(w)).toBe(before);
  });
});
