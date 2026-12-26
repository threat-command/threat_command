// solar.io's 2050 skirmish reports of 2026-10-23 (reports/20261023-22*): the Mender, the Kiln artillery, the Kite and the Conductor's drones, on the committed ruleset
// (content/packs/u2050-rules), the real engine parts and a flat map. Each test names the report it pins; the numbers are written out, never derived from the rules.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

const hp = (o: SimObject): number => o.slots.body!.health;
const drones = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.SwarmDrone');
const hurt = (o: SimObject, amount: number): void => o.slots.body!.changeHealth(-amount);

describe('report 220423: an army under fire fights back only when it is not on a plain move', () => {
  /** Three Kiln Levies sent past an Argent Warden that shoots them; how many shots they fire at it and where the column is after ten seconds. */
  function pass(order: 'move' | 'attackMove'): { shots: number; x: number } {
    const w = u2050World(1);
    const levies = [0, 1, 2].map((i) => w.make('u2050.Levy', KILN, 300, 480 + i * 20));
    const warden = w.make('u2050.Warden', ARGENT, 560, 520);
    w.world.enqueue({ type: order, player: KILN, objects: levies.map((l) => l.id), to: { x: 1100, y: 500 } });
    const ev = w.run(300);
    const shots = ev.filter((e) => e.type === 'weaponFired' && levies.some((l) => l.id === e.source)).length;
    return { shots, x: Math.max(...levies.map((l) => l.pos.x)) };
  }

  it('on attack-move (what the 2050 AI now orders) the Levies stop and shoot the Warden; on a plain move they walk by without firing', () => {
    const walking = pass('move');
    const fighting = pass('attackMove');
    expect(walking.shots).toBe(0);
    expect(walking.x).toBeGreaterThan(450);
    expect(fighting.shots).toBeGreaterThan(5);
  });
});

describe('report 221142: the Mender heals friendly vehicles near it', () => {
  it('a damaged Sabre 80 units away is repaired; one 300 away, an enemy tank and a structure beside it are not', () => {
    const w = u2050World(1);
    const md = w.make('u2050.Mender', ARGENT, 500, 500);
    const near = w.make('u2050.Sabre', ARGENT, 580, 500);
    const far = w.make('u2050.Sabre', ARGENT, 800, 500);
    const enemy = w.make('u2050.Hark', KILN, 500, 580); // an unarmed Kiln support vehicle: nothing shoots the Argent units
    const depot = w.make('u2050.Depot', ARGENT, 420, 440);
    const warden = w.make('u2050.Warden', ARGENT, 500, 420);
    for (const o of [near, far, enemy, depot]) hurt(o, 200);
    hurt(warden, 60);
    const before = [near, far, enemy, depot].map(hp);
    w.run(300); // ten seconds: six hit points a second
    expect(hp(near)).toBeGreaterThanOrEqual(before[0]! + 45);
    expect(hp(near)).toBeLessThanOrEqual(before[0]! + 65);
    expect(hp(far)).toBe(before[1]);
    expect(hp(enemy)).toBe(before[2]);
    expect(hp(depot)).toBe(before[3]);
    expect(hp(warden)).toBeGreaterThanOrEqual(60 + 45); // the infantry heal it always had
    expect(hp(md)).toBe(170); // it does not heal itself
  });

  it('with the old infantry-only aura the Sabre is not repaired (the test can fail)', () => {
    const w = u2050World(1, (files: RulesFiles) => {
      const mender = (files.objects!.entries as Array<{ id: string; components: Array<{ type: string; config: Record<string, unknown> }> }>).find((e) => e.id === 'u2050.Mender')!;
      const aura = mender.components.find((c) => c.type === 'autoHeal')!;
      aura.config['requiredKindOf'] = ['infantry'];
      aura.config['forbiddenKindOf'] = [];
    });
    w.make('u2050.Mender', ARGENT, 500, 500);
    const near = w.make('u2050.Sabre', ARGENT, 580, 500);
    hurt(near, 200);
    w.run(300);
    expect(hp(near)).toBe(40);
  });
});

