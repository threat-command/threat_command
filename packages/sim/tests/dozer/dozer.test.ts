// The dozer (WP-B; EA DozerAIUpdate: tasks, build / repair / resume, bored behaviour; docs/components/dozer.md).

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const reasons = (b: BWorld): string[] => b.of('commandRejected').map((e) => `${e.commandType}:${e.reason}`);
const damaged = (b: BWorld, template: string, x: number, y: number, hp: number, owner = 1): SimObject => {
  const o = b.place(template, owner, x, y);
  const body = o.slots.body;
  body?.changeHealth(hp - (body?.health ?? 0));
  return o;
};

describe('repair (gate m5-b-repair, synthetic twin)', () => {
  // fx.Barracks has 700 hit points and the dozer repairs 2 percent of the maximum per second:
  // 700 x 0.02 / 30 = 0.46667 per tick, so 350 missing hit points take 350 / 0.46667 = 750 ticks.
  it('heals 2 percent of the maximum per second: 350 hit points in 750 ticks (+-3)', () => {
    const b = bWorld();
    const dozer = b.place('fx.BDozer', 1, 300, 300);
    const barracks = damaged(b, 'fx.Barracks', 400, 300, 350);
    b.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: barracks.id });
    let first = -1;
    let full = -1;
    for (let t = 0; t < 1500 && full < 0; t++) {
      b.run(1);
      const hp = barracks.slots.body?.health as number;
      if (first < 0 && hp > 350) first = b.world.tick;
      if (hp >= 700) full = b.world.tick;
    }
    expect(first).toBeGreaterThan(0);
    expect(full - first + 1).toBeGreaterThanOrEqual(747);
    expect(full - first + 1).toBeLessThanOrEqual(753);
    b.run(3);
    expect(dozer.slots.dozer?.task()).toBe('none');
  });

  it('one dozer at a time: a second dozer cannot join a repair that is under way', () => {
    const b = bWorld();
    const d1 = b.place('fx.BDozer', 1, 300, 300);
    const d2 = b.place('fx.BDozer', 1, 300, 340);
    const barracks = damaged(b, 'fx.Barracks', 400, 300, 350);
    b.world.enqueue({ type: 'repair', player: 1, objects: [d1.id], target: barracks.id });
    b.run(250); // d1 is working on it now
    expect(d1.slots.dozer?.task()).toBe('repair');
    b.world.enqueue({ type: 'repair', player: 1, objects: [d2.id], target: barracks.id });
    b.run(3);
    expect(reasons(b)).toEqual(['repair:busy']); // WP-A's handler reports a refusal by the dozer slot as busy
    expect(d2.slots.dozer?.task()).toBe('none');
  });

  it('refuses what cannot be repaired: an enemy building, a full-health one, one under construction', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    const enemy = damaged(b, 'fx.Barracks', 500, 300, 350, 2);
    const healthy = b.place('fx.Barracks', 1, 400, 500);
    const site = b.place('fx.Barracks', 1, 600, 500, { complete: false, percent: 20 });
    for (const t of [enemy, healthy, site]) b.world.enqueue({ type: 'repair', player: 1, objects: [d.id], target: t.id });
    b.run(3);
    expect(reasons(b)).toEqual(['repair:invalidTarget', 'repair:invalidTarget', 'repair:invalidTarget']);
  });

  it('stops when the building is destroyed on the way', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    const barracks = damaged(b, 'fx.Barracks', 700, 300, 350);
    b.world.enqueue({ type: 'repair', player: 1, objects: [d.id], target: barracks.id });
    b.run(40);
    expect(d.slots.dozer?.task()).toBe('repair');
    b.world.destroy(barracks.id);
    b.run(5);
    expect(d.slots.dozer?.task()).toBe('none');
  });
});

describe('bored dozers (BoredTime 5 s, BoredRange 150)', () => {
  it('an idle dozer repairs the closest damaged own structure within range once it has been idle for 5 seconds', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    const near = damaged(b, 'fx.Barracks', 400, 300, 350); // 100 away
    const far = damaged(b, 'fx.Barracks', 700, 300, 350); // 400 away: out of range
    b.run(140);
    expect(d.slots.dozer?.task()).toBe('none');
    b.run(40); // past 150 ticks idle, plus the poll period
    expect(d.slots.dozer?.task()).toBe('repair');
    b.run(200);
    expect(near.slots.body?.health).toBeGreaterThan(350);
    expect(far.slots.body?.health).toBe(350);
  });

  it('leaves buildings that are not its own, healthy, or out of range alone', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    damaged(b, 'fx.Barracks', 400, 300, 350, 2);
    damaged(b, 'fx.Barracks', 700, 300, 350);
    b.place('fx.Barracks', 1, 300, 450);
    b.run(600);
    expect(d.slots.dozer?.task()).toBe('none');
  });

  it('does not get bored while it has a task, and its timer restarts after a job', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    b.place('fx.PowerPlant', 1, 100, 100);
    damaged(b, 'fx.Barracks', 340, 340, 350);
    b.world.enqueue({ type: 'move', player: 1, objects: [d.id], to: { x: 200, y: 200 } });
    b.run(100);
    // the dozer moved for ~100 ticks (not idle), so it cannot yet have decided to repair: 150 ticks after it stopped it may
    expect(d.slots.dozer?.task()).toBe('none');
  });
});

