// 2050 units fight back (docs/decisions.md, "2050 units fight back", rules A to E). The measured matrix is `fightBackProbe.test.ts` and solar.io's report 14 is `defenceFightBack.test.ts`; these tests
// pin the single rules on small scenes of the shipped 2050 rules: the threat ranking, the re-pick on damage and on a timer, the orders that keep their target, the short chase, the
// Rail Battery's minimum range, and a save taken in the middle of a re-picked fight.
import { describe, expect, it } from 'vitest';
import type { SimObject, Target } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { threatTier } from '../../src/combat/threat';
import { boundingCircleRadius } from '../../src/spatial/geometry';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const FOUNDRY = 'u2050.Foundry'; // 1400 hit points, unarmed: tier 2 for everyone

const engaged = (o: SimObject): number | null => {
  const t: Target | null = o.slots.ai?.engagedVictim?.() ?? null;
  return t !== null && t.kind === 'object' ? t.id : null;
};
const retaliation = (w: U2050World, player = ARGENT): void => w.world.enqueue({ type: 'setRetaliation', player, on: true });
const fired = (w: U2050World, source: SimObject): { tick: number; at: number | null }[] =>
  w.events.filter((e) => e.type === 'weaponFired' && e.source === source.id).map((e) => ({ tick: e.tick, at: e.type === 'weaponFired' && e.target.kind === 'object' ? e.target.id : null }));
/** Keeps an object at full health so a scene's decoy never dies. */
const keepAlive = (w: U2050World, o: SimObject): void => { o.slots.body?.heal(o.slots.body.maxHealth); };

describe('rule A: the pick is by threat, then distance, then id', () => {
  it('an idle Sabre takes an armed Warden 150 away over an unarmed Foundry 90 away', () => {
    const w = u2050World(1, undefined, 400);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    w.make(FOUNDRY, KILN, 1090, 1000);
    const warden = w.make('u2050.Warden', KILN, 1000, 1150);
    expect(threatTier(me, warden)).toBe(0);
    w.run(100);
    expect(engaged(me)).toBe(warden.id);
  });

  it('a Lumen, which cannot hit a tank, is tier 1 for a Sabre; a Foundry is tier 2', () => {
    const w = u2050World(1, undefined, 400);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    expect(threatTier(me, w.make('u2050.Lumen', KILN, 1100, 1000))).toBe(1);
    expect(threatTier(me, w.make(FOUNDRY, KILN, 1100, 1100))).toBe(2);
  });

  it('a Rail Battery with a tank inside its minimum range and another beyond it fires at the far one, and does not flip between guard and idle', () => {
    const w = u2050World(1, undefined, 600);
    w.world.players[KILN]!.type = 'computer';
    retaliation(w);
    const rail = w.make('u2050.RailBattery', ARGENT, 1500, 1000);
    w.make('u2050.FusionPlant', ARGENT, 300, 300);
    w.run(60);
    const weapons = weaponsOf(rail)!;
    const range = weapons.maxRange();
    const near = w.make('u2050.Sabre', KILN, 1500 + 70 + 30, 1000); // inside the minimum range of 120
    const far = w.make('u2050.Sabre', KILN, 1500, 1000 + Math.round(range * 0.75));
    expect(weapons.inRange('primary', { kind: 'object', id: near.id })).toBe(false);
    expect(weapons.inRange('primary', { kind: 'object', id: far.id })).toBe(true);
    for (const t of [near, far]) w.world.enqueue({ type: 'attackObject', player: KILN, objects: [t.id], target: rail.id }, 'ai');
    let flips = 0;
    let last = rail.slots.ai!.stateName();
    for (let i = 0; i < 300; i++) {
      w.run(1);
      const now = rail.slots.ai!.stateName();
      if (now !== last && (now === 'idle' || last === 'idle')) flips++;
      last = now;
    }
    const shots = fired(w, rail);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((s) => s.at === far.id)).toBe(true); // never at the tank it cannot shoot
    expect(shots[0]!.tick).toBeLessThanOrEqual(90 + 60); // within 3 s of the first hit it takes
    expect(flips).toBeLessThanOrEqual(2); // before the fix: a flip every few ticks
  });
});

