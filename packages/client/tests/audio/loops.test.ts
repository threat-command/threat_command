// The structures' idle hums, the cue side: sim events and snapshot sweeps to `loop.start` / `loop.stop`, and the catalogue lookup of `<Stem>Ambient` (skin catalogues only).
import { describe, expect, it } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import type { AudioCue, CueContext } from '../../src/audio/cues';
import { cuesFor } from '../../src/audio/cues';
import type { LoopObject } from '../../src/audio/loops';
import { LoopTracker } from '../../src/audio/loops';
import { conditionBit } from '@threat-command/packs/sim';
import { catalogFromAudio } from '../../src/audio/realCatalog';

const T = 1;
const HUMS = new Set(['u2050.Reactor', 'u2050.Core', 'u2050.Fabricator']);

const obj = (id: number, template: string, o: Partial<LoopObject> = {}): LoopObject =>
  ({ id, template, x: id * 10, y: 5, construction: -1, dead: false, ghost: false, underpowered: false, ...o });

/** The condition bits of a structure in the sim's own `reallyDamaged` body state (health at or under the ruleset's 35 percent), or of one that is whole. */
const REALLY_DAMAGED = conditionBit('reallyDamaged');
const DAMAGED = conditionBit('damaged');
const bits = (...which: number[]): Uint32Array => { const c = new Uint32Array(8); for (const b of which) c[b >> 5] = (c[b >> 5] ?? 0) | (1 << (b & 31)); return c; };
const HURT = bits(REALLY_DAMAGED);
const SCRATCHED = bits(DAMAGED);

/** A world of objects the feed reads; `world` is edited by a test to say what the latest snapshot holds. */
function setup(initial: LoopObject[] = []): { world: Map<number, LoopObject>; tracker: LoopTracker; ctx: CueContext } {
  const world = new Map(initial.map((o) => [o.id, o]));
  const tracker = new LoopTracker((t) => HUMS.has(t));
  const ctx: CueContext = {
    viewer: 1,
    ownerOf: () => 1,
    kindsOf: (id) => (world.has(id) ? ['structure'] : undefined),
    templateOf: (id) => world.get(id)?.template,
    posOf: (id) => { const o = world.get(id); return o === undefined ? undefined : { x: o.x, y: o.y }; },
    relation: () => 'allies',
    loops: { tracker, objectOf: (id) => world.get(id) },
  };
  return { world, tracker, ctx };
}
const loopCues = (cues: readonly AudioCue[]): AudioCue[] => cues.filter((c) => c.name.startsWith('loop.'));
const created = (id: number): SimEvent => ({ type: 'objectCreated', tick: T, id, template: 'x', owner: 1 });
const completed = (id: number): SimEvent => ({ type: 'constructionCompleted', tick: T, builder: null, id });

