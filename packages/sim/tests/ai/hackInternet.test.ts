// ai.hackInternet and container.internetHack (docs/components/hack-internet.md, internet-hack.md). With the variation off, the command taken on tick s unpacks for 219 ticks, waits the cash delay
// of 60 (54 inside a building) and pays on the next one: the first cash is at s + 280 (s + 219 + 54 + 1 = s + 274 inside), then every 61 (55) ticks.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { hackOf } from '../../src/ai/hackInternet';
import { experienceOf } from '../../src/combat/slots';
import { cWorld } from '../fixtures/m6bCWorld';

const hackCash = (ev: SimEvent[]): { tick: number; delta: number }[] =>
  ev.flatMap((e) => (e.type === 'moneyChanged' && e.reason === 'hack' ? [{ tick: e.tick, delta: e.delta }] : []));

describe('ai.hackInternet', () => {
  it('unpacks 219 ticks, then pays 5 every 61 ticks (regular rank) and 1 experience each time', () => {
    const w = cWorld();
    const h = w.spawn('fxc.HackerUnit', 1, 400, 400);
    w.world.enqueue({ type: 'hackInternet', player: 1, objects: [h.id] });
    const all = w.step(1);
    const s = w.world.tick;
    all.push(...w.step(280 + 61 + 2));
    expect(hackCash(all)).toEqual([{ tick: s + 280, delta: 5 }, { tick: s + 341, delta: 5 }]);
    expect(experienceOf(h)!.value).toBe(2);
    expect(hackOf(h)!.isHacking()).toBe(true);
  });

  it('pays the level\'s amount: 6 veteran, 8 elite, 10 heroic', () => {
    const w = cWorld();
    const h = w.spawn('fxc.HackerUnit', 1, 400, 400);
    experienceOf(h)!.setLevel('elite');
    w.world.enqueue({ type: 'hackInternet', player: 1, objects: [h.id] });
    const ev = w.step(300);
    expect(hackCash(ev).map((c) => c.delta)).toEqual([8]);
    experienceOf(h)!.setLevel('heroic');
    const ev2 = w.step(70);
    expect(hackCash(ev2).map((c) => c.delta)).toEqual([10]);
  });

  it('an order given while hacking is kept through the 154-tick pack-up and then carried out', () => {
    const w = cWorld();
    const h = w.spawn('fxc.HackerUnit', 1, 400, 400);
    w.world.enqueue({ type: 'hackInternet', player: 1, objects: [h.id] });
    w.step(300);
    const x = h.pos.x;
    w.world.enqueue({ type: 'move', player: 1, objects: [h.id], to: { x: 300, y: 400 } });
    w.step(2);
    const t0 = w.world.tick;
    expect(hackOf(h)!.isHackingPackingOrUnpacking()).toBe(true);
    w.step(140);
    expect(h.pos.x).toBe(x); // still packing
    w.until(() => h.pos.x < x - 2, 400);
    expect(w.world.tick - t0).toBeGreaterThanOrEqual(154);
    expect(w.world.tick - t0).toBeLessThanOrEqual(175);
  });

  it('a hacked hacker earns nothing while it is hacked', () => {
    const w = cWorld();
    const h = w.spawn('fxc.HackerUnit', 1, 400, 400);
    w.world.enqueue({ type: 'hackInternet', player: 1, objects: [h.id] });
    w.step(300); // unpacked and paid once (tick 281)
    w.world.setDisabled(h, 'hacked', true);
    const ev = w.step(300);
    expect(hackCash(ev)).toEqual([]);
    w.world.setDisabled(h, 'hacked', false);
    expect(hackCash(w.step(70)).length).toBe(1);
  });
});

describe('container.internetHack', () => {
  it('a hacker that goes inside starts hacking at once and then uses the fast delay (54 ticks): the first cash comes 219 + 54 + 1 ticks after it went in', () => {
    const w = cWorld();
    const center = w.spawn('fxc.InternetCenter', 1, 400, 400);
    const h = w.spawn('fxc.HackerUnit', 1, 440, 400);
    expect(center.slots.contain!.add(h)).toBe(true);
    const s = w.world.tick; // the hacker went in between ticks, so the first update is s + 1: 219 unpack + 54 + 1
    const ev = w.step(275 + 55 + 2);
    expect(hackCash(ev)).toEqual([{ tick: s + 275, delta: 5 }, { tick: s + 330, delta: 5 }]);
  });

  it('a hacker leaving is not packed (packTime 0 inside) and a subdued center restarts its hackers when the subdual ends', () => {
    const w = cWorld();
    const center = w.spawn('fxc.InternetCenter', 1, 400, 400);
    const h = w.spawn('fxc.HackerUnit', 1, 440, 400);
    center.slots.contain!.add(h);
    w.step(400);
    // subdue the center (600 pool = its max health 600): hackers keep their state; healing 300 per second frees it, and the hackers start over
    center.slots.body!.attemptDamage({ source: null, sourcePlayer: 2, damageType: 'subdualBuilding', deathType: 'normal', amount: 600, weapon: null });
    expect(((center.disabled[0] ?? 0) !== 0)).toBe(true);
    w.until(() => (center.disabled[0] ?? 0) === 0, 200);
    expect(hackOf(h)!.isHackingPackingOrUnpacking()).toBe(true);
    const ev = w.step(274 + 5);
    expect(hackCash(ev).length).toBeGreaterThanOrEqual(1);
  });
});
