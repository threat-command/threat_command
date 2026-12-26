// Step 3 of the 2050 sound (2026-11-11, docs/plans/2050-projectiles.md): a munition's impact by its kind, the point-defence and jamming stings, the loops of the flights,
// the fields and the Static's field (they move with their object), and the Zero Hour catalogue, which resolves none of them. The events the sim does not yet carry
// (`projectileIntercepted`, `projectileJammed`) are fed by their shape, the way the hacking test feeds `hackEnded`. Expected names are typed by hand from the
// events of docs/audio-handoff.md "Step 3" and the pack's `sfx.json`.
import { describe, expect, it } from 'vitest';
import type { AudioEventsV0, AudioEventV0 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import type { AudioCue, CueContext } from '../../src/audio/cues';
import { cuesFor } from '../../src/audio/cues';
import { LoopTracker } from '../../src/audio/loops';
import type { LoopObject } from '../../src/audio/loops';
import { LoopBank } from '../../src/audio/loopBank';
import { asMunitionEvent, impactKindOf } from '../../src/audio/munitions';
import { catalogFromAudio } from '../../src/audio/realCatalog';

const T = 7;
const ev = (id: string, files: string[], over: Partial<AudioEventV0> = {}): AudioEventV0 => ({
  id, kind: 'sound', files, filesMorning: [], filesEvening: [], filesNight: [], attack: [], decay: [], volume: 80, minVolume: 0, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0],
  limit: 2, loopCount: 0, priority: 'normal', control: [], type: [], minRange: 0, maxRange: 0, lowPassCutoff: 0, ...over,
});
const STEP3 = ['DetonationMissile', 'DetonationShell', 'DetonationBallistic', 'MunitionShotDown', 'MunitionJammed', 'Weapon_VigilPointDefense', 'Weapon_LumenPointDefense',
  'GuidedMissileAmbient', 'FireFieldAmbient', 'StaticAmbient'];
const skinDoc = (withSkin: boolean): AudioEventsV0 => ({
  schema: 'gen.audio/0',
  events: STEP3.map((id) => ev(id, [`audio/sfx/${id}_1.ogg`], id.endsWith('Ambient') ? { control: ['loop'] } : {})),
  eva: [],
  misc: [],
  ...(withSkin ? { skin: {} } : {}),
});
const ROOT = 'pack:u2050-audio/';
const skin = catalogFromAudio(skinDoc(true), 'Argent', { fileRoot: ROOT });
const install = catalogFromAudio(skinDoc(false), 'Argent');

const ctx = (over: Partial<CueContext> = {}): CueContext => ({
  viewer: 1, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: () => 'enemies', ...over,
});
const names = (cs: AudioCue[]): string[] => cs.map((c) => c.name);

/** A munition's event that the sim does not carry yet, as the sim will emit it: fed by shape (munitions.ts). */
const intercepted = (projectile: number, pos?: { x: number; y: number }): SimEvent =>
  ({ type: 'projectileIntercepted', tick: T, projectile, by: 4, ...(pos ? { pos } : {}) } as unknown as SimEvent);
const jammed = (projectile: number, pos?: { x: number; y: number }): SimEvent =>
  ({ type: 'projectileJammed', tick: T, projectile, by: 4, ...(pos ? { pos } : {}) } as unknown as SimEvent);