describe('loop cues from sim events', () => {
  it('a finished Reactor starts a hum at its place, keyed by its object id, for the structure lookup', () => {
    const { ctx } = setup([obj(7, 'u2050.Reactor', { x: 300, y: 400 })]);
    expect(loopCues(cuesFor([completed(7)], ctx))).toEqual([{ name: 'loop.start', object: 7, variant: 'u2050.Reactor', at: { x: 300, y: 400 }, structure: true, priority: 0 }]);
  });

  it('a structure that starts complete (a starting base) hums at objectCreated; one still under construction waits for constructionCompleted', () => {
    const { world, ctx } = setup([obj(1, 'u2050.Core'), obj(2, 'u2050.Reactor', { construction: 35 })]);
    expect(loopCues(cuesFor([created(1), created(2)], ctx)).map((c) => c.object)).toEqual([1]);
    world.set(2, obj(2, 'u2050.Reactor', { construction: 100 })); // the snapshot lags the event by a tick: the event is what says it is finished
    expect(loopCues(cuesFor([completed(2)], ctx)).map((c) => c.object)).toEqual([2]);
  });

  it('a template without an Ambient event makes no cue at all (no stand-in, no generic hum)', () => {
    const { ctx } = setup([obj(3, 'u2050.Depot')]);
    expect(loopCues(cuesFor([created(3), completed(3)], ctx))).toEqual([]);
  });

  it('destruction, death and a sale stop the hum, once, and only a hum that was started', () => {
    for (const end of [{ type: 'objectDestroyed', tick: T, id: 7 }, { type: 'objectDied', tick: T, victim: 7, killer: null, deathType: 'normal' }, { type: 'sold', tick: T, id: 7, refund: 5 }] as SimEvent[]) {
      const { ctx } = setup([obj(7, 'u2050.Reactor')]);
      expect(loopCues(cuesFor([end], ctx))).toEqual([]); // nothing was humming
      cuesFor([completed(7)], ctx);
      expect(loopCues(cuesFor([end], ctx))).toEqual([{ name: 'loop.stop', object: 7, variant: 'u2050.Reactor', priority: 0 }]);
      expect(loopCues(cuesFor([end], ctx))).toEqual([]); // and not twice
    }
  });

  it('a start is raised once: the creation and the completion of one structure, and a repeat of either, give one hum', () => {
    const { ctx } = setup([obj(1, 'u2050.Core')]);
    expect(loopCues(cuesFor([created(1), completed(1), completed(1)], ctx))).toHaveLength(1);
  });

  it('a capture keeps the hum (it belongs to the structure, the event is heard by everyone); a capture into a brown-out silences it', () => {
    const { world, ctx } = setup([obj(1, 'u2050.Fabricator')]);
    cuesFor([completed(1)], ctx);
    const owner: SimEvent = { type: 'ownerChanged', tick: T, id: 1, from: 2, to: 1, reason: 'captured' } as SimEvent;
    expect(loopCues(cuesFor([owner], ctx))).toEqual([]);
    world.set(1, obj(1, 'u2050.Fabricator', { underpowered: true }));
    expect(loopCues(cuesFor([owner], ctx)).map((c) => c.name)).toEqual(['loop.stop']);
  });

  it('the Zero Hour game passes no loop feed: no event ever makes a loop cue, and the cues the events always made are unchanged', () => {
    const { ctx } = setup([obj(1, 'u2050.Core')]);
    const { loops: _loops, ...zh } = ctx;
    void _loops;
    expect(cuesFor([created(1), completed(1), { type: 'objectDestroyed', tick: T, id: 1 }], zh)).toEqual([]);
    const withBuilder: SimEvent = { type: 'constructionCompleted', tick: T, builder: 1, id: 1 };
    expect(cuesFor([withBuilder], zh).map((c) => c.name)).toEqual(['eva.buildingComplete']);
    expect(cuesFor([withBuilder], ctx).map((c) => c.name)).toEqual(['loop.start', 'eva.buildingComplete']);
  });
});

describe('loop cues from the snapshot sweep', () => {
  const sweep = (t: LoopTracker, world: Map<number, LoopObject>): AudioCue[] => { const out: AudioCue[] = []; t.sweep(world.values(), out); return out; };

  it('structures already standing when the match (or a loaded save) starts all get a hum, once', () => {
    const { world, tracker } = setup([obj(1, 'u2050.Core'), obj(2, 'u2050.Reactor'), obj(3, 'u2050.Depot'), obj(4, 'u2050.Reactor', { construction: 60 })]);
    expect(sweep(tracker, world).map((c) => [c.name, c.object])).toEqual([['loop.start', 1], ['loop.start', 2]]);
    expect(sweep(tracker, world)).toEqual([]); // idle: nothing to say
  });

  it('a brown-out silences the powered structures and its end brings them back (the snapshot flag, read in one function)', () => {
    const { world, tracker } = setup([obj(1, 'u2050.Core'), obj(2, 'u2050.Reactor')]);
    sweep(tracker, world);
    world.set(1, obj(1, 'u2050.Core', { underpowered: true })); // the Reactor is a producer: not `powered`, never flagged
    expect(sweep(tracker, world).map((c) => [c.name, c.object])).toEqual([['loop.stop', 1]]);
    world.set(1, obj(1, 'u2050.Core'));
    expect(sweep(tracker, world).map((c) => [c.name, c.object])).toEqual([['loop.start', 1]]);
  });

  it('a structure that is gone, dying, sold, or only a ghost in the fog stops humming', () => {
    const { world, tracker } = setup([obj(1, 'u2050.Core'), obj(2, 'u2050.Core'), obj(3, 'u2050.Core'), obj(4, 'u2050.Core')]);
    sweep(tracker, world);
    world.delete(1);
    world.set(2, obj(2, 'u2050.Core', { dead: true }));
    world.set(3, obj(3, 'u2050.Core', { construction: -40 }));
    world.set(4, obj(4, 'u2050.Core', { ghost: true }));
    expect(sweep(tracker, world).map((c) => [c.name, c.object])).toEqual([['loop.stop', 1], ['loop.stop', 2], ['loop.stop', 3], ['loop.stop', 4]]);
  });

  it('an enemy structure that comes into sight hums from then on (no event announces it)', () => {
    const { world, tracker } = setup();
    expect(sweep(tracker, world)).toEqual([]);
    world.set(9, obj(9, 'u2050.Reactor'));
    expect(sweep(tracker, world).map((c) => c.object)).toEqual([9]);
  });

  it('a reset forgets every hum, so a new match starts them all again', () => {
    const { world, tracker } = setup([obj(1, 'u2050.Core')]);
    sweep(tracker, world);
    tracker.reset();
    expect(tracker.size).toBe(0);
    expect(sweep(tracker, world)).toHaveLength(1);
  });
});

