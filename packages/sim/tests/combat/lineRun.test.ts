// `lineRun` and the line-target order (FI-6a-10, docs/components/line-run.md) on the real 2050 content: the Comet's drawn-line bombing run. These tests pin what the scenario `comet-line` cannot:
// the impact points, the target off the line, the one damage rule (the sortie rule), the busy refusal, the verdicts, a checkpoint mid-run and the RNG stream.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, Vec2 } from '../../src';
import { LineRun } from '../../src/combat/lineRun';
import { weaponsOf } from '../../src/combat/slots';
import { jetControlOf } from '../../src/ai/jet';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import type { CommandDef } from '../../src';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Ability_CometLineRun';
const A: Vec2 = { x: 1000, y: 1000 };
const B: Vec2 = { x: 1400, y: 1000 };
const order = (w: ReturnType<typeof u2050World>, o: SimObject, pos?: Vec2, to?: Vec2, player = 1): void => {
  w.world.enqueue({ type: 'specialPower', player, objects: [o.id], power: POWER, ...(pos === undefined ? {} : { pos }), ...(to === undefined ? {} : { to }) } as never);
};
const impacts = (ev: readonly SimEvent[]) => ev.filter((e) => e.type === 'weaponDetonated' && (e as { weapon: string }).weapon === 'u2050.Weapon_CometLineRun') as unknown as { pos: Vec2; tick: number }[];
const rejected = (ev: readonly SimEvent[]) => ev.filter((e) => e.type === 'commandRejected') as unknown as { reason: string }[];
const health = (o: SimObject): number => o.slots.body!.health;
const running = (o: SimObject): boolean => (o.components.find((c) => c.type === 'lineRun') as LineRun).running();

const scene = (seed = 5, airfield = false) => {
  const w = u2050World(seed);
  if (airfield) {
    for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 500, 500]] as const) w.make(`u2050.${t}`, 1, x, y);
  }
  const comet = w.make('u2050.Comet', 1, 300, 1000);
  w.run(60);
  return { w, comet };
};

describe('the run', () => {
  it('drops 6 bombs within 10 of the evenly spaced points of the line, A first and B last', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    const ev = w.run(400);
    const hits = impacts(ev);
    expect(hits.length).toBe(6);
    hits.forEach((h, i) => {
      const x = 1000 + i * 80;
      expect(Math.hypot(h.pos.x - x, h.pos.y - 1000)).toBeLessThan(10);
    });
    expect(rejected(ev).length).toBe(0);
  });

  it('works on a slanted line too', () => {
    const { w, comet } = scene();
    order(w, comet, { x: 900, y: 900 }, { x: 1200, y: 1300 });
    const hits = impacts(w.run(500));
    expect(hits.length).toBe(6);
    hits.forEach((h, i) => {
      expect(Math.hypot(h.pos.x - (900 + (i * 300) / 5), h.pos.y - (900 + (i * 400) / 5))).toBeLessThan(10);
    });
  });

  it('a target on the line is hit and a target 50 off the line is untouched', () => {
    const { w, comet } = scene();
    const on = w.make('u2050.Mason', 2, 1240, 1000);
    const off = w.make('u2050.Mason', 2, 1240, 1050);
    const onBefore = health(on);
    const offBefore = health(off);
    order(w, comet, A, B);
    w.run(400);
    expect(on.slots.body === undefined || health(on) < onBefore || w.world.objects().indexOf(on) < 0).toBe(true);
    expect(health(off)).toBe(offBefore);
  });

  it('is refused every order (busy) until the end of the line, then free and sent home', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    w.run(5);
    expect(running(comet)).toBe(true);
    w.world.enqueue({ type: 'move', player: 1, objects: [comet.id], to: { x: 300, y: 300 } } as never);
    const ev = w.run(3);
    expect(rejected(ev).map((r) => r.reason)).toEqual(['busy']);
    w.run(260);
    expect(running(comet)).toBe(false);
    w.world.enqueue({ type: 'move', player: 1, objects: [comet.id], to: { x: 300, y: 300 } } as never);
    expect(rejected(w.run(3)).length).toBe(0);
  });

  it('one damage rule (the sortie rule): a Lumen firing during the run does nothing until the first bomb leaves, and hits the Comet after it', () => {
    const { w, comet } = scene();
    w.make('u2050.Lumen', 2, 1200, 1100);
    w.make('u2050.Lumen', 2, 1100, 900);
    const full = health(comet);
    order(w, comet, A, B);
    let dropped = false;
    let lowestBefore = full;
    let lowestInRun = full;
    for (let i = 0; i < 500; i++) {
      w.run(1);
      dropped = dropped || (weaponsOf(comet)!.shotsFired > 0);
      if (!dropped) lowestBefore = Math.min(lowestBefore, health(comet));
      else if (running(comet)) lowestInRun = Math.min(lowestInRun, health(comet));
    }
    expect(dropped).toBe(true);
    expect(lowestBefore).toBe(full); // the Lumens are in range of the line, and the Comet is covered until its first bomb leaves
    expect(lowestInRun).toBeLessThan(full); // a bomb has left and the run is still under way: the run gives it no shelter of its own
  });
});

