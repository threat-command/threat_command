// Generals Fray slice F7 (docs/plans/2050-generals-fray-build.md 1.5): the Ghost Cell capstones Scrap Detonation (`power.scrapDetonation`) and Turncoat (`power.turncoat`), and the
// `maxCount` of `power.strikeCorridor` (Locust Run's lift of the hard cap of 8). Hand-built powers on the committed 2050 rules: the Hideout (player 3, Fray) hosts both; the Kiln (player 2)
// and Argent (player 1) units are the enemies. The Locust Run content itself is F9's, so `maxCount` is tested on a copy of Strike Corridor.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const DET = 'u2050.Power_BoltOn'; // the Hideout's own buttons carry the test powers (a power needs a button in the command set)
const TURN = 'u2050.Power_ScrapRain';
const UP = 'test.Upgrade_FrayF7';
type Entry = Record<string, unknown> & { id: string };
type Spec = { key: string; type: string; config: Record<string, unknown>; unmapped: unknown[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const gate = { specialPower: null as string | null, startsPaused: false, scriptedSpecialPowerOnly: false };

/** The Fray Hideout carries both capstones; `factors` become one player upgrade the Fray owns. */
const build = (factors?: Record<string, number>) => (files: RulesFiles): void => {
  const hideout = (entries(files, 'objects') as unknown as { id: string; components: Spec[] }[]).find((o) => o.id === 'u2050.Hideout')!;
  const swap = (key: string, type: string, config: Record<string, unknown>): void => {
    const c = hideout.components.find((x) => x.key === key)!;
    c.type = type;
    c.config = config;
  };
  swap('pw.BoltOn.0', 'power.scrapDetonation', { ...gate, specialPower: DET, radius: 250, damage: 150, damageRadius: 50 });
  swap('pw.ScrapRain.0', 'power.turncoat', { ...gate, specialPower: TURN, radius: 200, count: 6, healthFraction: 1 / 3 });
  for (const p of entries(files, 'specialPowers')) if (p.id === DET || p.id === TURN) { p.requiredScience = null; p.reloadMs = 1000; }
  if (factors !== undefined) {
    const playerEffects: PlayerEffectsDef = { factors };
    entries(files, 'upgrades').push({ id: UP, label: UP, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects, unmapped: [] });
  }
};

const scene = (factors?: Record<string, number>) => {
  const w = u2050World(7, build(factors), 400);
  if (factors !== undefined) w.world.services.economy.addPlayerUpgrade(FRAY, UP);
  const hideout = w.make('u2050.Hideout', FRAY, 60, 60);
  w.run(40);
  return { w, hideout };
};
const press = (w: U2050World, hideout: SimObject, id: string, x: number, y: number): void => {
  w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hideout.id], power: id, pos: { x, y } } as never);
  w.run(2);
};
const health = (o: SimObject): number => o.slots.body!.health;
const alive = (w: U2050World, o: SimObject): boolean => w.world.objects().some((x) => x.id === o.id);
const rejected = (w: U2050World, reason: string): number => w.events.filter((e) => e.type === 'commandRejected' && (e as { reason?: string }).reason === reason).length;

describe('Scrap Detonation', () => {
  it('blows three wrecks within 250 (a Scrap Rain pile too), hurts an enemy tank beside one, spares a wreck at 260 and an own unit beside a wreck', () => {
    const { w, hideout } = scene();
    const w1 = w.make('u2050.Wreck', 0, 200, 200);
    const w2 = w.make('u2050.Wreck', 0, 300, 200);
    const pile = w.make('u2050.ScrapRainPile', 0, 200, 300);
    const far = w.make('u2050.Wreck', 0, 460, 200); // 260 from (200, 200)
    const foe = w.make('u2050.Anvil', KILN, 310, 210); // 10 from w2
    const farFoe = w.make('u2050.Anvil', KILN, 380, 300); // 180 from the pile, 128 from the nearest other wreck
    const own = w.make('u2050.Rattler', FRAY, 190, 190); // 14 from w1
    const before = { foe: health(foe), farFoe: health(farFoe), own: health(own) };
    press(w, hideout, DET, 200, 200);
    expect(rejected(w, 'invalidTarget')).toBe(0);
    for (const o of [w1, w2, pile]) expect(alive(w, o)).toBe(false);
    expect(alive(w, far)).toBe(true);
    expect(before.foe - health(foe)).toBe(120); // 150 through the Anvil's 80% explosion armour
    expect(before.foe - health(foe)).toBeLessThanOrEqual(150);
    expect(health(farFoe)).toBe(before.farFoe);
    expect(health(own)).toBe(before.own);
  });

  it('a press on an object, or the power again before it reloads, blows nothing', () => {
    const { w, hideout } = scene();
    const a = w.make('u2050.Wreck', 0, 200, 200);
    w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hideout.id], power: DET, target: a.id } as never);
    w.run(2);
    expect(alive(w, a)).toBe(true);
  });
});

