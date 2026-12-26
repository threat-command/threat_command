// The ground fields of the munitions (docs/plans/2050-projectiles.md decision 3.6, gate 12): each fire or corrosive field is drawn for exactly its lifetime, respects the shroud, and a skin without
// field looks (the Zero Hour import) draws none. `fieldLook.ts` is pure, so this runs on numbers: which fields are drawn each frame, how strong, and where their sprites and ground patch go.
import { describe, expect, it } from 'vitest';
import {
  DIE_TICKS, FieldTracker, LAST_STRENGTH, PATCH_LIFT, PATCH_REACH, fieldEnvelope, fieldPatch, fieldSpriteBuckets, parseFieldLooks,
} from '../../src/fx/fieldLook';
import type { FieldLooks, LiveField } from '../../src/fx/fieldLook';
import { PARTICLE_STRIDE } from '../../src/fx/types';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { pose } from '../fixtures/lookA';

const DOC = {
  schema: 'gen.field-looks/0',
  sprites: { flame: 'textures/generic-fire.png', smoke: 'textures/generic-puff.png', spark: 'textures/generic-spark.png' },
  fields: [
    { object: 'u2050.Field_FireField', look: 'fire', radius: 25, lifetimeTicks: 105 },
    { object: 'u2050.Field_CorrosivePool', look: 'corrosive', radius: 50, lifetimeTicks: 300 },
    { object: 'u2050.Field_HeatZone', look: 'heat', radius: 40, lifetimeTicks: 210 },
    { object: 'u2050.Field_FireWallSegment', look: 'wall', radius: 20, lifetimeTicks: 240 },
  ],
};
const looks = parseFieldLooks(DOC) as FieldLooks;
const FIRE = 'u2050.Field_FireField';
const POOL = 'u2050.Field_CorrosivePool';

const field = (id: number, template: string, over: Partial<LookPose> = {}): LookPose => pose(id, { template, owner: 0, x: 400, y: 300, ...over });
const cur = (...ps: LookPose[]): Map<number, LookPose> => new Map(ps.map((p) => [p.id, p]));
const created = (id: number, template: string, tick: number): LookEvent => ({ type: 'objectCreated', tick, id, template, owner: 0 });
const flat = (): number => 0;

describe('the field looks document', () => {
  it('reads its rows by lower-case template id, and leaves out a row it cannot draw', () => {
    expect(looks.rows.size).toBe(4);
    expect(looks.rows.get('u2050.field_firefield')).toEqual({ look: 'fire', radius: 25, lifetimeTicks: 105 });
    const bad = parseFieldLooks({ ...DOC, fields: [...DOC.fields, { object: 'x.Bad', look: 'plasma', radius: 10, lifetimeTicks: 30 }, { object: 'x.NoRadius', look: 'fire', radius: 0, lifetimeTicks: 30 }] });
    expect(bad?.rows.size).toBe(4);
  });

  it('is absent from a skin that has none (the Zero Hour import), and nothing is drawn', () => {
    expect(parseFieldLooks(null)).toBeNull();
    expect(parseFieldLooks({ schema: 'gen.object-fx/0', weapons: [] })).toBeNull();
    expect(parseFieldLooks('fields')).toBeNull();
  });
});

describe('a marked field with its own fade', () => {
  it('carries the fade and the edge of its row, holds full until the fade starts, then dies down over the whole of it', () => {
    const marked = parseFieldLooks({ ...DOC, fields: [{ object: 'x.Burn', look: 'fire', radius: 25, lifetimeTicks: 480, fadeTicks: 150, edge: true }] }) as FieldLooks;
    const [f] = new FieldTracker(marked).sync(cur(field(9, 'x.Burn')), [created(9, 'x.Burn', 0)]);
    expect(f).toMatchObject({ lifetime: 480, fade: 150, edge: true });
    expect(fieldEnvelope('fire', 330, 480, 150).strength).toBe(1);
    expect(fieldEnvelope('fire', 405, 480, 150).strength).toBeCloseTo(0.575, 3);
    expect(fieldEnvelope('fire', 480, 480, 150).strength).toBeCloseTo(LAST_STRENGTH, 6);
  });
});