describe('the impact of a flying weapon, by its projectile kind', () => {
  it('names the kind of each flying weapon: missiles and rockets, the heavy ballistic missiles, the artillery shells', () => {
    expect(impactKindOf('u2050.Weapon_LancerPaintTarget')).toBe('missile');
    expect(impactKindOf('u2050.Weapon_RocketSalvo')).toBe('missile');
    expect(impactKindOf('u2050.Weapon_MissileArtillery')).toBe('ballistic');
    expect(impactKindOf('u2050.Weapon_SlingMissile')).toBe('ballistic');
    expect(impactKindOf('u2050.Weapon_HeavyArtillery')).toBe('shell');
    expect(impactKindOf('u2050.Weapon_PyrePurgeShells')).toBe('shell');
  });

  it('names no kind for an instant weapon, a Zero Hour weapon or a made-up id', () => {
    expect(impactKindOf('u2050.Weapon_Rifle')).toBeNull();
    expect(impactKindOf('zh.WeaponScudStorm')).toBeNull();
    expect(impactKindOf('u2050.Weapon_NoSuchThing')).toBeNull();
  });

  it('a detonation of a flying weapon is a cue of its kind, where it landed', () => {
    const cs = cuesFor([{ type: 'weaponDetonated', tick: T, weapon: 'u2050.Weapon_SlingMissile', source: 3, pos: { x: 10, y: 20, z: 0 }, veteran: false }], ctx());
    expect(cs).toEqual([{ name: 'detonation', variant: 'ballistic', at: { x: 10, y: 20 }, priority: 2 }]);
  });

  it('a Zero Hour detonation makes no cue', () => {
    expect(cuesFor([{ type: 'weaponDetonated', tick: T, weapon: 'zh.WeaponRocket', source: 3, pos: { x: 1, y: 1, z: 0 }, veteran: false }], ctx())).toEqual([]);
  });

  it('the skin catalogue plays each kind\'s own impact, and the install catalogue none', () => {
    expect(skin.find('detonation', 'missile')?.files).toEqual([`${ROOT}audio/sfx/DetonationMissile_1.ogg`]);
    expect(skin.find('detonation', 'shell')?.files).toEqual([`${ROOT}audio/sfx/DetonationShell_1.ogg`]);
    expect(skin.find('detonation', 'ballistic')?.files).toEqual([`${ROOT}audio/sfx/DetonationBallistic_1.ogg`]);
    expect(install.find('detonation', 'missile')).toBeNull();
  });
});

describe('the point-defence and jamming stings', () => {
  it('a munition shot down is a sting at its place (the sim\'s, else the munition\'s)', () => {
    expect(asMunitionEvent(intercepted(9))).not.toBeNull();
    expect(cuesFor([intercepted(9, { x: 5, y: 6 })], ctx())).toEqual([{ name: 'munition.shotDown', at: { x: 5, y: 6 }, priority: 3 }]);
    expect(cuesFor([intercepted(9)], ctx({ posOf: (id) => (id === 9 ? { x: 1, y: 2 } : undefined) }))).toEqual([{ name: 'munition.shotDown', at: { x: 1, y: 2 }, priority: 3 }]);
  });

  it('a munition lost to jamming is a sputter at its place', () => {
    expect(cuesFor([jammed(9, { x: 3, y: 4 })], ctx())).toEqual([{ name: 'munition.jammed', at: { x: 3, y: 4 }, priority: 3 }]);
  });

  it('an ordinary event is not a munition event', () => {
    expect(asMunitionEvent({ type: 'objectDied', tick: T, victim: 1, killer: null, deathType: 'normal' } as SimEvent)).toBeNull();
  });

  it('the skin catalogue plays MunitionShotDown and MunitionJammed; the install catalogue plays neither', () => {
    expect(skin.find('munition.shotDown', undefined)?.files).toEqual([`${ROOT}audio/sfx/MunitionShotDown_1.ogg`]);
    expect(skin.find('munition.jammed', undefined)?.files).toEqual([`${ROOT}audio/sfx/MunitionJammed_1.ogg`]);
    expect(install.find('munition.shotDown', undefined)).toBeNull();
    expect(install.find('munition.jammed', undefined)).toBeNull();
  });

  it('a Vigil and a Lumen laser shot are the fire of their weapon id, in the skin catalogue', () => {
    const fired = (weapon: string): SimEvent => ({ type: 'weaponFired', tick: T, source: 4, slot: 'tertiary', weapon, barrel: 0, target: { kind: 'object', id: 9 } });
    const c = ctx({ templateOf: () => 'u2050.Vigil', posOf: () => ({ x: 0, y: 0 }) });
    expect(cuesFor([fired('u2050.Weapon_VigilPointDefense')], c)[0]).toMatchObject({ name: 'fire', variant: 'u2050.Weapon_VigilPointDefense', by: 'u2050.Vigil' });
    expect(skin.find('fire', 'u2050.Weapon_VigilPointDefense', 'u2050.Vigil')?.files).toEqual([`${ROOT}audio/sfx/Weapon_VigilPointDefense_1.ogg`]);
    expect(skin.find('fire', 'u2050.Weapon_LumenPointDefense', 'u2050.Lumen')?.files).toEqual([`${ROOT}audio/sfx/Weapon_LumenPointDefense_1.ogg`]);
  });
});

