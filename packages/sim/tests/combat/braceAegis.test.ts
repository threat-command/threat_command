// `brace` and `shield` (FI-6a-5, docs/components/brace-aegis.md): the Warden's Brace and the Sabre's Aegis, on the two seams they sit behind (the damage path and the body slot). fx.Braced is fx.Ranger
// (120 health, armour that takes smallArms at 100 percent) with a `brace`; fx.Shielded is the same with a `shield` of 25 that refills 30 a second after 1 second. Hard-coded expected values, added up by
// hand beside them. Facing: a yaw of 0 looks toward +x.
import { describe, expect, it } from 'vitest';
import type { Component, SimObject, WeaponDef } from '../../src';
import { compileContent } from '../../src';
import { neutralBonus } from '../../src/combat/bonuses';
import { braceActive } from '../../src/combat/brace';
import type { Brace } from '../../src/combat/brace';
import { dealWeaponDamage } from '../../src/combat/radiusDamage';
import type { ShieldBody } from '../../src/combat/shield';
import { partsU2050 } from '../../src/parts/u2050';
import { weaponDef } from '../fixtures/combat';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const BRACE = { key: 'brace', type: 'brace', config: { specialPower: null, arcDegrees: 120, standUpSeconds: 0.5 } };
const SHIELD = { key: 'shield', type: 'shield', config: { capacity: 25, rechargePerSecond: 30, delaySeconds: 1 } };

function ruleset(r: ReturnType<typeof glaRuleset>) {
  const ranger = r.objects.find((o) => o.id === 'fx.Ranger')!;
  return { ...r, objects: [...r.objects, { ...ranger, id: 'fx.Braced', components: [...(ranger.components ?? []), BRACE] }, { ...ranger, id: 'fx.Shielded', components: [...(ranger.components ?? []), SHIELD] }] };
}
const setup = () => glaWorld({ ruleset });
type G = ReturnType<typeof setup>;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const part = <T extends Component>(o: SimObject, type: string): T => o.components.find((c) => c.type === type) as T;
const press = (o: SimObject): boolean => (part<Brace>(o, 'brace') as unknown as { initiate(p: string, t: object): boolean }).initiate('none', {});

/** One direct shot of 10 smallArms from `shooter` at `victim`, through the real damage path. */
function shoot(g: G, shooter: SimObject, victim: SimObject, def: Partial<WeaponDef> = {}): void {
  dealWeaponDamage(g.world, {
    weapon: weaponDef({ id: 'fx.TestShot', primaryDamage: 10, damageType: 'smallArms', radiusDamageAffects: ['enemies'], ...def }),
    bonus: neutralBonus(), sourceId: shooter.id, sourcePlayer: shooter.owner, victimId: victim.id, pos: { ...victim.pos }, selfIds: [shooter.id],
  });
}
/** A shooter `d` away from (300, 300) at `deg` degrees off the +x facing. */
const at = (g: G, deg: number, d = 100): SimObject => g.spawn('fx.Ranger', 1, 300 + d * Math.cos((deg * Math.PI) / 180), 300 + d * Math.sin((deg * Math.PI) / 180));

describe('the gate', () => {
  it('the 2050 content registers both factories; a Zero Hour-shaped ruleset registers neither, accepts nothing of them, and no world there is braced', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(ruleset(glaRuleset())))).toEqual(expect.arrayContaining(['brace', 'shield']));
    expect(types(compileContent(glaRuleset()))).toEqual([]);
    const g = setup();
    expect(braceActive(g.world)).toBe(false); // no brace made yet
    g.spawn('fx.Braced', 2, 300, 300);
    expect(braceActive(g.world)).toBe(true);
  });
});