describe('after the run', () => {
  it('the Comet goes home, lands and is loaded with six bombs again, and can run again', () => {
    const { w, comet } = scene(5, true);
    const rounds = (): number => weaponsOf(comet)!.ammoOf('secondary').remaining;
    expect(rounds()).toBe(6);
    order(w, comet, A, B);
    w.run(300);
    expect(rounds()).toBe(0);
    expect(w.until(() => rounds() === 6, 3000)).toBe(true);
    expect(comet.layer).toBe('ground');
    w.run(30);
    order(w, comet, A, B);
    expect(rejected(w.run(3))).toEqual([]);
    expect(running(comet)).toBe(true);
  });

  it('an ordinary sortie (attack order, one bomb) still sends the Comet home with the line-run bombs untouched', () => {
    const { w, comet } = scene(5, true);
    const target = w.make('u2050.Camp', 2, 1200, 1000);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [comet.id], target: target.id } as never);
    const ev = w.run(900);
    expect(ev.filter((e) => e.type === 'tookOff' || e.type === 'landed').length).toBeGreaterThan(0);
    expect(ev.filter((e) => e.type === 'landed').length).toBe(1);
    expect(weaponsOf(comet)!.ammoOf('secondary').remaining).toBe(6);
  });
});

describe('the verdicts', () => {
  const verdict = (w: ReturnType<typeof u2050World>, o: SimObject, pos?: Vec2, to?: Vec2): string | null =>
    powerTargetVerdict(w.world, o.owner, powerButton(w.world, o, POWER) as CommandDef, { ...(pos === undefined ? {} : { pos }), ...(to === undefined ? {} : { to }) }, o);

  it('a line up to 1600 long is allowed; 1601 and a zero-length line are not; a missing end is not', () => {
    const { w, comet } = scene();
    expect(verdict(w, comet, { x: 100, y: 1000 }, { x: 1700, y: 1000 })).toBeNull();
    expect(verdict(w, comet, { x: 100, y: 1000 }, { x: 1701, y: 1000 })).not.toBeNull();
    expect(verdict(w, comet, A, A)).not.toBeNull();
    expect(verdict(w, comet, A, undefined)).not.toBeNull();
  });

  it('a line longer than the cap is rejected by the command and starts nothing', () => {
    const { w, comet } = scene();
    order(w, comet, { x: 100, y: 1000 }, { x: 1701, y: 1000 });
    const ev = w.run(5);
    expect(rejected(ev).length).toBe(1);
    expect(running(comet)).toBe(false);
  });

  it('a line command with a string, NaN or Infinity coordinate is refused and the sim hash is unchanged by it', () => {
    const bad: unknown[] = [
      { pos: { x: '1000', y: 1000 }, to: B },
      { pos: A, to: { x: 1400, y: '1000' } },
      { pos: { x: NaN, y: 1000 }, to: B },
      { pos: A, to: { x: Infinity, y: 1000 } },
      { pos: A, to: { x: 1400, y: -Infinity } },
      { pos: A, to: null },
      { pos: A, to: 'far' },
    ];
    for (const b of bad) {
      const ref = scene();
      const w = scene();
      order(w.w, w.comet, (b as { pos: Vec2 }).pos, (b as { to: Vec2 }).to);
      const ev = w.w.run(5);
      ref.w.run(5);
      expect(rejected(ev).map((r) => r.reason), JSON.stringify(b)).toEqual(['invalidTarget']);
      expect(running(w.comet)).toBe(false);
      expect(w.w.world.hash()).toBe(ref.w.world.hash());
    }
  });

  it('a second order during the run is refused', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    w.run(5);
    expect(verdict(w, comet, A, B)).not.toBeNull();
  });
});

describe('the order format', () => {
  it('a power with no line (a Mantis perch) refuses a command that carries `to`', () => {
    const w = u2050World(5);
    const mantis = w.make('u2050.Mantis', 1, 100, 100);
    w.run(60);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [mantis.id], power: 'u2050.Ability_MantisPerch', to: { x: 5, y: 5 } } as never);
    expect(rejected(w.run(3)).length).toBe(1);
  });

  it('the same line order replays to the same hashes', () => {
    const hashes = (): string[] => {
      const { w, comet } = scene(11);
      order(w, comet, A, B);
      const out: string[] = [];
      for (let i = 0; i < 20; i++) {
        w.run(20);
        out.push(w.world.hash());
      }
      return out;
    };
    expect(hashes()).toEqual(hashes());
  });
});

describe('save and load', () => {
  const restored = (saved: unknown) => {
    const b = u2050World(5);
    b.world.restore(saved as never);
    return b;
  };

  it('mid-run: the restored world has the same hash and finishes the run with the same bombs', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    w.until(() => impacts(w.events).length >= 2, 400);
    expect(running(comet)).toBe(true);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    expect(b.world.hash()).toBe(w.world.hash());
    const a = impacts(w.run(300));
    const c = impacts(b.run(300));
    expect(a.length).toBeGreaterThan(0);
    expect(c.map((h) => h.pos)).toEqual(a.map((h) => h.pos));
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('on the approach: the restored world has the same hash and flies the same run', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    w.run(40);
    expect(running(comet)).toBe(true);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(impacts(b.run(400)).length).toBe(6);
  });

  it('a save without the run state is refused at restore (the line and the next bomb hang on it)', () => {
    const { w, comet } = scene();
    order(w, comet, A, B);
    w.until(() => impacts(w.events).length >= 2, 400);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof LineRun, field: 'next' } }))) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp)).toThrow(/the restored world hashes/);
    expect(jetControlOf(comet)).toBeDefined();
  });
});

describe('the component draws nothing from the logic RNG stream', () => {
  it('a Comet that flies the run leaves the stream where a Comet that only moves leaves it', () => {
    const state = (line: boolean): string => {
      const { w, comet } = scene(9);
      if (line) order(w, comet, A, B);
      else w.world.enqueue({ type: 'move', player: 1, objects: [comet.id], to: B } as never);
      w.run(400);
      return JSON.stringify((w.world.checkpoint() as unknown as { rng?: unknown }).rng ?? null);
    };
    expect(state(true)).toBe(state(false));
  });
});