describe('the loops of flights, fields and the Static: they start, move with their object and stop with it', () => {
  const HUMS = (t: string): boolean => skin.find('loop.start', t, undefined, true) !== null;
  const obj = (id: number, template: string, x: number, y: number): LoopObject =>
    ({ id, template, x, y, construction: -1, dead: false, ghost: false, underpowered: false });

  it('a guided missile in flight hums from its launch, moves with the missile, and stops when it dies', () => {
    const world = new Map<number, LoopObject>([[5, obj(5, 'u2050.Shot_GuidedMissile', 100, 100)]]);
    const feed = { tracker: new LoopTracker(HUMS), objectOf: (id: number) => world.get(id) };
    const out: AudioCue[] = [];
    feed.tracker.event({ type: 'objectCreated', tick: T, id: 5, template: 'u2050.Shot_GuidedMissile', owner: 1 } as SimEvent, feed, out);
    expect(out).toEqual([{ name: 'loop.start', object: 5, variant: 'u2050.Shot_GuidedMissile', at: { x: 100, y: 100 }, structure: true, priority: 0 }]);

    out.length = 0;
    world.set(5, obj(5, 'u2050.Shot_GuidedMissile', 180, 100));
    feed.tracker.sweep(world.values(), out);
    expect(out).toEqual([{ name: 'loop.move', object: 5, variant: 'u2050.Shot_GuidedMissile', at: { x: 180, y: 100 }, priority: 0 }]);

    out.length = 0;
    world.set(5, obj(5, 'u2050.Shot_GuidedMissile', 180, 100));
    feed.tracker.sweep(world.values(), out);
    expect(out).toEqual([]); // no move, no cue

    out.length = 0;
    feed.tracker.event({ type: 'objectDied', tick: T, victim: 5, killer: null, deathType: 'normal' } as SimEvent, feed, out);
    expect(out).toEqual([{ name: 'loop.stop', object: 5, variant: 'u2050.Shot_GuidedMissile', priority: 0 }]);
  });

  it('a field and the Static hum with their own events; the install catalogue hums neither', () => {
    expect(skin.find('loop.start', 'u2050.Field_FireField', undefined, true)?.files).toEqual([`${ROOT}audio/sfx/FireFieldAmbient_1.ogg`]);
    expect(skin.find('loop.start', 'u2050.Static', undefined, true)?.files).toEqual([`${ROOT}audio/sfx/StaticAmbient_1.ogg`]);
    expect(install.find('loop.start', 'u2050.Field_FireField', undefined, true)).toBeNull();
    expect(install.find('loop.start', 'u2050.Shot_GuidedMissile', undefined, true)).toBeNull();
  });

  it('with no hum for a template (the Zero Hour game, which has no loop tracker at all), a munition makes no loop cue', () => {
    const noHums = new LoopTracker(() => false);
    const out: AudioCue[] = [];
    noHums.sweep(new Map<number, LoopObject>([[1, obj(1, 'zh.MissileRocket', 0, 0)]]).values(), out);
    expect(out).toEqual([]);
  });

  it('a bank moves a loop to where its object is, and the next election hears it from there', () => {
    const bank = new LoopBank();
    bank.add({ id: 5, key: 'GuidedMissileAmbient', at: { x: 0, y: 0 }, minRange: 40, maxRange: 600, volume: 0.45, limit: 3, shrouded: false, files: ['f.ogg'] });
    bank.move(5, { x: 1000, y: 0 });
    bank.update({ x: 0, y: 0 }, null);
    expect(bank.get(5)?.distance).toBe(1000);
    expect(bank.get(5)?.audible).toBe(false); // beyond its maxRange from the listener now
    bank.move(7, { x: 1, y: 1 }); // a loop not registered is ignored
    expect(bank.size).toBe(1);
  });
});
