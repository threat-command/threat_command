// Argent's Mesh (docs/plans/2050-faction-identity.md section 4.1 and FI-3, docs/components/mesh.md) on the real 2050 rules, flat map. The numbers are written out here:
// the Command Hub at (600,500) is the anchor; a node joins while it stands within 400 of the Hub; a joined node gives its side's units within 250 the weapon condition `mesh`
// (+25 percent range, the 2050 bonus row). The Conductor's drones attack only where a joined node reaches them.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { bodyOf, weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

const meshOn = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('mesh');
const drones = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.SwarmDrone');
const dist = (a: SimObject, b: SimObject): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

describe('the Mesh condition: a joined node gives its side\'s units inside its radius the bonus, and nothing else', () => {
  it('a Longbow 120 from the Hub has the condition; the same Longbow with no Hub on the map has none', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    const inside = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(2);
    expect(meshOn(inside)).toBe(true);
    const alone = u2050World(1);
    const lone = alone.make('u2050.Longbow', ARGENT, 600, 620);
    alone.run(2);
    expect(meshOn(lone)).toBe(false);
  });

  it('a Longbow beyond the radius of every joined node does not have the condition', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const outside = w.make('u2050.Longbow', ARGENT, 600, 900); // 400 from the Hub, beyond its 250 radius
    w.run(2);
    expect(meshOn(outside)).toBe(false);
  });

  it('a Kite flown 700 from the Hub joins nothing: a Longbow beside it has no condition, and the base is untouched', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    const kite = w.make('u2050.Kite', ARGENT, 1300, 500);
    const farLongbow = w.make('u2050.Longbow', ARGENT, 1300, 620);
    const baseLongbow = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(2);
    expect(dist(kite, hub)).toBeGreaterThan(400);
    expect(meshOn(farLongbow)).toBe(false);
    expect(meshOn(baseLongbow)).toBe(true);
  });

  it('a Kite within 400 of the Hub joins, and gives its own neighbourhood the condition', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const hub = w.world.objects().find((o) => o.template.id === 'u2050.CommandHub') as SimObject;
    const kite = w.make('u2050.Kite', ARGENT, 900, 500); // 300 from the Hub: joined
    const near = w.make('u2050.Longbow', ARGENT, 1000, 620); // 150 from the Kite
    w.run(2);
    expect(dist(kite, hub)).toBeLessThan(400);
    expect(meshOn(near)).toBe(true);
  });

  describe('a Kite carries the Mesh one hop past a joined Relay Pylon (Hub at (600,500), pylon at (980,500), 380 out)', () => {
    const base = (): { w: U2050World; pylon: SimObject } => {
      const w = u2050World(1);
      w.make('u2050.CommandHub', ARGENT, 600, 500);
      return { w, pylon: w.make('u2050.RelayPylon', ARGENT, 980, 500) };
    };

    it('a Kite 750 from the Hub and 370 from the pylon joins: the Longbow 120 under it has the condition', () => {
      const { w } = base();
      w.make('u2050.Kite', ARGENT, 1350, 500);
      const under = w.make('u2050.Longbow', ARGENT, 1350, 620);
      w.run(2);
      expect(meshOn(under)).toBe(true);
    });

    it('the pylon\'s own rule is unchanged: a pylon 750 from the Hub does not join through another pylon', () => {
      const { w } = base();
      const far = w.make('u2050.RelayPylon', ARGENT, 1350, 500); // 370 from the joined pylon, 750 from the Hub
      const under = w.make('u2050.Longbow', ARGENT, 1350, 620);
      w.run(2);
      expect(dist(far, w.world.objects().find((o) => o.template.id === 'u2050.CommandHub') as SimObject)).toBeGreaterThan(700);
      expect(meshOn(under)).toBe(false);
    });

    it('a second Kite 350 beyond the first does not join through it', () => {
      const { w } = base();
      w.make('u2050.Kite', ARGENT, 1350, 500);
      w.make('u2050.Kite', ARGENT, 1700, 500);
      const first = w.make('u2050.Longbow', ARGENT, 1350, 620);
      const second = w.make('u2050.Longbow', ARGENT, 1700, 620);
      w.run(2);
      expect(meshOn(first)).toBe(true);
      expect(meshOn(second)).toBe(false);
    });

    it('a Kite does not join through a pylon that is itself out of the Hub\'s reach', () => {
      const w = u2050World(1);
      w.make('u2050.CommandHub', ARGENT, 600, 500);
      w.make('u2050.RelayPylon', ARGENT, 1100, 500); // 500 from the Hub: not joined
      w.make('u2050.Kite', ARGENT, 1450, 500); // 350 from that pylon, 850 from the Hub
      const under = w.make('u2050.Longbow', ARGENT, 1450, 620);
      w.run(2);
      expect(meshOn(under)).toBe(false);
    });

    it('a Kite does not join through a mobile node: a Forward Relay joins nothing through, and a Kite beside it joins nothing', () => {
      const w = u2050World(1);
      w.make('u2050.CommandHub', ARGENT, 600, 500);
      w.make('u2050.ForwardRelay', ARGENT, 1500, 500); // its own anchor: joined wherever it stands
      const kiteUnder = w.make('u2050.Kite', ARGENT, 1750, 500); // 250 from the relay, far from the Hub and any pylon
      const longbow = w.make('u2050.Longbow', ARGENT, 1900, 500); // 150 from the Kite, 400 from the relay: only the Kite could reach it
      w.run(2);
      expect(dist(kiteUnder, longbow)).toBeLessThan(250);
      expect(meshOn(longbow)).toBe(false);
    });

    it('the Kite\'s bonus goes when the pylon dies', () => {
      const { w, pylon } = base();
      w.make('u2050.Kite', ARGENT, 1350, 500);
      const under = w.make('u2050.Longbow', ARGENT, 1350, 620);
      w.run(2);
      expect(meshOn(under)).toBe(true);
      bodyOf(pylon)!.kill(null);
      w.run(6);
      expect(meshOn(under)).toBe(false);
    });
  });

  it('when the Hub dies the condition goes at once: the joined nodes left lose their anchor', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    const longbow = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(2);
    expect(meshOn(longbow)).toBe(true);
    bodyOf(hub)!.kill(null);
    w.run(1);
    expect(meshOn(longbow)).toBe(false);
  });
});

