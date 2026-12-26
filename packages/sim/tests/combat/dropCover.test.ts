// `dropCover` (docs/components/drop-cover.md): the Comet's sortie rule. fx.Bomber is fx.Ranger (120 health, a rifle of 5 at range 100) with the component; fx.Sky is a Ranger whose rifle can hit infantry
// that are in the air (the stand-in for an anti-air gun), so a Bomber on layer `air` is something it could shoot. The jet controller puts an aircraft on layer `air` at take-off and back on `ground` at
// landing; the tests do the same by hand. Hard-coded expected values: every number is added up beside it.
import { describe, expect, it } from 'vitest';
import type { ObjectInput, WeaponInput } from '../../src/content/compile';
import type { SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { weaponsOf } from '../../src/combat/slots';
import { partsU2050 } from '../../src/parts/u2050';
import { compileContent } from '../../src';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';

const COVER = { key: 'dropCover', type: 'dropCover', config: {} };

function setup() {
  return glaWorld({
    ruleset: (r) => {
      const ranger = r.objects.find((o) => o.id === 'fx.Ranger') as ObjectInput;
      const rifle = (r.weapons ?? []).find((w) => w.id === 'fx.RifleGun') as WeaponInput;
      const skyGun = { ...rifle, id: 'fx.SkyGun', targets: ['airborneInfantry'] };
      const sky: ObjectInput = { ...ranger, id: 'fx.Sky', weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.SkyGun' }] }] };
      const bomber: ObjectInput = { ...ranger, id: 'fx.Bomber', components: [...(ranger.components ?? []), COVER] };
      return { ...r, objects: [...r.objects, bomber, sky], weapons: [...(r.weapons ?? []), skyGun] };
    },
  });
}
type G = ReturnType<typeof setup>;
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const weapon = (o: SimObject): { chooseFor(t: { kind: 'object'; id: number }): string | null } => weaponsOf(o) as never;
/** An enemy weapon hit (a weapon id, so it is a shot). */
const shot = (g: G, foe: SimObject, victim: SimObject, amount: number, damageType = 'smallArms'): void => {
  g.world.damage(victim.id, makeDamageInfo({ source: foe.id, sourcePlayer: foe.owner, damageType, amount, weapon: 'fx.SkyGun' }));
};
const canPick = (foe: SimObject, victim: SimObject): boolean => weapon(foe).chooseFor({ kind: 'object', id: victim.id }) !== null;

describe('dropCover', () => {
  it('on the ground it is an ordinary target; in the air before its first shot it cannot be picked and takes no weapon damage, but healing and unresistable damage go through', () => {
    const g = setup();
    const bomber = g.spawn('fx.Bomber', 2, 300, 300);
    const sky = g.spawn('fx.Sky', 1, 350, 300);
    shot(g, sky, bomber, 20);
    expect(hp(bomber)).toBe(100); // on the ground: 120 - 20
    bomber.layer = 'air';
    g.step(1);
    expect(canPick(sky, bomber)).toBe(false);
    shot(g, sky, bomber, 20);
    expect(hp(bomber)).toBe(100); // covered: no change
    shot(g, sky, bomber, 10, 'healing');
    expect(hp(bomber)).toBe(110); // healing is not refused
    g.world.damage(bomber.id, makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'unresistable', amount: 40, weapon: null }));
    expect(hp(bomber)).toBe(70); // an unresistable hit with no weapon (a script's kill, a cleanup) is not refused
    shot(g, sky, bomber, 30, 'unresistable');
    expect(hp(bomber)).toBe(40); // unresistable damage is never refused, even with a weapon id (a sale, a death sequence)
  });

  it('its first shot ends the cover for the rest of the sortie; landing and the next take-off restore it', () => {
    const g = setup();
    const bomber = g.spawn('fx.Bomber', 2, 300, 300);
    const sky = g.spawn('fx.Sky', 1, 350, 300);
    const dummy = g.spawn('fx.Ranger', 1, 330, 300); // something on the ground for the Bomber to shoot (30 away, in range 100)
    bomber.layer = 'air';
    g.step(1);
    expect(canPick(sky, bomber)).toBe(false);
    g.world.enqueue({ type: 'attackObject', player: 2, objects: [bomber.id], target: dummy.id });
    g.step(40);
    expect(weaponsOf(bomber)?.shotsFired ?? 0).toBeGreaterThan(0); // it shot: the drop
    expect(canPick(sky, bomber)).toBe(true);
    const before = hp(bomber);
    shot(g, sky, bomber, 20);
    expect(hp(bomber)).toBe(before - 20); // exposed: it takes the hit
    bomber.layer = 'ground'; // lands
    g.step(1);
    bomber.layer = 'air'; // next sortie
    g.step(1);
    expect(canPick(sky, bomber)).toBe(false);
    const again = hp(bomber);
    shot(g, sky, bomber, 20);
    expect(hp(bomber)).toBe(again); // covered again
  });

  it('a sortie that ends with no shot ends the cover too: it is an ordinary target on the ground', () => {
    const g = setup();
    const bomber = g.spawn('fx.Bomber', 2, 300, 300);
    const sky = g.spawn('fx.Sky', 1, 350, 300);
    bomber.layer = 'air';
    g.step(1);
    bomber.layer = 'ground';
    g.step(1);
    shot(g, sky, bomber, 20);
    expect(hp(bomber)).toBe(100);
  });

  it('the factory exists only for content that configures it (the gate)', () => {
    const withCover = compileContent((() => { const r = glaRuleset(); return { ...r, objects: [...r.objects, ...r.objects.filter((o) => o.id === 'fx.Ranger').map((o): ObjectInput => ({ ...o, id: 'fx.Bomber', components: [...(o.components ?? []), COVER] }))] }; })());
    expect(partsU2050(withCover).factories.map((f) => f.type)).toContain('dropCover');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('dropCover');
  });
});