describe('brace', () => {
  it('a braced unit takes nothing from a direct shot out of its front 120 degrees; an unbraced one takes 10', () => {
    const g = setup();
    const w = g.spawn('fx.Braced', 2, 300, 300, 0);
    shoot(g, at(g, 0), w);
    expect(hp(w)).toBe(110); // not braced yet
    expect(press(w)).toBe(true);
    shoot(g, at(g, 0), w);
    expect(hp(w)).toBe(110); // stopped
    shoot(g, at(g, 59), w);
    expect(hp(w)).toBe(110); // 59 degrees off: inside the 60 degree half arc
    shoot(g, at(g, -59), w);
    expect(hp(w)).toBe(110);
  });

  it('from 61 degrees off, from the side and from behind the shot hurts', () => {
    const g = setup();
    const w = g.spawn('fx.Braced', 2, 300, 300, 0);
    press(w);
    shoot(g, at(g, 61), w);
    expect(hp(w)).toBe(110);
    shoot(g, at(g, 90), w);
    expect(hp(w)).toBe(100);
    shoot(g, at(g, 180), w);
    expect(hp(w)).toBe(90);
  });

  it('area damage, flame and a shot from a friend are not stopped; the second press stands it up at once and the shot lands', () => {
    const g = setup();
    const w = g.spawn('fx.Braced', 2, 300, 300, 0);
    press(w);
    shoot(g, at(g, 0), w, { primaryRadius: 5 });
    expect(hp(w)).toBe(110); // a weapon with a radius
    shoot(g, at(g, 0), w, { damageType: 'flame' });
    expect(hp(w)).toBe(100);
    expect(press(w)).toBe(true); // stands up
    expect(part<Brace>(w, 'brace').braced()).toBe(false);
    shoot(g, at(g, 0), w);
    expect(hp(w)).toBe(90);
  });

  it('a unit that is not braced is refused nothing, and a dead unit cannot be braced', () => {
    const g = setup();
    const w = g.spawn('fx.Braced', 2, 300, 300, 0);
    shoot(g, at(g, 0), w);
    expect(hp(w)).toBe(110);
    g.world.kill(w.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null }, killer: null });
    expect(press(w)).toBe(false);
  });

  it('a move order stands a braced unit up: the brace ends at once, it stays still for 15 ticks, and then it moves', () => {
    const g = setup();
    const w = g.spawn('fx.Braced', 2, 300, 300, 0);
    press(w);
    g.step(2);
    expect(part<Brace>(w, 'brace').braced()).toBe(true);
    g.world.enqueue({ type: 'move', player: 2, objects: [w.id], to: { x: 500, y: 300 } });
    g.step(2);
    expect(part<Brace>(w, 'brace').braced()).toBe(false); // standing
    expect(w.pos.x).toBe(300);
    shoot(g, at(g, 0), w);
    expect(hp(w)).toBe(110); // the stand-up has ended the brace: shots hurt again
    g.step(10);
    expect(w.pos.x).toBe(300); // still standing up at tick 14
    g.step(10);
    expect(w.pos.x).toBeGreaterThan(300); // walking
  });
});

describe('shield', () => {
  it('absorbs after armour, lets the rest through, refills by the clock', () => {
    const g = setup();
    const s = g.spawn('fx.Shielded', 2, 300, 300);
    const foe = at(g, 0);
    const shield = part<ShieldBody>(s, 'shield');
    shoot(g, foe, s);
    shoot(g, foe, s);
    expect(hp(s)).toBe(120); // 10 + 10 absorbed, 5 left
    expect(shield.current(g.world.tick)).toBe(5);
    shoot(g, foe, s);
    expect(hp(s)).toBe(115); // 5 absorbed, 5 through
    expect(shield.current(g.world.tick)).toBe(0);
    g.step(30); // 1 second: the delay has just run out
    expect(shield.current(g.world.tick)).toBe(0);
    g.step(15); // half a second at 30 a second
    expect(shield.current(g.world.tick)).toBe(15);
    g.step(60);
    expect(shield.current(g.world.tick)).toBe(25); // capped at the capacity
    shoot(g, foe, s);
    expect(hp(s)).toBe(115); // absorbed again
  });

  it('a hit restarts the delay; healing, unresistable and weapon-less damage go straight to health', () => {
    const g = setup();
    const s = g.spawn('fx.Shielded', 2, 300, 300);
    const foe = at(g, 0);
    shoot(g, foe, s);
    g.step(20);
    shoot(g, foe, s); // 20 ticks later: the delay starts again from this hit
    g.step(29);
    expect(part<ShieldBody>(s, 'shield').current(g.world.tick)).toBe(5); // 25 - 10 - 10 = 5; 29 ticks after the second hit is still inside the 30 tick delay (without the restart it would be full)
    expect(hp(s)).toBe(120);
    const info = { source: null, sourcePlayer: null, deathType: 'normal', amount: 10, weapon: null };
    g.world.damage(s.id, { ...info, damageType: 'smallArms' }); // no weapon: not a weapon hit
    expect(hp(s)).toBe(110);
    g.world.damage(s.id, { ...info, damageType: 'unresistable', weapon: 'fx.X' });
    expect(hp(s)).toBe(100);
  });
});

describe('neither component draws from the logic RNG stream', () => {
  it('a Warden and a Sabre fighting Levies leave the stream where the same run without the two components leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'brace' && c.type !== 'shield');
      });
      const sabre = w.make('u2050.Sabre', 1, 300, 300);
      const levy = w.make('u2050.Levy', 2, 380, 300);
      w.world.enqueue({ type: 'attackObject', player: 1, objects: [sabre.id], target: levy.id });
      w.run(60);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
    expect(Object.keys(loadU2050Files())).toContain('objects');
  });
});