describe('which fields are drawn', () => {
  it('a field is drawn on every frame its object is in the snapshot, from the tick it was made to the last tick of its life, and not one frame after', () => {
    const t = new FieldTracker(looks);
    const BORN = 50;
    const LIFE = 105; // fireField: 3500 ms
    const drawnOn: number[] = [];
    for (let tick = BORN - 3; tick <= BORN + LIFE + 3; tick++) {
      const alive = tick >= BORN && tick < BORN + LIFE;
      const events: LookEvent[] = tick === BORN ? [created(7, FIRE, BORN)] : tick === BORN + LIFE ? [{ type: 'objectDestroyed', tick, id: 7 }] : [];
      const live = t.sync(alive ? cur(field(7, FIRE)) : cur(), events);
      if (live.some((f) => f.id === 7)) drawnOn.push(tick);
    }
    expect(drawnOn).toHaveLength(LIFE);
    expect(drawnOn[0]).toBe(BORN);
    expect(drawnOn[drawnOn.length - 1]).toBe(BORN + LIFE - 1);
  });

  it('carries its look, radius, lifetime, place and the tick it was made', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(field(3, POOL, { x: 120, y: 80 })), [created(3, POOL, 10)]);
    expect(f).toMatchObject({ id: 3, look: 'corrosive', radius: 50, lifetime: 300, x: 120, y: 80, born: 10 });
    expect(f?.seed).toBeGreaterThanOrEqual(0);
    expect(f?.seed).toBeLessThan(1);
  });

  it('respects the shroud: a field the snapshot leaves out, or a ghost or masked one, is not drawn; one that comes back into sight is drawn again', () => {
    const t = new FieldTracker(looks);
    expect(t.sync(cur(field(1, FIRE)), [created(1, FIRE, 0)])).toHaveLength(1);
    expect(t.sync(cur(), [])).toHaveLength(0); // under the shroud: the snapshot omits it
    expect(t.sync(cur(field(1, FIRE, { ghost: true })), [])).toHaveLength(0);
    expect(t.sync(cur(field(1, FIRE, { masked: true })), [])).toHaveLength(0);
    const back = t.sync(cur(field(1, FIRE)), []);
    expect(back).toHaveLength(1);
    expect(back[0]?.born).toBe(0); // it remembers when it was made
  });

  it('a field first seen part way through its life (made out of sight) is drawn at full strength until it goes', () => {
    const t = new FieldTracker(looks);
    const [f] = t.sync(cur(field(9, POOL)), []);
    expect(f?.born).toBeNull();
    expect(fieldEnvelope('corrosive', null, 300)).toEqual({ strength: 1, spread: 1 });
  });

  it('draws nothing for objects that are not fields: units, projectiles and any Zero Hour template', () => {
    const t = new FieldTracker(looks);
    expect(t.sync(cur(pose(1), pose(2, { template: 'u2050.Shot_ArtilleryShell' }), pose(3, { template: 'u2050.Tank_Ember' })), [created(2, 'u2050.Shot_ArtilleryShell', 0)])).toHaveLength(0);
  });

  it('no sprite outlives its field: the frame after the field goes, its layers are empty', () => {
    const t = new FieldTracker(looks);
    const live = t.sync(cur(field(1, FIRE)), [created(1, FIRE, 0)]);
    expect(fieldSpriteBuckets(live, 20, flat, looks.sprites).reduce((n, b) => n + b.count, 0)).toBeGreaterThan(0);
    const gone = t.sync(cur(), [{ type: 'objectDestroyed', tick: 105, id: 1 }]);
    expect(fieldSpriteBuckets(gone, 105, flat, looks.sprites)).toEqual([]);
  });
});

describe('the envelope through a life', () => {
  it('a fire catches, holds at full strength, dies down at the end and is still drawn, low, at its last tick', () => {
    const at = (age: number): number => fieldEnvelope('fire', age, 105).strength;
    expect(at(0)).toBeCloseTo(0.3, 5);
    expect(at(0)).toBeLessThan(at(3));
    expect(at(50)).toBe(1);
    expect(at(105 - DIE_TICKS / 2)).toBeLessThan(1);
    expect(at(105)).toBeCloseTo(LAST_STRENGTH, 5);
    expect(at(104)).toBeGreaterThan(LAST_STRENGTH);
  });

  it('a short field dies down over a quarter of its life, not over most of it', () => {
    // 40 ticks of life: a 30-tick die-down would start at tick 10; a quarter is 10 ticks
    expect(fieldEnvelope('fire', 29, 40).strength).toBe(1);
    expect(fieldEnvelope('fire', 35, 40).strength).toBeLessThan(1);
  });

  it('a pool splashes out from a third of its radius to all of it, fast at first', () => {
    const spread = (age: number): number => fieldEnvelope('corrosive', age, 300).spread;
    expect(spread(0)).toBeCloseTo(0.3, 5);
    expect(spread(4)).toBeGreaterThan(0.6);
    expect(spread(14)).toBe(1);
    expect(spread(150)).toBe(1);
  });
});

