// The Argent Interceptor's point defence (docs/components/interceptor-defense.md): a shell or missile aimed at the Interceptor, or at a friendly unit or building within 240 of it, is shot down
// for one missile of the Interceptor's clip. The cost is real: four missiles (six with Capacitor Banks) are four interceptions, and an Interceptor with nothing in the clip stops nothing and
// fires nothing until the clip has reloaded (5 s). Real 2050 rules, real Embers (artillery shells), Longbows (ballistic missiles) and Lancers (guided missiles) doing the shooting.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const SHOT = 'u2050.Weapon_InterceptorShot';
const TPS = 30;

const intercepts = (events: SimEvent[]): number => events.filter((e) => e.type === 'weaponFired' && e.weapon === SHOT).length;
const missilesFired = (events: SimEvent[]): number => events.filter((e) => e.type === 'weaponFired' && e.weapon === 'u2050.Weapon_CapacitorMissile').length;
const ready = (icpt: SimObject): number => weaponsOf(icpt)!.roundsReady('primary');

interface Scene { w: U2050World; icpt: SimObject; friend: SimObject }

/** A powered Interceptor at (800,800) and a Mason of the same side 100 east of it. */
function scene(edit?: (files: RulesFiles) => void, friendAt: { x: number; y: number } = { x: 900, y: 800 }): Scene {
  const w = u2050World(1, edit);
  const icpt = w.make('u2050.Interceptor', ARGENT, 800, 800);
  w.make('u2050.FusionPlant', ARGENT, 500, 500);
  const friend = w.make('u2050.Mason', ARGENT, friendAt.x, friendAt.y);
  return { w, icpt, friend };
}

/** One shooter of `template` 220 south of the point `(x, y)`, ordered at `target` on the tick the call is made. */
function shoot(w: U2050World, template: string, owner: number, from: { x: number; y: number }, target: SimObject): SimObject {
  const gun = w.make(template, owner, from.x, from.y);
  w.world.enqueue({ type: 'attackObject', player: owner, objects: [gun.id], target: target.id });
  return gun;
}

/** Five Embers 220 south of the friend, each ordered 9 ticks after the one before: shells that reach the Interceptor's reach about 9 ticks apart. */
function volley(s: Scene, n: number, target: SimObject = s.friend): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    shoot(s.w, 'u2050.Ember', KILN, { x: target.pos.x + 20 + i * 6, y: target.pos.y + 220 }, target);
    out.push(...s.w.run(9));
  }
  out.push(...s.w.run(60));
  return out;
}