describe('rule B: an engagement switches target in place', () => {
  it('on damage: an idle Sabre shooting a Foundry turns on an armed Sabre that hits it', () => {
    const w = u2050World(1, undefined, 400);
    retaliation(w);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foundry = w.make(FOUNDRY, KILN, 940, 1000);
    w.run(90);
    expect(engaged(me)).toBe(foundry.id);
    const foe = w.make('u2050.Sabre', FRAY, 1000, 1130);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [foe.id], target: me.id });
    let switched = -1;
    for (let i = 0; i < 150 && switched < 0; i++) {
      w.run(1);
      if (engaged(me) === foe.id) switched = i;
    }
    expect(switched).toBeGreaterThanOrEqual(0);
    expect(me.slots.ai!.stateName()).toBe('attackObject'); // in place: the state did not change
  });

  it('a person\'s own attack order is kept until the target dies, whoever shoots', () => {
    const w = u2050World(1, undefined, 400);
    retaliation(w);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foundry = w.make(FOUNDRY, KILN, 940, 1000);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [me.id], target: foundry.id });
    const foe = w.make('u2050.Sabre', FRAY, 1000, 1130);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [foe.id], target: me.id });
    for (let i = 0; i < 150; i++) {
      w.run(1);
      keepAlive(w, foundry);
      expect(engaged(me)).toBe(foundry.id);
    }
    expect(w.events.some((e) => e.type === 'damaged' && e.victim === me.id)).toBe(true); // it was being shot all along
  });

  it('on a timer: a Sabre on a Foundry takes an armed Warden that comes into range without hitting it, within 30 ticks', () => {
    const w = u2050World(1, undefined, 400);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foundry = w.make(FOUNDRY, KILN, 940, 1000);
    w.run(90);
    expect(engaged(me)).toBe(foundry.id);
    const warden = w.make('u2050.Warden', KILN, 1000, 1150); // out of its own reach of 112, inside the Sabre's 177
    const spawned = w.world.tick;
    let at = -1;
    for (let i = 0; i < 60 && at < 0; i++) {
      w.run(1);
      keepAlive(w, foundry);
      if (engaged(me) === warden.id) at = w.world.tick - spawned;
    }
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThanOrEqual(30);
    expect(w.events.some((e) => e.type === 'damaged' && e.victim === me.id)).toBe(false); // nobody hit it: the timer did it
  });

  // Two armed enemies and a unit of Argent's: A (a Kiln Warden 150 away, out of its own reach of 112) is on the decoy and not shooting the unit; B (a Fray Sabre) is ordered at the unit.
  const twoEnemies = (order: 'self' | 'person', bothHit: boolean): { w: U2050World; me: SimObject; a: SimObject; b: SimObject; decoy: SimObject } => {
    const w = u2050World(3, undefined, 500);
    retaliation(w);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const decoy = w.make(FOUNDRY, FRAY, 1000, 1250);
    const a = w.make('u2050.Warden', KILN, 1000, 1150);
    w.world.enqueue(bothHit ? { type: 'attackObject', player: KILN, objects: [a.id], target: me.id } : { type: 'attackObject', player: KILN, objects: [a.id], target: decoy.id });
    if (order === 'person') w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [me.id], target: a.id });
    const b = w.make('u2050.Sabre', FRAY, 1000, 650);
    return { w, me, a, b, decoy };
  };
  const keepAll = (w: U2050World, ...os: SimObject[]): void => { for (const o of os) keepAlive(w, o); };

  it('a Sabre on a self-chosen armed Warden that is not shooting it turns on a second enemy that starts hitting it', () => {
    const { w, me, a, b, decoy } = twoEnemies('self', false);
    for (let i = 0; i < 90; i++) { w.run(1); keepAll(w, me, a, b, decoy); }
    expect(engaged(me)).toBe(a.id); // its own choice, and A is not hitting it
    expect(w.events.some((e) => e.type === 'damaged' && e.victim === me.id)).toBe(false);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [b.id], target: me.id });
    let at = -1;
    for (let i = 0; i < 200 && at < 0; i++) { w.run(1); keepAll(w, me, a, b, decoy); if (engaged(me) === b.id) at = i; }
    w.run(5);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(w.events.some((e) => e.type === 'weaponFired' && e.source === b.id && e.target.kind === 'object' && e.target.id === me.id)).toBe(true); // B was shooting it
  });

  it('with both enemies hitting it, a Sabre does not swap between them: at most one change of target in 600 ticks', () => {
    const { w, me, a, b, decoy } = twoEnemies('self', true);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [b.id], target: me.id });
    let changes = 0;
    let last: number | null = null;
    for (let i = 0; i < 600; i++) {
      w.run(1);
      keepAll(w, me, a, b, decoy);
      const now = engaged(me);
      if (now !== null && last !== null && now !== last) changes++;
      if (now !== null) last = now;
    }
    expect(w.events.filter((e) => e.type === 'damaged' && e.victim === me.id && e.source === a.id).length).toBeGreaterThan(2); // both really were hitting it
    expect(w.events.filter((e) => e.type === 'damaged' && e.victim === me.id && e.source === b.id).length).toBeGreaterThan(2);
    expect(changes).toBeLessThanOrEqual(1);
  });

  it('the same scene with a person\'s attack order on the Warden: the order is kept while the Sabre is shot by the other', () => {
    const { w, me, a, b, decoy } = twoEnemies('person', false);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [b.id], target: me.id });
    for (let i = 0; i < 300; i++) {
      w.run(1);
      keepAll(w, me, a, b, decoy);
      expect(engaged(me)).toBe(a.id);
    }
    expect(w.events.some((e) => e.type === 'damaged' && e.victim === me.id && e.source === b.id)).toBe(true);
  });

  it('a unit already on an armed target that can hit it never scans again', () => {
    const w = u2050World(1, undefined, 400);
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foe = w.make('u2050.Warden', KILN, 1000, 1100);
    const targeting = w.world.services.combat.targeting;
    const original = targeting.findRanked.bind(targeting);
    let scans = 0;
    targeting.findRanked = (obj, range, query) => { if (obj === me) scans++; return original(obj, range, query); };
    for (let i = 0; i < 300 && engaged(me) !== foe.id; i++) w.run(1);
    expect(engaged(me)).toBe(foe.id);
    const before = scans;
    for (let i = 0; i < 90; i++) { w.run(1); foe.slots.body?.heal(foe.slots.body.maxHealth); }
    expect(scans - before).toBe(0);
  });

  it('a skirmish AI\'s attack order is turned on a threat, and goes back to its target once the threat is dead', () => {
    const w = u2050World(1, undefined, 400);
    w.world.players[ARGENT]!.type = 'computer';
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foundry = w.make(FOUNDRY, KILN, 940, 1000);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [me.id], target: foundry.id }, 'ai');
    w.run(60);
    expect(engaged(me)).toBe(foundry.id);
    const foe = w.make('u2050.Warden', FRAY, 1000, 1100);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [foe.id], target: me.id });
    let turned = false;
    let back = false;
    for (let i = 0; i < 600 && !back; i++) {
      w.run(1);
      keepAlive(w, foundry);
      if (engaged(me) === foe.id) turned = true;
      if (turned && w.events.some((e) => e.type === 'objectDied' && e.victim === foe.id) && engaged(me) === foundry.id) back = true;
    }
    expect(turned).toBe(true);
    expect(back).toBe(true);
  });
});