describe('report 222020: the Kiln artillery blast is a small radius with a falloff ring', () => {
  /** Fires the artillery once at a Warden standing at the target spot with Wardens around it; returns each ring Warden's health after the first volley. */
  function volley(gun: string, rings: number[]): { target: number; rings: number[]; shots: number } {
    const w = u2050World(1);
    const piece = w.make(`u2050.${gun}`, KILN, 300, 1000);
    const target = w.make('u2050.Warden', ARGENT, 600, 1000);
    const around = rings.map((d) => w.make('u2050.Warden', ARGENT, 600, 1000 + d));
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [piece.id], target: target.id });
    let shots = 0;
    for (let i = 0; i < 400 && shots === 0; i++) shots += w.run(1).filter((e) => e.type === 'damaged' && e.source === piece.id).length > 0 ? 1 : 0;
    expect(shots, `${gun} fired`).toBe(1);
    return { target: hp(target), rings: around.map(hp), shots };
  }

  it('Pyre: the direct hit and a unit 20 away die, one 40 away is hurt, nothing from 60 units out is touched (a flat radius of 50 killed the 60 as well)', () => {
    const r = volley('Pyre', [20, 40, 60, 90, 150]);
    expect(r.target).toBeLessThanOrEqual(0);
    expect(r.rings[0]).toBeLessThanOrEqual(0);
    expect(r.rings[1]).toBeGreaterThan(55);
    expect(r.rings[1]).toBeLessThan(100); // 40 damage at 130 percent against infantry: 52 of 145 gone
    expect(r.rings.slice(2)).toEqual([145, 145, 145]);
  });

  it('Ember: the direct hit and a unit 15 away are hurt, one 30 away barely, nothing from 45 units out (a flat radius of 35 hit the 45 as well)', () => {
    const r = volley('Ember', [15, 30, 45, 80]);
    expect(r.target).toBeLessThan(75);
    expect(r.rings[0]).toBeLessThan(90);
    expect(r.rings[1]).toBeGreaterThan(95);
    expect(r.rings[1]).toBeLessThan(125);
    expect(r.rings.slice(2)).toEqual([145, 145]);
  });

  it('a Pyre needs many shells for a building: after two hits a Depot (1100) has lost 404 (320 from the shells, 84 from the Slag each shell leaves), and five finish it (six before the Slag: its damage tiers add the extra damage each hit)', () => {
    const w = u2050World(1);
    const pyre = w.make('u2050.Pyre', KILN, 300, 1000);
    const depot = w.make('u2050.Depot', ARGENT, 600, 1000);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [pyre.id], target: depot.id });
    let hits = 0;
    let afterTwo = 900;
    for (let i = 0; i < 4000 && hp(depot) > 0 && w.world.get(depot.id) !== undefined; i++) {
      const n = w.run(1).filter((e) => e.type === 'damaged' && e.victim === depot.id && e.source === pyre.id).length;
      hits += n;
      if (hits === 2 && n > 0) afterTwo = hp(depot);
    }
    // Kiln pass (Pyre heat zone): every shell that lands makes a Field_Slag patch that burns a structure 6 every 15 ticks for 7 s (14 burns = 84 on the Depot by the second hit).
    expect(afterTwo).toBe(696);
    expect(hits).toBe(5);
  });
});

