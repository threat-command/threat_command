// Generals Fray slice F3 (docs/plans/2050-generals-fray-build.md 1.2, 1.4): `decoy.duration` (a Ghost's life), `hijack.speed` (the Jack's Override reload) and `steal.veteran` (`hotWire`, a presence factor).
// Hand-built upgrades on the committed 2050 rules. With no factor named, nothing here changes (the wraith-override scenario and the Zero Hour hashes pin that).
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { hotWire, overridesOf } from '../../src/combat/override';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const UP = 'test.Upgrade_Fray';
const OVERRIDE = 'u2050.Ability_JackJackOverride';
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

/** The Kiln Sabre counts as a machine here (the Jack takes machines only); one upgrade carries `factors`, when given. */
const build = (factors?: Record<string, number>) => (files: RulesFiles): void => {
  const objs = entries(files, 'objects') as unknown as { id: string; kinds: string[] }[];
  objs.find((o) => o.id === 'u2050.Sabre')!.kinds.push('machine');
  const playerEffects: PlayerEffectsDef | undefined = factors === undefined ? undefined : { factors };
  entries(files, 'upgrades').push({ id: UP, label: UP, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
};
const world = (factors?: Record<string, number>): U2050World => {
  const w = u2050World(4, build(factors));
  if (factors !== undefined) w.world.services.economy.addPlayerUpgrade(FRAY, UP);
  return w;
};
const gone = (w: U2050World, o: SimObject): boolean => !w.world.objects().some((x) => x.id === o.id) || o.slots.body!.health <= 0;

/** Ticks from creation until the ghost is gone. */
function ghostLife(w: U2050World): number {
  const ghost = w.make('u2050.Ghost', FRAY, 1000, 1000);
  const t0 = w.world.tick;
  expect(w.until(() => gone(w, ghost), 4000)).toBe(true);
  return w.world.tick - t0;
}

describe('decoy.duration', () => {
  it('a Ghost lives 90 s under factor 2 and 45 s without', () => {
    const plain = ghostLife(world());
    expect(plain).toBeGreaterThanOrEqual(1350);
    expect(plain).toBeLessThanOrEqual(1352);
    const doubled = ghostLife(world({ 'decoy.duration': 2 }));
    expect(doubled).toBeGreaterThanOrEqual(2700);
    expect(doubled).toBeLessThanOrEqual(2702);
  });

  it('a factor of 1 is the old life to the tick', () => {
    expect(ghostLife(world({ 'decoy.duration': 1 }))).toBe(ghostLife(world()));
  });

  it('a checkpoint mid-decoy reloads to the same hash and keeps it, and the saved end tick is kept', () => {
    const w = world({ 'decoy.duration': 2 });
    const ghost = w.make('u2050.Ghost', FRAY, 1000, 1000);
    w.run(600);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = world({ 'decoy.duration': 2 });
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    for (let i = 0; i < 2300; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(gone(w, ghost), 'gone at 90 s').toBe(true);
    expect(b.world.objects().some((o) => o.id === ghost.id)).toBe(false);
  });
});

/** A Fray Jack with a Kiln Sabre in range, pressed once it is charged. `ready` is the tick the power is ready again. */
function press(w: U2050World): { jack: SimObject; sabre: SimObject; ready: number; pressedAt: number } {
  const jack = w.make('u2050.Jack', FRAY, 500, 500);
  const sabre = w.make('u2050.Sabre', KILN, 600, 500);
  sabre.slots.body!.maxHealth = 100000;
  sabre.slots.body!.health = 100000;
  w.run(1400); // past the opening charge of 45 s
  w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [jack.id], power: OVERRIDE, target: sabre.id } as never);
  w.run(2);
  expect(sabre.owner, "the Sabre is the Jack's").toBe(FRAY);
  const slot = w.world.powers.slotsOf(jack).find((s) => s.def.id === OVERRIDE)!;
  return { jack, sabre, ready: slot.readyTick(), pressedAt: w.world.tick };
}

describe('hijack.speed', () => {
  it("the Jack's Override is ready again after 30 s under 1.5 and 45 s without", () => {
    const plain = press(world());
    const quick = press(world({ 'hijack.speed': 1.5 }));
    expect(plain.ready - plain.pressedAt).toBeGreaterThanOrEqual(1348);
    expect(plain.ready - plain.pressedAt).toBeLessThanOrEqual(1350);
    expect(quick.ready - quick.pressedAt).toBeGreaterThanOrEqual(898);
    expect(quick.ready - quick.pressedAt).toBeLessThanOrEqual(900);
  });

  it('a factor of 1 leaves the reload exactly as it was', () => {
    const a = press(world());
    const b = press(world({ 'hijack.speed': 1 }));
    expect(b.ready - b.pressedAt).toBe(a.ready - a.pressedAt);
  });
});

describe('steal.veteran (hotWire)', () => {
  const level = (o: SimObject): string => o.slots.experience!.level;

  it('an overridden machine is Veteran under the factor and Regular without', () => {
    const wired = press(world({ 'steal.veteran': 1 }));
    const plain = press(world({ 'hijack.speed': 1 }));
    expect(level(wired.sabre)).toBe('veteran');
    expect(level(plain.sabre)).toBe('regular');
  });

  it('it keeps Veteran when the Override ends (A1)', () => {
    const w = world({ 'steal.veteran': 1 });
    const { sabre } = press(w);
    w.run(30 * 30 + 5);
    expect(overridesOf(w.world)!.has(sabre.id)).toBe(false);
    expect(sabre.owner).toBe(KILN);
    expect(level(sabre)).toBe('veteran');
  });

  it('a Veteran or better is never lowered, and a player without the factor does not raise one', () => {
    const w = world({ 'steal.veteran': 1 });
    const elite = w.make('u2050.Sabre', KILN, 1500, 1500);
    elite.slots.experience!.setLevel('elite');
    hotWire(w.world, elite, FRAY);
    expect(level(elite)).toBe('elite');
    const other = w.make('u2050.Sabre', KILN, 1600, 1500);
    hotWire(w.world, other, KILN); // Kiln names no factor
    expect(level(other)).toBe('regular');
    hotWire(w.world, other, FRAY);
    expect(level(other)).toBe('veteran');
  });
});