describe('rule C: a short chase', () => {
  it('a computer\'s Sabre on a move fights a Spindle 25 beyond its reach, then takes its move up again', () => {
    const w = u2050World(1, undefined, 600);
    w.world.players[ARGENT]!.type = 'computer';
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [me.id], to: { x: 1000, y: 1500 } }, 'ai');
    w.run(30);
    const reach = weaponsOf(me)!.rangeOf('primary');
    const foe = w.make('u2050.Spindle', KILN, 1000 + reach + 25 + 2 * boundingCircleRadius(me.geometry), 1000); // out-ranges the Sabre
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [foe.id], target: me.id });
    let fought = false;
    let resumed = false;
    for (let i = 0; i < 900 && !resumed; i++) {
      w.run(1);
      me.slots.body?.heal(me.slots.body.maxHealth); // the Sabre wins this one
      if (engaged(me) === foe.id) fought = true;
      if (fought && w.events.some((e) => e.type === 'objectDied' && e.victim === foe.id)) {
        w.run(5);
        resumed = me.slots.ai!.stateName() === 'moveTo';
        break;
      }
    }
    expect(fought).toBe(true);
    expect(fired(w, me).some((s) => s.at === foe.id)).toBe(true);
    expect(resumed).toBe(true);
    expect(me.slots.ai!.goal()).toEqual({ kind: 'move', to: { x: 1000, y: 1500 } });
  });

  it('a shooter that is out of reach even after 60 units of closing is let go: a Sabre on a computer\'s move walks on from a Longbow', () => {
    const w = u2050World(1, undefined, 800);
    w.world.players[ARGENT]!.type = 'computer';
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [me.id], to: { x: 1000, y: 1700 } }, 'ai');
    w.run(30);
    const lb = w.make('u2050.Longbow', KILN, 1390, 1000);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [lb.id], target: me.id });
    for (let i = 0; i < 120; i++) {
      w.run(1);
      expect(engaged(me)).not.toBe(lb.id);
    }
    expect(me.slots.ai!.stateName()).toBe('moveTo');
  });
});