describe('the Conductor\'s drones attack only inside the Mesh and fly back to their master outside it', () => {
  it('inside the Mesh the drones fire at the master\'s target', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const c = w.make('u2050.Conductor', ARGENT, 600, 620); // 120 from the Hub
    const depot = w.make('u2050.Depot', KILN, 600, 760); // the drones stand about 75 from the master, toward it: inside the Mesh
    w.run(60);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [c.id], target: depot.id });
    const ids = new Set(drones(w).map((d) => d.id));
    expect(ids.size).toBe(4);
    const events = w.run(300);
    expect(events.filter((e) => e.type === 'weaponFired' && ids.has(e.source)).length).toBeGreaterThan(0);
  });

  it('outside it the drones do not fire, even while the master attacks a target, and they stay with the master', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const c = w.make('u2050.Conductor', ARGENT, 600, 900); // 400 from the Hub: the drones hover within about 35 of it, all beyond the 250 radius
    const depot = w.make('u2050.Depot', KILN, 600, 1040); // the Conductor's own gun reaches it; the drones' would fire from about 75 out from the master
    w.run(60);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [c.id], target: depot.id });
    const ds = drones(w);
    const ids = new Set(ds.map((d) => d.id));
    const events = w.run(300);
    expect(events.filter((e) => e.type === 'weaponFired' && ids.has(e.source))).toHaveLength(0);
    for (const d of ds) expect(dist(d, c)).toBeLessThan(50);
    expect(c.slots.ai!.goal().kind).toBe('attackObject'); // the master is still attacking: the drones stood down by the Mesh, not by an order
  });
});
