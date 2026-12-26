// The 2050 air game on the committed ruleset (content/packs/u2050-rules), the real engine parts, a flat map (2026-10-22 audit, root cause 15):
// rotorcraft fly where they are sent at their ruleset speed, jets hit what they are sent against, and anti-air shoots aircraft down.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

describe('2050 rotorcraft fly where they are sent', () => {
  // every 2050 rotorcraft (hover locomotor, ruleset speed 90) from an order 230 units west: it must arrive, at about its ruleset speed
  for (const [template, owner] of [['Mantis', ARGENT], ['Ferry', ARGENT], ['Bison', KILN]] as const) {
    it(`${template} reaches its move target at about its ruleset speed`, () => {
      const w = u2050World(1);
      const x0 = 700;
      const heli = w.make(`u2050.${template}`, owner, x0, 1000);
      w.world.enqueue({ type: 'move', player: owner, objects: [heli.id], to: { x: x0 - 230, y: 1000 } });
      let peak = 0;
      let last = { x: heli.pos.x, y: heli.pos.y };
      for (let i = 0; i < 600 && Math.hypot(heli.pos.x - (x0 - 230), heli.pos.y - 1000) > 12; i++) {
        w.run(1);
        peak = Math.max(peak, Math.hypot(heli.pos.x - last.x, heli.pos.y - last.y) * 30);
        last = { x: heli.pos.x, y: heli.pos.y };
      }
      expect(Math.hypot(heli.pos.x - (x0 - 230), heli.pos.y - 1000)).toBeLessThan(12);
      expect(heli.pos.z).toBeGreaterThan(90); // it rose to its preferred height (100 above the ground) on the way
      expect(peak).toBeGreaterThan(80); // 90 a second in the ruleset; the audit saw 15.6
      expect(peak).toBeLessThan(95);
    });
  }

  it('a second order sends it back the other way (a flier that kept its heading would fail this)', () => {
    const w = u2050World(1);
    const heli = w.make('u2050.Mantis', ARGENT, 700, 1000);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [heli.id], to: { x: 470, y: 1000 } });
    w.run(240);
    expect(heli.pos.x).toBeLessThan(480);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [heli.id], to: { x: 700, y: 1300 } });
    w.run(330);
    expect(Math.hypot(heli.pos.x - 700, heli.pos.y - 1300)).toBeLessThan(12);
  });
});

describe('2050 jets hit what they are sent against', () => {
  for (const [template, owner] of [['Comet', ARGENT], ['Shade', ARGENT], ['Shrike', ARGENT], ['Flint', KILN]] as const) {
    it(`${template} attacks an enemy structure and damages it`, () => {
      const w = u2050World(1);
      const jet = w.make(`u2050.${template}`, owner, 700, 1000);
      const target = w.make(owner === ARGENT ? 'u2050.SupplyYard' : 'u2050.Depot', owner === ARGENT ? KILN : ARGENT, 560, 1000);
      const hp0 = target.slots.body!.health;
      w.world.enqueue({ type: 'attackObject', player: owner, objects: [jet.id], target: target.id });
      w.run(600);
      const fired = w.events.filter((e) => e.type === 'weaponFired' && e.source === jet.id);
      const hits = w.events.filter((e) => e.type === 'damaged' && e.victim === target.id && e.source === jet.id);
      expect(fired.length, `${template} fired`).toBeGreaterThan(0);
      expect(hits.length, `${template} hit`).toBeGreaterThan(0);
      expect(target.slots.body!.health).toBeLessThan(hp0);
    });
  }
});