describe('the damaged hum', () => {
  const sweep = (t: LoopTracker, world: Map<number, LoopObject>): AudioCue[] => { const out: AudioCue[] = []; t.sweep(world.values(), out); return out; };
  /** Every hum template has a damaged variant, except the Fabricator (to see the fallback). */
  const withVariants = (initial: LoopObject[]) => {
    const s = setup(initial);
    const tracker = new LoopTracker((t) => HUMS.has(t), (t, st) => st === 'damaged' && t !== 'u2050.Fabricator');
    s.ctx.loops = { tracker, objectOf: (id) => s.world.get(id) };
    return { ...s, tracker };
  };
  const brief = (cues: readonly AudioCue[]) => cues.map((c) => [c.name, c.object, c.state ?? null]);

  it('a Reactor that is badly hurt switches to its damaged hum on the next sweep, and back to the plain one when repaired', () => {
    const { world, tracker } = withVariants([obj(1, 'u2050.Reactor')]);
    expect(brief(sweep(tracker, world))).toEqual([['loop.start', 1, null]]);
    world.set(1, obj(1, 'u2050.Reactor', { conditions: HURT }));
    expect(brief(sweep(tracker, world))).toEqual([['loop.stop', 1, null], ['loop.start', 1, 'damaged']]);
    expect(sweep(tracker, world)).toEqual([]); // and it stays: no restart every sweep
    world.set(1, obj(1, 'u2050.Reactor'));
    expect(brief(sweep(tracker, world))).toEqual([['loop.stop', 1, null], ['loop.start', 1, null]]);
    expect(sweep(tracker, world)).toEqual([]);
  });

  it('only the badly damaged state counts: the first scratch (the sim\'s damaged state, 70 percent) keeps the plain hum', () => {
    const { world, tracker } = withVariants([obj(1, 'u2050.Core')]);
    sweep(tracker, world);
    world.set(1, obj(1, 'u2050.Core', { conditions: SCRATCHED }));
    expect(sweep(tracker, world)).toEqual([]);
  });

  it('a structure first seen already hurt (a loaded save, an enemy coming into sight, a start event) starts with the damaged hum', () => {
    const { world, tracker, ctx } = withVariants([obj(1, 'u2050.Core', { conditions: HURT }), obj(2, 'u2050.Reactor', { conditions: HURT })]);
    expect(brief(loopCues(cuesFor([completed(2)], ctx)))).toEqual([['loop.start', 2, 'damaged']]);
    expect(brief(sweep(tracker, world))).toEqual([['loop.start', 1, 'damaged']]); // the Reactor already hums
  });

  it('a template with no damaged hum keeps its plain one: no state on the cue, no stop and restart of the same sound', () => {
    const { world, tracker } = withVariants([obj(1, 'u2050.Fabricator')]);
    expect(brief(sweep(tracker, world))).toEqual([['loop.start', 1, null]]);
    world.set(1, obj(1, 'u2050.Fabricator', { conditions: HURT }));
    expect(sweep(tracker, world)).toEqual([]);
    world.set(1, obj(1, 'u2050.Fabricator'));
    expect(sweep(tracker, world)).toEqual([]);
  });

  it('with no variant function at all the tracker behaves exactly as before', () => {
    const { world, tracker } = setup([obj(1, 'u2050.Reactor', { conditions: HURT })]);
    expect(brief(sweep(tracker, world))).toEqual([['loop.start', 1, null]]);
    world.set(1, obj(1, 'u2050.Reactor'));
    expect(sweep(tracker, world)).toEqual([]);
  });

  it('a hurt structure that is destroyed stops once; power loss still silences a hurt one', () => {
    const { world, tracker } = withVariants([obj(1, 'u2050.Core', { conditions: HURT })]);
    sweep(tracker, world);
    world.set(1, obj(1, 'u2050.Core', { conditions: HURT, underpowered: true }));
    expect(brief(sweep(tracker, world))).toEqual([['loop.stop', 1, null]]);
    world.set(1, obj(1, 'u2050.Core', { conditions: HURT }));
    expect(brief(sweep(tracker, world))).toEqual([['loop.start', 1, 'damaged']]);
  });
});

