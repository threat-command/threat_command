// The Magpie's Eat Wreck (docs/components/eat-wreck.md) on the real 2050 rules. Expected numbers are written out by hand: a Magpie has 400 health (half is 200); the work is 3 seconds, 90 ticks;
// the power is ready 5 s, 150 ticks, after the Magpie exists; a Kiln Ram costs 700 and leaves a wreck holding scrap.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimObject } from '../../src';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;
const POWER = 'u2050.Ability_MagpieEatWreck';
const READY = 160;

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const rejects = (g: U2050World): number => g.events.filter((e) => e.type === 'commandRejected').length;
const button = (g: U2050World, o: SimObject): CommandDef => powerButton(g.world, o, POWER) as CommandDef;
const verdict = (g: U2050World, o: SimObject, target: SimObject): string | null => powerTargetVerdict(g.world, o.owner, button(g, o), { obj: target.id }, o);
const health = (o: SimObject): number => o.slots.body?.health ?? -1;

function press(g: U2050World, magpie: SimObject, wreck: SimObject): boolean {
  const before = rejects(g);
  g.world.enqueue({ type: 'specialPower', player: magpie.owner, objects: [magpie.id], power: POWER, target: wreck.id } as never);
  g.run(2);
  return rejects(g) === before;
}

/** A Fray Magpie at (500, 500) with `hp` health and a Kiln Ram that died `gap` to its east, at the tick the power is ready. */
function ready(hp: number, gap: number): { g: U2050World; magpie: SimObject; wreck: SimObject } {
  const g = u2050World(3);
  const magpie = g.make('u2050.Magpie', FRAY, 500, 500);
  const ram = g.make('u2050.Ram', KILN, 500 + gap, 500);
  ram.slots.body?.kill();
  g.run(READY);
  (magpie.slots.body as { health: number }).health = hp;
  return { g, magpie, wreck: wrecks(g)[0] as SimObject };
}

describe('Eat Wreck', () => {
  it('heals half of full health, removes the wreck and banks none of its scrap, 3 seconds after the Magpie stands at it', () => {
    const { g, magpie, wreck } = ready(100, 60);
    expect(wreckOf(wreck)?.scrap).toBeGreaterThan(0);
    const scrap = g.world.players[FRAY]?.scrap ?? 0;
    expect(verdict(g, magpie, wreck)).toBeNull();
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(60);
    expect(wrecks(g)).toHaveLength(1); // mid-work the wreck still stands
    expect(health(magpie)).toBe(100);
    g.run(120);
    expect(wrecks(g)).toHaveLength(0);
    expect(health(magpie)).toBe(300);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(scrap);
  });

  it('works for exactly 3 seconds (90 ticks) once it stands at the wreck', () => {
    const { g, magpie, wreck } = ready(100, 30);
    const t0 = g.world.tick;
    expect(press(g, magpie, wreck)).toBe(true);
    expect(g.until(() => wrecks(g).length === 0, 300)).toBe(true);
    expect(g.world.tick - t0).toBeGreaterThanOrEqual(88);
    expect(g.world.tick - t0).toBeLessThanOrEqual(94);
    expect(health(magpie)).toBe(300);
  });

  it('drives up to a wreck that is far away first, and the work starts when it arrives', () => {
    const { g, magpie, wreck } = ready(100, 220);
    const x0 = magpie.pos.x;
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(30);
    expect(magpie.pos.x).toBeGreaterThan(x0 + 10);
    expect(wrecks(g)).toHaveLength(1);
    expect(health(magpie)).toBe(100);
    expect(g.until(() => wrecks(g).length === 0, 900)).toBe(true);
    expect(health(magpie)).toBe(300);
    expect(magpie.pos.x).toBeGreaterThan(x0 + 100);
  });

  it('never heals past full health', () => {
    const { g, magpie, wreck } = ready(300, 60);
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(200);
    expect(wrecks(g)).toHaveLength(0);
    expect(health(magpie)).toBe(400);
  });

  it('is refused at full health, and the wreck stays', () => {
    const { g, magpie, wreck } = ready(400, 60);
    expect(verdict(g, magpie, wreck)).toBe('invalidTarget');
    expect(press(g, magpie, wreck)).toBe(false);
    g.run(200);
    expect(wrecks(g)).toHaveLength(1);
    expect(health(magpie)).toBe(400);
  });

  it('is cancelled by another order during the work: the wreck stays and nothing heals', () => {
    const { g, magpie, wreck } = ready(100, 60);
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(40);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [magpie.id], to: { x: 500, y: 300 } } as never);
    g.run(300);
    expect(wrecks(g)).toHaveLength(1);
    expect(health(magpie)).toBe(100);
    expect(wreckOf(wreck)?.scrap).toBeGreaterThan(0);
  });

  it('is cancelled by another order on the way: the wreck stays and nothing heals', () => {
    const { g, magpie, wreck } = ready(100, 220);
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(20);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [magpie.id], to: { x: 500, y: 300 } } as never);
    g.run(400);
    expect(wrecks(g)).toHaveLength(1);
    expect(health(magpie)).toBe(100);
  });

  it('refuses a wreck on a tow hitch and a wreck with no scrap left, as a Tinker would', () => {
    const { g, magpie, wreck } = ready(100, 60);
    (wreckOf(wreck) as { towedBy: number }).towedBy = 99;
    expect(verdict(g, magpie, wreck)).toBe('invalidTarget');
    (wreckOf(wreck) as { towedBy: number }).towedBy = 0;
    expect(verdict(g, magpie, wreck)).toBeNull();
    (wreckOf(wreck) as { scrap: number }).scrap = 0;
    expect(verdict(g, magpie, wreck)).toBe('invalidTarget');
  });

  it('still works while an enemy building stands in its gun range (shooting is not an order)', () => {
    const { g, magpie, wreck } = ready(100, 60);
    g.make('u2050.Depot', KILN, 500, 400);
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(200);
    expect(wrecks(g)).toHaveLength(0);
    expect(health(magpie)).toBe(300);
  });

  it('a tow that starts during the work stops it: the wreck stays', () => {
    const { g, magpie, wreck } = ready(100, 60);
    expect(press(g, magpie, wreck)).toBe(true);
    g.run(30);
    (wreckOf(wreck) as { towedBy: number }).towedBy = 99;
    g.run(200);
    expect(wrecks(g)).toHaveLength(1);
    expect(health(magpie)).toBe(100);
  });
  it('a checkpoint taken mid-work restores to the same hash and ends with the same wreck gone and the same health', () => {
    const { g: a, magpie, wreck } = ready(100, 60);
    expect(press(a, magpie, wreck)).toBe(true);
    a.run(40);
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<typeof a.world.checkpoint>;
    const b = u2050World(3);
    b.make('u2050.Magpie', FRAY, 500, 500);
    b.make('u2050.Ram', KILN, 560, 500).slots.body?.kill();
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(a.world.hash());
    a.run(120);
    b.run(120);
    expect(b.world.hash()).toBe(a.world.hash());
    expect(wrecks(b)).toHaveLength(0);
    expect(health(b.world.objects().find((o) => o.template.id === 'u2050.Magpie') as SimObject)).toBe(300);
  });
});