describe('2050 jets fire whatever state the order finds them in', () => {
  // A jet cannot stop. Without Zero Hour's minimum speed and circling radius (Loco_Jet had none) it crept to a stand over its target, and without the weapons' acceptable aim delta
  // (30 degrees for missiles, 45 for bombs; the ruleset carried 0, a 2 degree window) it circled the target in a loop that never lined up: after 90 or 210 ticks of idling the
  // Shrike never fired in 12.5 s. The order arrives after every idle time from 0 to 285 ticks, in steps that cover both failing phases.
  const idles = [0, 30, 60, 90, 120, 150, 180, 210, 240, 285];
  for (const template of ['Shrike', 'Comet']) {
    it(`${template} fires at an enemy structure within 12.5 s of the order, whenever the order lands`, () => {
      const silent: number[] = [];
      for (const idle of idles) {
        const w = u2050World(1);
        const jet = w.make(`u2050.${template}`, ARGENT, 700, 1000);
        w.run(idle);
        const target = w.make('u2050.Depot', KILN, 560, 1000); // seen only now, so the jet has not shot at it on its own
        w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [jet.id], target: target.id });
        const shots = w.run(375).filter((e) => e.type === 'weaponFired' && e.source === jet.id).length;
        if (shots === 0) silent.push(idle);
      }
      expect(silent, `idle ticks after which ${template} never fired`).toEqual([]);
    });
  }

  for (const template of ['Shrike', 'Comet']) {
    it(`${template} fires on a target set 140 units ahead of it while it is part-way through a move order, at every phase of its flight`, () => {
      // with a turn rate of 90 degrees a second a jet at 150 a second cannot turn inside 95 units and circled such a target without lining up; the silent phases were these
      const silent: number[] = [];
      for (const n of [150, 240, 255, 330, 345, 405, 420]) {
        const w = u2050World(1);
        const jet = w.make(`u2050.${template}`, ARGENT, 700, 1000);
        w.world.enqueue({ type: 'move', player: ARGENT, objects: [jet.id], to: { x: 470, y: 1000 } });
        w.run(n);
        const target = w.make('u2050.Depot', KILN, jet.pos.x + 140, jet.pos.y);
        w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [jet.id], target: target.id });
        const shots = w.run(375).filter((e) => e.type === 'weaponFired' && e.source === jet.id).length;
        if (shots === 0) silent.push(n);
      }
      expect(silent, `ticks into the move after which ${template} never fired`).toEqual([]);
    });
  }

  it('a jet in the air never slows below its minimum speed (Zero Hour: wings cannot hover); the 2050 jets crept to a crawl without one', () => {
    const w = u2050World(1);
    const jet = w.make('u2050.Shrike', ARGENT, 700, 1000);
    const target = w.make('u2050.Depot', KILN, 560, 1000);
    w.run(120);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [jet.id], target: target.id });
    let slowest = Infinity;
    let last = { x: jet.pos.x, y: jet.pos.y };
    for (let i = 0; i < 300; i++) {
      w.run(1);
      slowest = Math.min(slowest, Math.hypot(jet.pos.x - last.x, jet.pos.y - last.y) * 30);
      last = { x: jet.pos.x, y: jet.pos.y };
    }
    expect(slowest).toBeGreaterThan(80); // the ruleset's minimum is 100 a second
  });

  it('a Shrike has four missiles in a clip and fires all four on the run', () => {
    const w = u2050World(1);
    const jet = w.make('u2050.Shrike', ARGENT, 700, 1000);
    const target = w.make('u2050.Depot', KILN, 560, 1000);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [jet.id], target: target.id });
    const shots = w.run(375).filter((e) => e.type === 'weaponFired' && e.source === jet.id).length;
    expect(shots).toBe(4);
  });
});

describe('2050 anti-air shoots aircraft down', () => {
  // the Lumen (Argent), the Thresher (Kiln) and the Fray flak nest are the anti-air; each is ordered against an enemy rotorcraft hovering within its range
  const cases: { aa: string; aaOwner: number; air: string; airOwner: number; structure: boolean }[] = [
    { aa: 'Lumen', aaOwner: ARGENT, air: 'Bison', airOwner: KILN, structure: false },
    { aa: 'Thresher', aaOwner: KILN, air: 'Ferry', airOwner: ARGENT, structure: false }, // the Mantis now fights back and wins against a lone Thresher (task A), so the Thresher's target is the unarmed Ferry
    { aa: 'FlakNest', aaOwner: FRAY, air: 'Mantis', airOwner: ARGENT, structure: true },
  ];
  for (const c of cases) {
    it(`${c.aa} fires on a ${c.air} and brings it down`, () => {
      const w = u2050World(1);
      const aa = w.make(`u2050.${c.aa}`, c.aaOwner, 700, 1000);
      const air = w.make(`u2050.${c.air}`, c.airOwner, 740, 1000, 100);
      w.run(60); // settle at the hover height
      expect(air.pos.z).toBeGreaterThan(50);
      w.world.enqueue({ type: 'attackObject', player: c.aaOwner, objects: [aa.id], target: air.id });
      const dead = (o: SimObject): boolean => w.events.some((e) => e.type === 'objectDestroyed' && e.id === o.id);
      let done = false;
      for (let i = 0; i < 1800 && !done; i++) {
        w.run(1);
        done = dead(air);
      }
      const fired = w.events.filter((e) => e.type === 'weaponFired' && e.source === aa.id);
      expect(fired.length, `${c.aa} fired`).toBeGreaterThan(0);
      expect(done, `${c.air} destroyed`).toBe(true);
    });
  }

  it('the anti-air weapons are anti-air by the same rule as Zero Hour: every 2050 aircraft is a vehicle too, so a weapon that targets airborne vehicles can pick it', () => {
    const w = u2050World(1);
    for (const t of ['Mantis', 'Ferry', 'Bison', 'Comet', 'Shade', 'Shrike', 'Flint']) {
      const kinds = w.world.content.template(`u2050.${t}`)!.kinds;
      expect(kinds, t).toContain('aircraft');
      expect(kinds, t).toContain('vehicle');
    }
  });
});