describe('the Ambient lookup', () => {
  const ev = (id: string, o: Record<string, unknown> = {}) =>
    ({ id, kind: 'sound', files: [`audio/sfx/${id}_1.ogg`], volume: 35, limit: 1, priority: 'lowest', control: ['loop'], type: ['world', 'shrouded', 'everyone'], minRange: 40, maxRange: 350, ...o });
  const doc = (skin: boolean): AudioEventsV0 =>
    ({ schema: 'gen.audio/0', events: [ev('ReactorAmbient'), ev('CoreAmbient'), ev('CoreSelect', { control: [], limit: 1 })], eva: [], misc: [], ...(skin ? { skin: {} } : {}) }) as unknown as AudioEventsV0;

  it('a skin catalogue finds <Stem>Ambient for a structure by the stem rule of its select, with the event\'s range, level and limit', () => {
    const cat = catalogFromAudio(doc(true), 'NullDirective');
    const hit = cat.find('loop.start', 'u2050.Reactor', undefined, true);
    expect(hit).toMatchObject({ id: 'ReactorAmbient', files: ['audio/sfx/ReactorAmbient_1.ogg'], limit: 1, minRange: 40, maxRange: 350, shrouded: true });
    expect(hit?.volume).toBeCloseTo(0.35);
    expect(cat.find('loop.start', 'u2050.Core', undefined, true)?.id).toBe('CoreAmbient');
  });

  it('a damaged state finds <Stem>AmbientDamaged, and falls back to the plain hum where the template has none (or the state is absent)', () => {
    const d: AudioEventsV0 = { ...doc(true), events: [...doc(true).events, ev('ReactorAmbientDamaged')] } as unknown as AudioEventsV0;
    const cat = catalogFromAudio(d, 'NullDirective');
    expect(cat.find('loop.start', 'u2050.Reactor', 'damaged', true)?.id).toBe('ReactorAmbientDamaged');
    expect(cat.find('loop.start', 'u2050.Reactor', undefined, true)?.id).toBe('ReactorAmbient');
    expect(cat.find('loop.start', 'u2050.Core', 'damaged', true)?.id).toBe('CoreAmbient'); // no CoreAmbientDamaged in this pack
    expect(catalogFromAudio({ ...d, skin: undefined } as unknown as AudioEventsV0, 'America').find('loop.start', 'u2050.Reactor', 'damaged', true)).toBeNull();
  });

  it('only for a structure, and only a template with an event of its own: no generic hum, no fallback', () => {
    const cat = catalogFromAudio(doc(true), 'NullDirective');
    expect(cat.find('loop.start', 'u2050.Reactor')).toBeNull(); // a unit of that name
    expect(cat.find('loop.start', 'u2050.Depot', undefined, true)).toBeNull();
    expect(cat.find('loop.start', undefined, undefined, true)).toBeNull();
  });

  it('the install\'s catalogue (Zero Hour) never finds one, even when an event of that name exists', () => {
    const cat = catalogFromAudio(doc(false), 'America');
    expect(cat.find('loop.start', 'u2050.Reactor', undefined, true)).toBeNull();
    expect(cat.find('loop.start', 'zh.AmericaPowerPlant', undefined, true)).toBeNull();
  });
});
