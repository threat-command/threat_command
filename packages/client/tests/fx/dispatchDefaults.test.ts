// Default FX bindings (WP-4D, the engine-generic FX set): an object or weapon with no row of its own plays the `kind:<kind>` row of its most specific kind, else the `*` row, and a skin with
// no such rows (the Zero Hour import) plays nothing for an unbound one, as before. A sound nugget stands for "this FX list played".
import { describe, expect, it } from 'vitest';
import type { FxListV0 } from '@threat-command/packs';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { createFxDispatcher } from '../../src/fx/dispatch';
import { createFxPlayer } from '../../src/fx/fxList';
import { createFxManager } from '../../src/fx/manager';
import type { FxDocs } from '../../src/fx/types';
import { binding, context, docs as mkDocs, fxLists, objectFx, pose } from '../fixtures/lookA';

const sound = (id: string, event: string): FxListV0 => ({ id, nuggets: [{ type: 'sound', event }] });
const all = (name: string | null): { regular: string | null; veteran: string | null; elite: string | null; heroic: string | null } => ({ regular: name, veteran: name, elite: name, heroic: name });
const die = (fx: string) => ({ key: 'k', fx, deathTypes: [], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'] as ('regular' | 'veteran' | 'elite' | 'heroic')[], exemptStatus: [], requiredStatus: [], orientToObject: false });

const kinds: Record<string, string[]> = { 'x.Barracks': ['STRUCTURE'], 'x.Tank': ['VEHICLE', 'SELECTABLE'], 'x.Rifleman': ['INFANTRY'], 'x.Shell': ['PROJECTILE'], 'x.Thing': [] };

function rig(fx: FxDocs) {
  const { ctx, rec } = context({ bones: new Map([[1, { x: 5, y: 6, z: 7, yaw: 0 }]]) });
  const manager = createFxManager(fx, ctx, { maxParticles: 100 });
  const player = createFxPlayer(fx, manager, ctx);
  const dispatcher = createFxDispatcher(fx, player, manager, ctx);
  const frame = (tick: number, poses: LookPose[], events: LookEvent[] = []): void => {
    const cur = new Map(poses.map((p) => [p.id, p]));
    dispatcher.frame({ tick, snapshot: { tick, cur, prev: cur, kindsOf: (t) => kinds[t] ?? [] }, events });
  };
  return { rec, frame, dispatcher };
}
const played = (r: ReturnType<typeof rig>): string[] => r.rec.sounds.map((s) => s.event);
const fire = (weapon: string, source = 1): LookEvent => ({ type: 'weaponFired', tick: 5, source, slot: 'primary', weapon, barrel: 0, target: { kind: 'position', pos: { x: 0, y: 0, z: 0 } } });
const died = (victim: number): LookEvent => ({ type: 'objectDied', tick: 6, victim, killer: null, deathType: 'normal' });

const generic = (): FxDocs => mkDocs({
  fxLists: fxLists(sound('L_Fire', 'fire'), sound('L_Own', 'own'), sound('L_Boom', 'boom'), sound('L_Inf', 'infantry'), sound('L_Veh', 'vehicle'), sound('L_Str', 'structure')),
  objects: objectFx({
    weapons: [
      { weapon: '*', fireFx: all('L_Fire'), projectileDetonationFx: all('L_Boom'), projectileExhaust: all(null), projectile: true, weaponSpeed: 0, damageRadius: 0 },
      { weapon: 'x.OwnGun', fireFx: all('L_Own'), projectileDetonationFx: all(null), projectileExhaust: all(null), projectile: false, weaponSpeed: 0, damageRadius: 0 },
    ],
    objects: [
      binding('*', { die: [die('L_Boom')] }), binding('kind:infantry', { die: [die('L_Inf')] }), binding('kind:vehicle', { die: [die('L_Veh')] }),
      binding('kind:structure', { die: [die('L_Str')] }), binding('kind:projectile', {}),
      binding('x.Special', { die: [die('L_Own')] }),
    ],
  }),
});

describe('default weapon row', () => {
  it('an unbound weapon plays the * row; a bound one plays its own', () => {
    const r = rig(generic());
    r.frame(5, [pose(1, { template: 'x.Tank' })], [fire('x.AnyGun'), fire('x.OwnGun')]);
    expect(played(r)).toEqual(['fire', 'own']);
  });

  it('a skin with no * row plays nothing for an unbound weapon (the Zero Hour import behaves as it did)', () => {
    const fx = generic();
    fx.objects = { ...(fx.objects as NonNullable<FxDocs['objects']>), weapons: (fx.objects as NonNullable<FxDocs['objects']>).weapons.filter((w) => w.weapon !== '*') };
    const r = rig(fx);
    r.frame(5, [pose(1, { template: 'x.Tank' })], [fire('x.AnyGun')]);
    expect(played(r)).toEqual([]);
  });
});

describe('default object rows', () => {
  const death = (template: string): string[] => {
    const r = rig(generic());
    r.frame(5, [pose(1, { template })]);
    r.frame(6, [pose(1, { template, dead: true })], [died(1)]);
    return played(r);
  };

  it('the kind picks the row: structure, vehicle and infantry each play their own, a projectile none, and a template of no known kind plays the * row', () => {
    expect(death('x.Barracks')).toEqual(['structure']);
    expect(death('x.Tank')).toEqual(['vehicle']);
    expect(death('x.Rifleman')).toEqual(['infantry']);
    expect(death('x.Shell')).toEqual([]);
    expect(death('x.Thing')).toEqual(['boom']);
  });

  it('a row of the template\'s own id wins over its kind', () => {
    const r = rig(generic());
    kinds['x.Special'] = ['STRUCTURE'];
    r.frame(5, [pose(1, { template: 'x.Special' })]);
    r.frame(6, [pose(1, { template: 'x.Special', dead: true })], [died(1)]);
    expect(played(r)).toEqual(['own']);
  });

  it('with no kind rows and no * row an unbound object plays nothing', () => {
    const fx = generic();
    fx.objects = { ...(fx.objects as NonNullable<FxDocs['objects']>), objects: [] };
    const r = rig(fx);
    r.frame(5, [pose(1, { template: 'x.Tank' })]);
    r.frame(6, [pose(1, { template: 'x.Tank', dead: true })], [died(1)]);
    expect(played(r)).toEqual([]);
  });
});
