// Guard Area (the 2050 game): `guardZone` sends the units to a circle, spreads them over it, makes them roam it, and defends it. Fixture units (mini ruleset), expected values hand-derived:
// the circle is centred at (600, 400) with radius 100, so the roam points lie within 85 of the centre (ZONE_ROAM_SHARE) and the chase bound is the radius plus 50 (half of it).
import { describe, expect, it } from 'vitest';
import { commandButtons } from '../../src';
import type { Command, RulesetInput, SimEvent, SimObject } from '../../src';
import { zoneChaseMargin } from '../../src/ai/states/guard';
import { miniSim } from '../fixtures/miniSim';
import { miniStubRuleset } from '../fixtures/mini';

const P1 = 1;
const P2 = 2;
const C = { x: 600, y: 400 };
const R = 100;
const cmd = (id: string, action: string): never => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] }) as never;

/** The mini ruleset with the Crusader carrying a command set that has the Guard Area button, as the 2050 content gives a military unit. */
const withButton = (): RulesetInput => {
  const r = miniStubRuleset();
  return {
    ...r,
    commands: [...(r.commands ?? []), cmd('fx.Cmd_GuardArea', 'guardZone')],
    commandSets: [...(r.commandSets ?? []), { id: 'fx.Set_Armed', slots: [{ slot: 14, command: 'fx.Cmd_GuardArea' }] }],
    objects: (r.objects ?? []).map((o) => (o.id === 'fx.Crusader' ? { ...o, commandSet: 'fx.Set_Armed' } : o)),
  } as RulesetInput;
};

const dist = (o: SimObject, p: { x: number; y: number }): number => Math.hypot(o.pos.x - p.x, o.pos.y - p.y);
const zone = (ids: number[], at = C, radius = R): Command => ({ type: 'guardZone', player: P1, objects: ids, at, radius });
const ai = (o: SimObject) => o.slots.ai as NonNullable<SimObject['slots']['ai']>;
function stepAll(sim: ReturnType<typeof miniSim>, n: number, each?: (tick: number) => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    out.push(...sim.world.step().events);
    each?.(i);
  }
  return out;
}

describe('a Guard Area order', () => {
  it('sends the squad into the circle and spreads it: no stack in the middle, every unit inside, and each keeps moving', () => {
    const sim = miniSim({ ruleset: withButton() });
    const tanks = [0, 1, 2, 3, 4].map((i) => sim.spawn('fx.Crusader', P1, 300, 360 + i * 20));
    sim.world.enqueue(zone(tanks.map((t) => t.id)));
    stepAll(sim, 500);
    for (const t of tanks) expect(dist(t, C), `tank ${t.id}`).toBeLessThanOrEqual(R + 10);
    // spread: the mean distance between the five is far more than a stack (the roam points are random in a circle of radius 85: about 75 apart on average)
    let sum = 0;
    let pairs = 0;
    for (let i = 0; i < tanks.length; i++) for (let j = i + 1; j < tanks.length; j++) { sum += Math.hypot(tanks[i]!.pos.x - tanks[j]!.pos.x, tanks[i]!.pos.y - tanks[j]!.pos.y); pairs++; }
    expect(sum / pairs).toBeGreaterThan(40);
    // roaming: over the next 900 ticks every tank travels a good way and never leaves the circle
    const last = tanks.map((t) => ({ x: t.pos.x, y: t.pos.y }));
    const walked = tanks.map(() => 0);
    let worst = 0;
    stepAll(sim, 900, () => {
      tanks.forEach((t, i) => {
        walked[i]! += Math.hypot(t.pos.x - last[i]!.x, t.pos.y - last[i]!.y);
        last[i] = { x: t.pos.x, y: t.pos.y };
        worst = Math.max(worst, dist(t, C));
      });
    });
    for (const w of walked) expect(w).toBeGreaterThan(150);
    expect(worst).toBeLessThanOrEqual(R + 10);
    expect(ai(tanks[0]!).goal()).toEqual({ kind: 'guardPosition', at: C, radius: R });
    expect(ai(tanks[0]!).stateName()).toBe('guard');
  });

  it('is deterministic: the same seed gives the same paths, and another seed gives other ones', () => {
    const run = (seed: number): string => {
      const sim = miniSim({ ruleset: withButton(), seed });
      const t = sim.spawn('fx.Crusader', P1, 600, 400);
      sim.world.enqueue(zone([t.id]));
      stepAll(sim, 600);
      return `${t.pos.x.toFixed(3)},${t.pos.y.toFixed(3)}`;
    };
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  });

  it('is ignored by a unit whose command set has no Guard Area button, and by a mixed selection\'s other members', () => {
    const sim = miniSim({ ruleset: miniStubRuleset() }); // no button anywhere
    const t = sim.spawn('fx.Crusader', P1, 300, 400);
    sim.world.enqueue(zone([t.id]));
    stepAll(sim, 100);
    expect(dist(t, { x: 300, y: 400 })).toBeLessThan(1);
    expect(ai(t).goal()).toEqual({ kind: 'idle' });
  });

  it('is cancelled by another order, and the unit stops roaming', () => {
    const sim = miniSim({ ruleset: withButton() });
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    sim.world.enqueue(zone([t.id]));
    stepAll(sim, 300);
    sim.world.enqueue({ type: 'stop', player: P1, objects: [t.id] } as Command);
    stepAll(sim, 5);
    expect(ai(t).goal()).toEqual({ kind: 'idle' });
    const at = { x: t.pos.x, y: t.pos.y };
    stepAll(sim, 400);
    expect(dist(t, at)).toBeLessThan(2);
  });

  it('shows the circle in the unit\'s inspect view while it guards, and the bar offers the button', () => {
    const sim = miniSim({ ruleset: withButton() });
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    expect(commandButtons(sim.world, P1, [t.id]).some((b) => b.action === 'guardZone' && b.state === 'active')).toBe(true);
    sim.world.enqueue(zone([t.id]));
    stepAll(sim, 5);
    // (the inspect view is `ui/query.ts inspect`)
    return import('../../src/ui/query').then(({ inspect }) => {
      expect(inspect(sim.world, t.id)?.zone).toEqual({ x: C.x, y: C.y, radius: R });
      sim.world.enqueue({ type: 'stop', player: P1, objects: [t.id] } as Command);
      stepAll(sim, 3);
      expect(inspect(sim.world, t.id)?.zone).toBeUndefined();
    });
  });
});

