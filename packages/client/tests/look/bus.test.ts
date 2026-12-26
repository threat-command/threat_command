// The effect event bus (Look milestone phase 0, packages/client/src/look/bus.ts): the events the snapshot bits imply, and typed publish/subscribe.
import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import type { SimEvent } from '@threat-command/sim';
import { LookBus, deriveLookEvents } from '../../src/look/bus';
import { originBoneLocator } from '../../src/look/contracts';
import type { LookPose } from '../../src/look/contracts';

function bits(...names: string[]): Uint32Array {
  const w = new Uint32Array(CONDITION_WORDS);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] as number) | (1 << (b & 31))) >>> 0; }
  return w;
}
function pose(id: number, over: Partial<LookPose> = {}): LookPose {
  return {
    id, template: 'zh.Tank', owner: 1, x: 10, y: 20, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: bits(), health: 100, veterancy: 'regular', dead: false, airborne: false,
    ghost: false, masked: false, contained: false, aflame: false, construction: -1, ...over,
  };
}
const map = (...ps: LookPose[]): ReadonlyMap<number, LookPose> => new Map(ps.map((p) => [p.id, p]));

describe('deriveLookEvents', () => {
  it('a condition bit entering or leaving is one conditionChanged with the names, in bit order', () => {
    const prev = map(pose(1, { conditions: bits('damaged') }));
    const cur = map(pose(1, { conditions: bits('reallyDamaged', 'night') }));
    expect(deriveLookEvents(7, prev, cur, [])).toEqual([{ type: 'look.conditionChanged', tick: 7, id: 1, template: 'zh.Tank', owner: 1, entered: ['reallyDamaged', 'night'], left: ['damaged'] }]);
  });

  it('no change gives no event, and a new object is objectAppeared (not a condition change)', () => {
    const p = pose(1, { conditions: bits('moving') });
    expect(deriveLookEvents(1, map(p), map(p), [])).toEqual([]);
    const ev = deriveLookEvents(2, map(p), map(p, pose(2, { x: 5, y: 6, z: 1, conditions: bits('moving') })), []);
    expect(ev).toEqual([{ type: 'look.objectAppeared', tick: 2, id: 2, template: 'zh.Tank', owner: 1, x: 5, y: 6, z: 1 }]);
  });

  it('an object gone from the snapshot is objectVanished unless a death or destruction accounts for it', () => {
    const prev = map(pose(1), pose(2), pose(3));
    const cur = map(pose(3));
    const sim: SimEvent[] = [{ type: 'objectDied', tick: 5, victim: 1, killer: null, deathType: 'normal' }];
    expect(deriveLookEvents(5, prev, cur, sim).map((e) => [e.type, 'id' in e ? e.id : 0])).toEqual([['look.objectVanished', 2]]);
    const destroyed: SimEvent[] = [{ type: 'objectDestroyed', tick: 5, id: 2 }, { type: 'objectDied', tick: 5, victim: 1, killer: null, deathType: 'normal' }];
    expect(deriveLookEvents(5, prev, cur, destroyed)).toEqual([]);
  });

  it('a fog ghost flips with sightChanged, and a ghost, a hole or a contained object makes no condition events', () => {
    const prev = map(pose(1), pose(2, { conditions: bits('damaged') }));
    const cur = map(pose(1, { ghost: true, conditions: bits('rubble') }), pose(2, { masked: true, conditions: bits('rubble') }));
    expect(deriveLookEvents(3, prev, cur, [])).toEqual([{ type: 'look.sightChanged', tick: 3, id: 1, template: 'zh.Tank', ghost: true }]);
    const contained = map(pose(2, { contained: true, conditions: bits('rubble') }));
    expect(deriveLookEvents(3, map(pose(2)), contained, [])).toEqual([]);
  });

  it('events come in object id order whatever the map order, and the function is pure', () => {
    const prev = map(pose(9, { conditions: bits('damaged') }), pose(4, { conditions: bits('damaged') }));
    const cur = map(pose(9), pose(4));
    const a = deriveLookEvents(1, prev, cur, []);
    expect(a.map((e) => ('id' in e ? e.id : 0))).toEqual([4, 9]);
    expect(deriveLookEvents(1, prev, cur, [])).toEqual(a);
  });
});

describe('LookBus', () => {
  it('delivers an event to the handlers of its type and to the catch-all, in subscription order, and unsubscribes', () => {
    const bus = new LookBus();
    const seen: string[] = [];
    const off = bus.on('weaponDetonated', (e) => seen.push(`det:${e.weapon}`));
    bus.on('weaponDetonated', (e) => seen.push(`second:${e.veteran}`));
    bus.onAny((e) => seen.push(`any:${e.type}`));
    bus.emit({ type: 'weaponDetonated', tick: 1, weapon: 'w', source: null, pos: { x: 0, y: 0, z: 0 }, veteran: true });
    bus.emit({ type: 'look.objectAppeared', tick: 1, id: 1, template: 't', owner: 1, x: 0, y: 0, z: 0 });
    expect(seen).toEqual(['det:w', 'second:true', 'any:weaponDetonated', 'any:look.objectAppeared']);
    off();
    seen.length = 0;
    bus.emit({ type: 'weaponDetonated', tick: 2, weapon: 'x', source: null, pos: { x: 0, y: 0, z: 0 }, veteran: false });
    expect(seen).toEqual(['second:false', 'any:weaponDetonated']);
    expect(bus.size).toBe(2);
  });

  it('a throwing handler is reported once per throw and does not stop the others', () => {
    const errors: string[] = [];
    const bus = new LookBus((m) => errors.push(m));
    const seen: number[] = [];
    bus.on('objectDied', () => { throw new Error('boom'); });
    bus.on('objectDied', () => seen.push(1));
    bus.emit({ type: 'objectDied', tick: 1, victim: 1, killer: null, deathType: 'normal' });
    expect(seen).toEqual([1]);
    expect(errors).toEqual(['look event handler: boom']);
  });
});

describe('originBoneLocator (the P0 default)', () => {
  it('every bone is the object origin and yaw, a ghost or hole or unknown object is null, and the out object is reused', () => {
    const poses = new Map<number, LookPose>([[1, pose(1, { x: 3, y: 4, z: 5, yaw: 1.5 })], [2, pose(2, { ghost: true })], [3, pose(3, { masked: true })]]);
    const bones = originBoneLocator((id) => poses.get(id));
    const out = { x: 0, y: 0, z: 0, yaw: 0 };
    expect(bones.locate(1, 'MUZZLE')).toEqual({ x: 3, y: 4, z: 5, yaw: 1.5 });
    expect(bones.locate(1, null, out)).toBe(out);
    expect(out).toEqual({ x: 3, y: 4, z: 5, yaw: 1.5 });
    expect(bones.locate(2, 'MUZZLE')).toBeNull();
    expect(bones.locate(3, null)).toBeNull();
    expect(bones.locate(99, null)).toBeNull();
  });
});
