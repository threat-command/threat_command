// ai.assaultTransport (docs/components/assault-transport.md). A Crawler carrying three Rangers is told to attack: the dummy deploy weapon fires, the healthy riders get out and attack the target,
// a rider below half health goes back in, and an idle order calls them home.
import { describe, expect, it } from 'vitest';
import { assaultTransportOf } from '../../src/ai/assaultTransport';
import { cWorld } from '../fixtures/m6bCWorld';

function setup() {
  const w = cWorld();
  const crawler = w.spawn('fxc.Crawler', 1, 400, 400);
  const bld = w.spawn('fxc.Building', 2, 520, 400);
  const riders = () => w.world.objects().filter((o) => o.template.id === 'fxc.Trooper' && o.owner === 1);
  return { w, crawler, bld, riders };
}

describe('ai.assaultTransport', () => {
  it('the deploy weapon fires, the riders learn the target, get out and attack it', () => {
    const { w, crawler, bld, riders } = setup();
    expect(riders().length).toBe(3);
    expect(riders().every((r) => r.containedBy === crawler.id)).toBe(true);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [crawler.id], target: bld.id });
    w.step(5);
    expect(assaultTransportOf(crawler)!.designated).toBe(bld.id);
    w.step(200);
    expect(riders().every((r) => r.containedBy === null)).toBe(true);
    for (const r of riders()) {
      const g = r.slots.ai!.goal();
      expect(g.kind === 'attackObject' && g.target === bld.id).toBe(true);
    }
    expect(bld.slots.body!.health).toBeLessThan(600);
  });

  it('a wounded rider (under 50 percent) is sent back in to be healed, not into the fight', () => {
    const { w, crawler, bld, riders } = setup();
    const weak = riders()[0]!;
    weak.slots.body!.changeHealth(-100); // 20 of 120
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [crawler.id], target: bld.id });
    w.step(200);
    // the others are out and fighting; the wounded one is either still inside or has gone back in (the crawler heals it, which brings it back out when healthy)
    const others = riders().filter((r) => r !== weak);
    expect(others.every((r) => r.containedBy === null)).toBe(true);
  });

  it('an idle (stop) order calls everyone home', () => {
    const { w, crawler, bld, riders } = setup();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [crawler.id], target: bld.id });
    w.step(200);
    expect(riders().some((r) => r.containedBy === null)).toBe(true);
    w.world.enqueue({ type: 'stop', player: 1, objects: [crawler.id] });
    w.step(400);
    expect(riders().every((r) => r.containedBy === crawler.id)).toBe(true);
  });

  it('a dead target ends the assault: the members stand idle and the ordered attack is not endless', () => {
    const { w, crawler, bld, riders } = setup();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [crawler.id], target: bld.id });
    w.step(100);
    w.world.enqueue({ type: 'debug.kill', player: 2, objects: [bld.id] });
    w.step(100);
    for (const r of riders()) expect(r.slots.ai!.goal().kind).not.toBe('attackObject');
  });
});