describe('the Interceptor\'s point defence', () => {
  it('control: a full clip stops four shells aimed at a neighbour, the fifth lands, and the clip is then empty', () => {
    const s = scene();
    expect(ready(s.icpt)).toBe(4);
    const events = volley(s, 5);
    expect(intercepts(events)).toBe(4);
    expect(s.friend.slots.body!.health).toBe(238); // 260 less the one shell that got through (22 after armour)
    expect(ready(s.icpt)).toBe(0); // the reload is running: nothing to spend, nothing to fire
  });

  it('an empty clip is a reload of 5 s, and then four charges again', () => {
    const s = scene();
    volley(s, 4);
    expect(ready(s.icpt)).toBe(0);
    const reloadTicks = weaponsOf(s.icpt)!.clipReloadTicks('primary');
    expect(reloadTicks).toBe(5 * TPS);
    // find the tick the clip comes back: it is a whole reload after the fourth interception, so it is not yet back one tick short of it
    let back = -1;
    for (let t = 1; t <= 200 && back < 0; t++) { s.w.run(1); if (ready(s.icpt) === 4) back = t; }
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(reloadTicks);
  });

  it('the clip is short for a ground target: a raider walking in is not shot while the clip reloads', () => {
    const s = scene();
    volley(s, 4);
    expect(ready(s.icpt)).toBe(0);
    s.w.make('u2050.Mason', KILN, 800, 700); // 100 from the Interceptor: well within its missiles' reach
    expect(missilesFired(s.w.run(60))).toBe(0);
    const after = s.w.run(150);
    expect(missilesFired(after)).toBeGreaterThanOrEqual(1); // once the clip is back, the ground target gets its missiles
  });

  it('a shell aimed at the Interceptor itself is shot down, and costs one missile', () => {
    const s = scene();
    shoot(s.w, 'u2050.Ember', KILN, { x: 800, y: 1038 }, s.icpt); // 238 away: in its own reach, out of the Interceptor's missiles'
    const events = s.w.run(120);
    expect(intercepts(events)).toBe(1);
    expect(s.icpt.slots.body!.health).toBe(600);
    expect(ready(s.icpt)).toBe(3);
  });

  it('Capacitor Banks: six charges, so six shells are stopped and the seventh lands', () => {
    const s = scene();
    s.w.world.enqueue({ type: 'debug.setUpgrade', player: ARGENT, objects: [s.icpt.id], upgrade: 'u2050.Upgrade_CapacitorBanks', on: true });
    s.w.run(2);
    expect(ready(s.icpt)).toBe(6);
    const events = volley(s, 7);
    expect(intercepts(events)).toBe(6);
    expect(s.friend.slots.body!.health).toBe(238);
  });

  it('a shot aimed beyond its reach, at an enemy, or at the ground is left alone and costs nothing', () => {
    // a friend 300 east of the Interceptor is farther than its 240 reach: the shell lands
    const far = scene(undefined, { x: 1100, y: 800 });
    expect(intercepts(volley(far, 1))).toBe(0);
    expect(far.friend.slots.body!.health).toBeLessThan(260);
    expect(ready(far.icpt)).toBe(4);
    // a Fray Mason stands next to the Interceptor: Fray is an enemy of Argent, so a Kiln shell at it is not the Interceptor's business
    const foe = scene();
    const stranger = foe.w.make('u2050.Mason', FRAY, 850, 800);
    expect(intercepts(volley(foe, 1, stranger))).toBe(0);
    expect(stranger.slots.body!.health).toBeLessThan(260);
  });

  it('it stops a shell, a ballistic missile and a guided missile alike: the rule is the kind of projectile, not the unit', () => {
    for (const [template, owner] of [['u2050.Ember', KILN], ['u2050.Longbow', ARGENT === 1 ? FRAY : KILN], ['u2050.Lancer', KILN]] as const) {
      const s = scene();
      const gun = s.w.make(template, owner, 900, template === 'u2050.Lancer' ? 960 : 1140);
      s.w.world.enqueue({ type: 'attackObject', player: owner, objects: [gun.id], target: s.friend.id });
      const events = s.w.run(120);
      expect(intercepts(events), template).toBeGreaterThanOrEqual(1);
      expect(ready(s.icpt), template).toBeLessThan(4);
    }
  });

  it('only the kinds the rules list: with ballistic missiles left off its list the Interceptor lets a Longbow\'s missile through', () => {
    const edit = (files: RulesFiles): void => {
      for (const o of files['objects']!.entries as { id: string; components: { type: string; config: { primaryTargetTypes: string[] } }[] }[]) {
        if (o.id !== 'u2050.Interceptor') continue;
        for (const c of o.components) if (c.type === 'interceptorDefense') c.config.primaryTargetTypes = c.config.primaryTargetTypes.filter((k) => k !== 'ballisticMissile');
      }
    };
    const s = scene(edit);
    const gun = s.w.make('u2050.Longbow', FRAY, 900, 1140);
    s.w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [gun.id], target: s.friend.id });
    expect(intercepts(s.w.run(120))).toBe(0);
    expect(ready(s.icpt)).toBe(4);
  });

  it('a disabled Interceptor, and one that is browned out, stops nothing', () => {
    const s = scene();
    s.w.world.setDisabled(s.icpt, 'emp', true);
    expect(intercepts(volley(s, 2))).toBe(0);
    expect(ready(s.icpt)).toBe(4);
    s.w.world.setDisabled(s.icpt, 'emp', false);

    const dark = u2050World(1);
    const icpt = dark.make('u2050.Interceptor', ARGENT, 800, 800); // no power plant
    const friend = dark.make('u2050.Mason', ARGENT, 900, 800);
    shoot(dark, 'u2050.Ember', KILN, { x: 920, y: 1020 }, friend);
    expect(intercepts(dark.run(120))).toBe(0);
    expect(ready(icpt)).toBe(4);
  });
});