describe('save and load in the middle of a re-picked fight', () => {
  it('a save taken after a re-pick loads to the same hash and plays on to the same hash', () => {
    const build = (): { w: U2050World; me: SimObject; foe: SimObject } => {
      const w = u2050World(7, undefined, 400);
      retaliation(w);
      const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
      w.make(FOUNDRY, KILN, 940, 1000);
      w.run(90);
      const foe = w.make('u2050.Sabre', FRAY, 1000, 1130);
      w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [foe.id], target: me.id });
      return { w, me, foe };
    };
    const { w, me, foe } = build();
    for (let i = 0; i < 150 && engaged(me) !== foe.id; i++) w.run(1);
    expect(engaged(me)).toBe(foe.id); // re-picked
    w.run(10);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = u2050World(7, undefined, 400);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    const me2 = b.world.get(me.id)!;
    expect(engaged(me2)).toBe(foe.id);
    for (let i = 0; i < 400; i++) {
      w.run(1);
      b.run(1);
      if (i % 50 === 0) expect(b.world.hash()).toBe(w.world.hash());
    }
    expect(b.world.hash()).toBe(w.world.hash());
    expect(b.world.get(me.id) === undefined).toBe(w.world.get(me.id) === undefined);
    expect(w.events.some((e) => e.type === 'objectDied')).toBe(true); // the fight was played to an end
  });

  // The engagement's leash and home are private fields of the machine's current state; the tests read them to prove they are in the saved state, not just in the hash.
  const engagementOf = (o: SimObject): { leash: { cx: number; cy: number; radiusSq: number } | null; home: number } =>
    (o.components.find((c) => '$state' in c) as unknown as { $state: { current: { engagement: { leash: { cx: number; cy: number; radiusSq: number } | null; home: number } } } }).$state.current.engagement;
  const roundTrip = (w: U2050World): ReturnType<typeof w.world.checkpoint> => JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;

  it('a save taken in the middle of a fight-back chase (the leash set) restores the leash, the same hash, and plays on identically', () => {
    const reach = (me: SimObject): number => weaponsOf(me)!.rangeOf('primary');
    const w = u2050World(11, undefined, 600);
    w.world.players[ARGENT]!.type = 'computer';
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [me.id], to: { x: 1000, y: 1500 } }, 'ai');
    w.run(30);
    const foe = w.make('u2050.Spindle', KILN, 1000 + reach(me) + 25 + 2 * boundingCircleRadius(me.geometry), 1000); // out-ranges the Sabre
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [foe.id], target: me.id });
    for (let i = 0; i < 300 && !(engaged(me) === foe.id && engagementOf(me).leash !== null); i++) { w.run(1); keepAlive(w, me); }
    expect(engaged(me)).toBe(foe.id);
    const before = engagementOf(me);
    expect(before.leash).not.toBeNull();
    expect(before.leash!.radiusSq).toBeGreaterThan(0);
    expect(w.world.get(foe.id)!.slots.body!.health).toBeGreaterThan(0); // the fight is still on at the save

    const saved = roundTrip(w);
    const b = u2050World(11, undefined, 600);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    const after = engagementOf(b.world.get(me.id)!);
    expect(after.leash).toEqual(before.leash); // the leash came back from the save
    expect(after.home).toBe(before.home);
    expect(engaged(b.world.get(me.id)!)).toBe(foe.id);
    for (let i = 0; i < 600; i++) {
      w.run(1);
      b.run(1);
      keepAlive(w, me);
      keepAlive(b, b.world.get(me.id)!);
      if (i % 30 === 0) expect(b.world.hash()).toBe(w.world.hash());
    }
    expect(b.world.hash()).toBe(w.world.hash());
    expect(w.events.some((e) => e.type === 'objectDied' && e.victim === foe.id)).toBe(true); // the chase was played to its end
    expect(b.world.get(me.id)!.slots.ai!.stateName()).toBe(w.world.get(me.id)!.slots.ai!.stateName());
  });

  it('a save taken while a skirmish AI\'s ordered engagement has switched to a shooter restores its home, the same hash, and the unit still goes back to its ordered target', () => {
    const w = u2050World(5, undefined, 400);
    w.world.players[ARGENT]!.type = 'computer';
    const me = w.make('u2050.Sabre', ARGENT, 1000, 1000);
    const foundry = w.make(FOUNDRY, KILN, 940, 1000);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [me.id], target: foundry.id }, 'ai');
    w.run(60);
    expect(engaged(me)).toBe(foundry.id);
    const foe = w.make('u2050.Warden', FRAY, 1000, 1100);
    w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [foe.id], target: me.id });
    for (let i = 0; i < 300 && engaged(me) !== foe.id; i++) { w.run(1); keepAlive(w, foundry); }
    expect(engaged(me)).toBe(foe.id); // switched away from its home
    w.run(5);
    keepAlive(w, foundry);
    expect(engaged(me)).toBe(foe.id);
    const before = engagementOf(me);
    expect(before.home).toBe(foundry.id);

    const saved = roundTrip(w);
    const b = u2050World(5, undefined, 400);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    const me2 = b.world.get(me.id)!;
    expect(engagementOf(me2).home).toBe(foundry.id); // the home came back from the save
    expect(engaged(me2)).toBe(foe.id);
    let back = -1;
    for (let i = 0; i < 600; i++) {
      w.run(1);
      b.run(1);
      keepAlive(w, foundry);
      keepAlive(b, b.world.get(foundry.id)!);
      if (back < 0 && w.events.some((e) => e.type === 'objectDied' && e.victim === foe.id) && engaged(me) === foundry.id) back = i;
      if (i % 30 === 0) expect(b.world.hash()).toBe(w.world.hash());
    }
    expect(b.world.hash()).toBe(w.world.hash());
    expect(back).toBeGreaterThanOrEqual(0); // the original went back to the ordered target once the shooter was dead
    expect(engaged(b.world.get(me.id)!)).toBe(engaged(me)); // and so did the restored one, on the same tick of play
  });
});