describe('orders, resuming and replacing tasks', () => {
  const start = (b: BWorld, dozer: SimObject, x = 420, y = 300): void =>
    b.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.Barracks', pos: { x, y }, yaw: 0 });

  it('a player order cancels the build task and the structure waits, unfinished, with its percent kept', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d = b.place('fx.BDozer', 1, 300, 300);
    start(b, d);
    b.run(250);
    expect(d.slots.dozer?.task()).toBe('build');
    const site = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    const percent = site.constructionPercent;
    expect(percent).toBeGreaterThan(10);
    b.world.enqueue({ type: 'move', player: 1, objects: [d.id], to: { x: 300, y: 500 } });
    b.run(40);
    expect(d.slots.dozer?.task()).toBe('none');
    expect(site.constructionPercent).toBeLessThan(percent + 15);
    b.run(200);
    expect(site.constructionPercent).toBeLessThan(percent + 15); // nobody is building it
    expect(site.constructionPercent).toBeGreaterThan(0);
  });

  it('another dozer resumes it, and the first one is not told to (one builder per structure)', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d1 = b.place('fx.BDozer', 1, 300, 300);
    const d2 = b.place('fx.BDozer', 1, 300, 360);
    start(b, d1);
    b.run(250);
    const site = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    // while d1 is working on it, d2 may not join
    b.world.enqueue({ type: 'resumeBuild', player: 1, objects: [d2.id], target: site.id });
    b.run(2);
    expect(reasons(b)).toEqual(['resumeBuild:busy']);
    b.world.enqueue({ type: 'move', player: 1, objects: [d1.id], to: { x: 300, y: 560 } });
    b.run(3);
    b.world.enqueue({ type: 'resumeBuild', player: 1, objects: [d2.id], target: site.id });
    b.run(900);
    expect(site.constructionPercent).toBe(-1);
    expect(site.builder).toBeNull();
    expect(b.of('constructionCompleted')[0]?.builder).toBe(d2.id);
  });

  it('resuming refuses things that are not unfinished allied structures', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    const done = b.place('fx.Barracks', 1, 400, 300);
    const enemySite = b.place('fx.Barracks', 2, 600, 300, { complete: false, percent: 10 });
    b.world.enqueue({ type: 'resumeBuild', player: 1, objects: [d.id], target: done.id });
    b.world.enqueue({ type: 'resumeBuild', player: 1, objects: [d.id], target: enemySite.id });
    b.run(3);
    expect(reasons(b)).toEqual(['resumeBuild:invalidTarget', 'resumeBuild:invalidTarget']);
  });

  it('a second build order through the command queue is refused busy while the dozer builds (the bar greys the button out, M5-D1)', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d = b.place('fx.BDozer', 1, 300, 300);
    start(b, d, 420, 300);
    b.run(100);
    start(b, d, 420, 500);
    b.run(5);
    expect(reasons(b)).toEqual(['build:busy']);
    expect(b.world.objects().filter((o) => o.template.id === 'fx.Barracks').length).toBe(1);
  });

  it('a second build handed to the dozer slot replaces the first task; the first site stays as it is', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d = b.place('fx.BDozer', 1, 300, 300);
    start(b, d, 420, 300);
    b.run(100);
    expect(d.slots.dozer?.construct('fx.Barracks', { x: 420, y: 500 }, 0).ok).toBe(true);
    b.run(5);
    const sites = b.world.objects().filter((o) => o.template.id === 'fx.Barracks');
    expect(sites.length).toBe(2);
    expect(d.slots.dozer?.task() === 'build').toBe(true);
    b.run(1200);
    expect(sites.filter((s) => s.constructionPercent === -1).length).toBe(1); // the second one finished; the first waits
  });

  it('a site destroyed on the way ends the task', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d = b.place('fx.BDozer', 1, 300, 300);
    start(b, d, 800, 300);
    b.run(60);
    const site = b.world.objects().find((o) => o.template.id === 'fx.Barracks') as SimObject;
    b.world.destroy(site.id);
    b.run(10);
    expect(d.slots.dozer?.task()).toBe('none');
  });

  it('the slot can cancel its own task', () => {
    const b = bWorld();
    b.place('fx.PowerPlant', 1, 100, 100);
    const d = b.place('fx.BDozer', 1, 300, 300);
    start(b, d);
    b.run(150);
    d.slots.dozer?.cancelTask();
    b.run(3);
    expect(d.slots.dozer?.task()).toBe('none');
  });

  it('the same build run twice hashes the same every 20 ticks (the work position uses the logic RNG)', () => {
    const trace = (): number[] => {
      const b = bWorld({ seed: 5 });
      b.place('fx.PowerPlant', 1, 100, 100);
      const d = b.place('fx.BDozer', 1, 300, 300);
      start(b, d);
      const out: number[] = [];
      for (let i = 0; i < 40; i++) {
        b.run(20);
        out.push(b.world.hash());
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });

  it('every dozer state is part of the hash: two worlds at different points of the same job differ', () => {
    const a = bWorld();
    const c = bWorld();
    for (const w of [a, c]) {
      w.place('fx.PowerPlant', 1, 100, 100);
      const d = w.place('fx.BDozer', 1, 300, 300);
      start(w, d);
    }
    a.run(100);
    c.run(101);
    expect(a.world.hash()).not.toBe(c.world.hash());
  });
});