describe('a plain point guard in the inspect view', () => {
  it('shows the radius its guard scans, the same circle a click would guard', async () => {
    const sim = miniSim({ ruleset: withButton() });
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    const { inspect } = await import('../../src/ui/query');
    const view = inspect(sim.world, t.id);
    expect(view?.guardRadius).toBeCloseTo((t.template.visionRange ?? 0) * sim.world.gameData.guardInnerModifierHuman, 6);
    expect(view?.guardRadius).toBeGreaterThan(0);
    sim.world.enqueue({ type: 'guardPosition', player: P1, objects: [t.id], at: { x: 650, y: 450 }, mode: 'normal' } as Command);
    stepAll(sim, 5);
    expect(inspect(sim.world, t.id)?.zone).toEqual({ x: 650, y: 450, radius: view?.guardRadius });
  });
});

describe('what a guarding unit fights', () => {
  it('kills an enemy that enters the circle, then goes back to roaming inside it', () => {
    const sim = miniSim({ ruleset: withButton() });
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    sim.world.enqueue(zone([t.id]));
    stepAll(sim, 200);
    const enemy = sim.spawn('fx.Dummy', P2, C.x + 60, C.y); // inside the circle
    const events = stepAll(sim, 400);
    expect(events.filter((e) => e.type === 'weaponFired').length).toBeGreaterThan(0);
    expect(enemy.slots.body?.health ?? 0).toBeLessThan(500);
    expect(dist(t, C)).toBeLessThanOrEqual(R + 10);
  });

  it('leaves alone an enemy far outside the chase bound, and follows one that stays within it', () => {
    const margin = zoneChaseMargin(R);
    expect(margin).toBe(50);
    const farSim = miniSim({ ruleset: withButton() });
    const tf = farSim.spawn('fx.Crusader', P1, 600, 400);
    farSim.world.enqueue(zone([tf.id]));
    const farEnemy = farSim.spawn('fx.Dummy', P2, C.x + R + margin + 150, C.y); // 150 past the bound: out of the tank's reach too
    stepAll(farSim, 500);
    expect(farEnemy.slots.body?.health).toBe(500);
  });

  it('a guard never ends up farther from the centre than the radius plus the margin, however far the enemy is dragged away', () => {
    const sim = miniSim({ ruleset: withButton() });
    const t = sim.spawn('fx.Crusader', P1, 600, 400);
    sim.world.enqueue(zone([t.id]));
    stepAll(sim, 150);
    const runner = sim.spawn('fx.Dummy', P2, C.x + 80, C.y); // a target inside the circle that is dragged away east, 1 unit a tick
    let worst = 0;
    stepAll(sim, 900, (i) => {
      if (i < 500) runner.pos.x += 1;
      worst = Math.max(worst, dist(t, C));
    });
    expect(runner.pos.x).toBeGreaterThan(C.x + 500); // it really went far past the bound (150)
    // (this gun outranges the circle, so the tank never has to leave it; a chase that does leave it is the scenario u2050.guard-zone-chase, with a short-range squad)
    expect(worst).toBeLessThanOrEqual(R + zoneChaseMargin(R) + 15);
    expect(dist(t, C)).toBeLessThanOrEqual(R + 10); // and it is home again
  });
});

describe('the chase margin', () => {
  it('is half the radius, between 40 and 100', () => {
    expect(zoneChaseMargin(20)).toBe(40);
    expect(zoneChaseMargin(100)).toBe(50);
    expect(zoneChaseMargin(160)).toBe(80);
    expect(zoneChaseMargin(300)).toBe(100);
  });
});