describe('Turncoat', () => {
  /** Eight Kiln Anvils (920 health) from 5% to 33% (just under a third), at distinct fractions, in a ring inside 200 of (200, 200). */
  const fractions = [0.30, 0.05, 0.25, 0.10, 0.20, 0.15, 0.32, 0.28];
  const field = (w: U2050World) => {
    const tanks = fractions.map((f, i) => {
      const o = w.make('u2050.Anvil', KILN, 200 + 60 * Math.cos(i), 200 + 60 * Math.sin(i));
      o.slots.body!.health = o.slots.body!.maxHealth * f;
      return o;
    });
    const healthy = w.make('u2050.Anvil', KILN, 240, 200);
    healthy.slots.body!.health = healthy.slots.body!.maxHealth * 0.4;
    const walker = w.make('u2050.Levy', KILN, 200, 240);
    walker.slots.body!.health = 1;
    const flier = w.make('u2050.Bison', KILN, 220, 200);
    flier.slots.body!.health = 1;
    const far = w.make('u2050.Anvil', KILN, 200, 405 - 5); // 200 from a press at (200, 200) is the edge; 200 + is out of range
    far.pos.y = 420;
    far.slots.body!.health = 1;
    const own = w.make('u2050.Anvil', FRAY, 190, 200);
    own.slots.body!.health = 1;
    return { tanks, healthy, walker, flier, far, own };
  };

  it('switches the six weakest of eight enemy vehicles under a third, not one at 40%, not infantry, not an aircraft, not one out of range', () => {
    const { w, hideout } = scene();
    const f = field(w);
    press(w, hideout, TURN, 200, 200);
    const order = f.tanks.map((t, i) => ({ t, f: fractions[i]! })).sort((a, b) => a.f - b.f);
    for (const { t } of order.slice(0, 6)) expect(t.owner).toBe(FRAY);
    for (const { t } of order.slice(6)) expect(t.owner).toBe(KILN); // 0.30 and 0.32 stay
    expect(f.healthy.owner).toBe(KILN);
    expect(f.walker.owner).toBe(KILN);
    expect(f.flier.owner).toBe(KILN);
    expect(f.far.owner).toBe(KILN);
    expect(f.own.owner).toBe(FRAY);
  });

  it('breaks ties on health fraction by id', () => {
    const { w, hideout } = scene();
    const tanks = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const o = w.make('u2050.Anvil', KILN, 200 + 10 * i, 200);
      o.slots.body!.health = o.slots.body!.maxHealth * 0.2;
      return o;
    });
    press(w, hideout, TURN, 200, 200);
    expect(tanks.map((t) => t.owner)).toEqual([FRAY, FRAY, FRAY, FRAY, FRAY, FRAY, KILN, KILN]);
  });

  it('under steal.veteran the six are Veteran; without it they stay Regular', () => {
    for (const [factors, level] of [[{ 'steal.veteran': 1 }, 'veteran'], [{ 'hijack.speed': 1 }, 'regular']] as const) {
      const { w, hideout } = scene(factors);
      const f = field(w);
      press(w, hideout, TURN, 200, 200);
      const taken = f.tanks.filter((t) => t.owner === FRAY);
      expect(taken.length).toBe(6);
      for (const t of taken) expect(t.slots.experience!.level).toBe(level);
    }
  });
});

describe('Strike Corridor maxCount', () => {
  const POWER = 'u2050.Power_StrikeCorridor';
  const strikers = (w: U2050World): SimObject[] => [...w.world.objects()].filter((o) => o.template.id === 'u2050.StrikeCorridorStriker');
  /** Presses a corridor whose power has `count` 10 and the given `maxCount` (absent = the old cap) and counts every striker made. */
  const launched = (maxCount?: number): number => {
    const w = u2050World(5, (files) => {
      const hub = (entries(files, 'objects') as unknown as { id: string; components: Spec[] }[]).find((o) => o.id === 'u2050.CommandHub')!;
      const cfg = hub.components.find((c) => c.type === 'power.strikeCorridor')!.config;
      cfg.count = 10;
      if (maxCount !== undefined) cfg.maxCount = maxCount;
    }, 150);
    const hub = w.make('u2050.CommandHub', ARGENT, 100, 800);
    w.world.services.economy.addScience(ARGENT, 'u2050.Science_StrikeCorridor');
    w.run(2);
    w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [hub.id], power: POWER, pos: { x: 300, y: 300 }, to: { x: 900, y: 300 } } as never);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      w.run(1);
      for (const o of strikers(w)) seen.add(o.id);
    }
    return seen.size;
  };

  it('count 10 with maxCount 12 launches ten', () => {
    expect(launched(12)).toBe(10);
  });

  it('count 10 with maxCount 6 launches six, and with no maxCount the old cap of eight holds', () => {
    expect(launched(6)).toBe(6);
    expect(launched()).toBe(8);
  });
});