describe('the sprites', () => {
  const mk = (look: LiveField['look'], radius: number, born: number | null = 0): LiveField => ({ id: 5, look, radius, lifetime: 240, x: 1000, y: 2000, born, seed: 0.37 });
  const layers = (f: LiveField, time: number, ground = flat) => new Map(fieldSpriteBuckets([f], time, ground, looks.sprites).map((b) => [b.texture + '|' + b.blend, b]));

  it('a fire has additive flames and embers and alpha-blended smoke; a pool only its vapour; a heat zone haze and a few embers, no flame', () => {
    expect([...layers(mk('fire', 25), 40).keys()].sort()).toEqual(['textures/generic-fire.png|additive', 'textures/generic-puff.png|alpha', 'textures/generic-spark.png|additive']);
    expect([...layers(mk('corrosive', 50), 40).keys()]).toEqual(['textures/generic-puff.png|alpha']);
    expect([...layers(mk('heat', 40), 40).keys()].sort()).toEqual(['textures/generic-fire.png|additive', 'textures/generic-spark.png|additive']);
  });

  it('stay over the field: every flame stands within its radius, on the ground under it', () => {
    const ground = (x: number, y: number): number => 0.01 * x + 0.02 * y; // a slope: 50 at the field's centre
    const flames = layers(mk('fire', 25), 60, ground).get('textures/generic-fire.png|additive');
    expect(flames?.count).toBeGreaterThan(5);
    for (let i = 0; i < (flames?.count ?? 0); i++) {
      const o = i * PARTICLE_STRIDE;
      const d = flames?.data as Float32Array;
      expect(Math.hypot((d[o] as number) - 1000, (d[o + 1] as number) - 2000)).toBeLessThanOrEqual(25);
      expect(d[o + 2] as number).toBeGreaterThan(ground(d[o] as number, d[o + 1] as number) - 1);
      expect(d[o + 3] as number).toBeGreaterThan(0);
    }
  });

  it('are the same at the same moment (a function of the clock, not of the frame rate)', () => {
    const a = fieldSpriteBuckets([mk('wall', 20)], 77.5, flat, looks.sprites).map((b) => Array.from(b.data.subarray(0, b.count * PARTICLE_STRIDE)));
    const b = fieldSpriteBuckets([mk('wall', 20)], 77.5, flat, looks.sprites).map((x) => Array.from(x.data.subarray(0, x.count * PARTICLE_STRIDE)));
    expect(a).toEqual(b);
  });

  it('a bigger field has more flames, and a fire wall stands taller than burning ground', () => {
    const count = (f: LiveField): number => layers(f, 60).get('textures/generic-fire.png|additive')?.count ?? 0;
    expect(count(mk('fire', 25))).toBeGreaterThan(count(mk('fire', 12)));
    const top = (f: LiveField): number => {
      const b = layers(f, 60).get('textures/generic-fire.png|additive');
      let z = 0;
      for (let i = 0; i < (b?.count ?? 0); i++) z = Math.max(z, b?.data[i * PARTICLE_STRIDE + 2] as number);
      return z;
    };
    expect(top(mk('wall', 20))).toBeGreaterThan(top(mk('fire', 20)));
  });
});

describe('the ground patch', () => {
  it('covers the field and a little past it, follows the ground and gives each vertex its place in the field', () => {
    const ground = (x: number, y: number): number => (x > 400 ? 6 : 2) + y * 0;
    const p = fieldPatch({ x: 400, y: 300, radius: 25 }, ground);
    expect(p.positions.length).toBe(p.count * 3);
    expect(p.local.length).toBe(p.count * 2);
    expect(p.indices.length % 3).toBe(0);
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let i = 0; i < p.count; i++) {
      const x = p.positions[i * 3] as number; const y = p.positions[i * 3 + 1] as number; const z = p.positions[i * 3 + 2] as number;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      expect(z).toBeCloseTo(ground(x, y) + PATCH_LIFT, 6);
      expect(p.local[i * 2] as number).toBeCloseTo((x - 400) / 25, 6);
      expect(p.local[i * 2 + 1] as number).toBeCloseTo((y - 300) / 25, 6);
    }
    expect(minX).toBeLessThanOrEqual(400 - 25 * PATCH_REACH);
    expect(maxX).toBeGreaterThanOrEqual(400 + 25 * PATCH_REACH);
    expect(minY).toBeLessThanOrEqual(300 - 25 * PATCH_REACH);
    expect(maxY).toBeGreaterThanOrEqual(300 + 25 * PATCH_REACH);
    for (const i of p.indices) expect(i).toBeLessThan(p.count);
  });
});