describe('report 220241: the Kite flies, and only anti-air can shoot it', () => {
  it('it hovers 70 above the ground, counts as an air target, and a tank cannot choose it while the Thresher can', () => {
    const w = u2050World(1);
    const kite = w.make('u2050.Kite', ARGENT, 500, 500);
    const anvil = w.make('u2050.Anvil', KILN, 600, 500);
    const thresher = w.make('u2050.Thresher', KILN, 600, 560);
    w.run(150);
    expect(kite.pos.z).toBeGreaterThan(60);
    expect(kite.pos.z).toBeLessThan(80);
    expect(hasStatus(kite.status, 'airborneTarget')).toBe(true);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [kite.id], to: { x: 560, y: 480 } }); // a Kite standing still is stealthed: it must be seen to be shot at
    w.run(10);
    expect(anvil.slots.weapons!.chooseFor({ kind: 'object', id: kite.id })).toBeNull();
    expect(thresher.slots.weapons!.chooseFor({ kind: 'object', id: kite.id })).not.toBeNull();
    const kitesHp = hp(kite);
    w.run(300);
    expect(w.events.filter((e) => e.type === 'weaponFired' && e.source === anvil.id)).toEqual([]);
    expect(w.events.filter((e) => e.type === 'damaged' && e.victim === kite.id && e.source === anvil.id)).toEqual([]);
    expect(hp(kite)).toBeLessThanOrEqual(kitesHp); // only the Thresher's rounds can land on it: the Anvil, 100 units off and well inside its range of 160, never fires
  });

  it('a produced Kite rises too, and flies where it is sent', () => {
    const w = u2050World(1);
    const foundry = w.make('u2050.Foundry', ARGENT, 500, 500);
    w.world.enqueue({ type: 'train', player: ARGENT, objects: [foundry.id], template: 'u2050.Kite', gather: false });
    w.run(600);
    const kite = w.world.objects().find((o) => o.template.id === 'u2050.Kite')!;
    expect(kite).toBeDefined();
    expect(kite.pos.z).toBeGreaterThan(60);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [kite.id], to: { x: 800, y: 800 } });
    w.run(300);
    expect(Math.hypot(kite.pos.x - 800, kite.pos.y - 800)).toBeLessThan(15);
    expect(kite.pos.z).toBeGreaterThan(60);
  });
});

describe('reports 221521 and 221708: the Conductor\'s drones fly with their master and never jam it', () => {
  it('four drones hover about 22 above the ground, in the air layer, and follow the Conductor 300 units across the map', () => {
    const w = u2050World(1);
    const c = w.make('u2050.Conductor', ARGENT, 500, 500);
    w.run(150);
    const ds = drones(w);
    expect(ds).toHaveLength(4);
    for (const d of ds) {
      expect(d.pos.z).toBeGreaterThan(15);
      expect(d.pos.z).toBeLessThan(30);
      expect(d.layer).toBe('air');
      expect(d.slots.slaved!.master).toBe(c.id);
      expect(hasStatus(d.status, 'unselectable')).toBe(true); // the player commands the Conductor, not its drones
    }
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [c.id], to: { x: 800, y: 500 } });
    w.run(500);
    for (const d of ds) expect(Math.hypot(d.pos.x - c.pos.x, d.pos.y - c.pos.y)).toBeLessThan(80);
    expect(c.pos.x).toBeGreaterThan(780);
  });

  it('a Conductor that garrisons a building does not strand its drones beside it: they hover over it, and the Conductor gets in', () => {
    const w = u2050World(1);
    const rb = w.make('u2050.Blockhouse', ARGENT, 700, 500); // FI-6a-1: the Rail Battery holds nobody; the Blockhouse is a garrisonable building (owned by the Argent player for this proof)
    const c = w.make('u2050.Conductor', ARGENT, 500, 500);
    w.run(100);
    w.world.enqueue({ type: 'enter', player: ARGENT, objects: [c.id], target: rb.id });
    w.run(500);
    expect(c.containedBy).toBe(rb.id);
    for (const d of drones(w)) {
      expect(d.slots.ai!.stateName()).toBe('idle'); // arrived, not still trying to walk into the footprint (ground drones were 'moveTo' there for ever)
      expect(Math.hypot(d.pos.x - rb.pos.x, d.pos.y - rb.pos.y)).toBeLessThan(90);
    }
  });

  it('when the Conductor dies its drones die with it', () => {
    const w = u2050World(1);
    const c = w.make('u2050.Conductor', ARGENT, 500, 500);
    w.run(100);
    const ds = drones(w);
    expect(ds).toHaveLength(4);
    w.world.destroy(c.id);
    w.run(90);
    for (const d of ds) expect(w.world.get(d.id) === undefined || hasStatus(d.status, 'dying') || hasStatus(d.status, 'destroyed')).toBe(true);
  });
});
