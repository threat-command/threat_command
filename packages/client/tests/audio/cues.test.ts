// Sim events to sound cues (Milestone 6 plan 7.4 item 7).
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { CueContext } from '../../src/audio/cues';
import { ackCue, cuesFor, spatialize } from '../../src/audio/cues';

const objects: Record<number, { owner: number; kinds: string[]; template: string; x: number; y: number }> = {
  1: { owner: 1, kinds: ['vehicle'], template: 'tank', x: 100, y: 100 },
  2: { owner: 1, kinds: ['structure'], template: 'hq', x: 200, y: 200 },
  3: { owner: 2, kinds: ['infantry'], template: 'grunt', x: 900, y: 100 },
  4: { owner: 2, kinds: ['structure'], template: 'ehq', x: 1000, y: 900 },
};
const ctx: CueContext = {
  viewer: 1,
  ownerOf: (id) => objects[id]?.owner,
  kindsOf: (id) => objects[id]?.kinds,
  templateOf: (id) => objects[id]?.template,
  posOf: (id) => (objects[id] === undefined ? undefined : { x: objects[id].x, y: objects[id].y }),
  relation: (a, b) => (a === b ? 'allies' : 'enemies'),
};
const T = 1;

describe('cuesFor: brown-out tiers (Null Directive)', () => {
  const tier = (player: number, previous: 0 | 1 | 2 | 3, t: 0 | 1 | 2 | 3): SimEvent => ({ type: 'brownoutTierChanged', tick: T, player, tier: t, previous });
  const names = (e: SimEvent[], c: CueContext = ctx) => cuesFor(e, c).map((x) => x.name);

  it('the viewer hears rising to tier 2, rising to tier 3 and the return to full power', () => {
    expect(names([tier(1, 1, 2)])).toEqual(['eva.brownoutTier2']);
    expect(names([tier(1, 0, 2)])).toEqual(['eva.brownoutTier2']);
    expect(names([tier(1, 2, 3)])).toEqual(['eva.brownoutTier3']);
    expect(names([tier(1, 1, 3)])).toEqual(['eva.brownoutTier3']);
    expect(names([tier(1, 3, 0)])).toEqual(['eva.brownoutRecovered']);
    expect(names([tier(1, 1, 0)])).toEqual(['eva.brownoutRecovered']);
  });

  it('tier 1 keeps the existing low-power line, and a fall to a lower non-zero tier is silent', () => {
    expect(names([tier(1, 0, 1)])).toEqual([]);
    expect(names([tier(1, 3, 2)])).toEqual([]);
    expect(names([tier(1, 3, 1)])).toEqual([]);
    expect(names([tier(1, 2, 1)])).toEqual([]);
  });

  it('an opponent\'s tiers make no sound at all', () => {
    for (const [p, t] of [[0, 2], [0, 3], [2, 0]] as const) expect(names([tier(2, p, t)])).toEqual([]);
  });

  it('the cue carries the announcer priority and nothing positional', () => {
    expect(cuesFor([tier(1, 1, 3)], ctx)).toEqual([{ name: 'eva.brownoutTier3', priority: 6 }]);
  });
});

describe('cuesFor', () => {
  it('a shot is a "fire" at the shooter with the weapon as variant and the shooter\'s template', () => {
    const c = cuesFor([{ type: 'weaponFired', tick: T, source: 3, slot: 'primary', weapon: 'zh.Rifle', barrel: 0, target: { kind: 'object', id: 1 } as never }], ctx);
    expect(c).toEqual([{ name: 'fire', variant: 'zh.Rifle', by: 'grunt', at: { x: 900, y: 100 }, priority: 1 }]);
  });

  it('deaths: a structure, a unit; an unknown victim makes no sound', () => {
    const ev = (victim: number): SimEvent => ({ type: 'objectDied', tick: T, victim, killer: null, deathType: 'normal' });
    expect(cuesFor([ev(4)], ctx).map((c) => c.name)).toEqual(['death.structure']);
    expect(cuesFor([ev(3)], ctx).map((c) => c.name)).toEqual(['death.unit']);
    expect(cuesFor([ev(99)], ctx)).toEqual([]);
  });

  it('with the FX subsystem live a death cue is only a fallback (EA plays the death through the FX list; the player drops the cue where an FX sound sounded)', () => {
    const ev = (victim: number): SimEvent => ({ type: 'objectDied', tick: T, victim, killer: null, deathType: 'normal' });
    expect(cuesFor([ev(4), ev(3)], { ...ctx, fxLive: true }).map((c) => [c.name, c.fallback])).toEqual([['death.structure', true], ['death.unit', true]]);
    expect(cuesFor([ev(4), ev(3)], { ...ctx, fxLive: false }).map((c) => [c.name, c.fallback])).toEqual([['death.structure', undefined], ['death.unit', undefined]]);
    // other cues are untouched by the flag
    expect(cuesFor([{ type: 'unitProduced', tick: T, producer: 2, id: 1, template: 'tank' }], { ...ctx, fxLive: true }).map((c) => c.name)).toEqual(['eva.unitReady']);
  });

  it('EVA: your unit ready, your building complete (with a builder), your upgrade, your low power', () => {
    const c = cuesFor([
      { type: 'unitProduced', tick: T, producer: 2, id: 1, template: 'tank' },
      { type: 'unitProduced', tick: T, producer: 4, id: 3, template: 'grunt' },
      { type: 'constructionCompleted', tick: T, builder: 7, id: 2 },
      { type: 'constructionCompleted', tick: T, builder: null, id: 2 },
      { type: 'constructionCompleted', tick: T, builder: 7, id: 4 },
      { type: 'upgradeCompleted', tick: T, player: 1, target: null, upgrade: 'u' },
      { type: 'upgradeCompleted', tick: T, player: 2, target: null, upgrade: 'u' },
      { type: 'powerChanged', tick: T, player: 1, production: 1, consumption: 5, brownOut: true },
      { type: 'powerChanged', tick: T, player: 1, production: 5, consumption: 5, brownOut: false },
    ], ctx);
    expect(c.map((x) => x.name)).toEqual(['eva.unitReady', 'eva.buildingComplete', 'eva.upgradeComplete', 'eva.lowPower']);
  });

  it('low power is announced once when a brown-out begins, not at every power report during it (the sim reports each plant and consumer that changes)', () => {
    const power = (brownOut: boolean, player = 1): SimEvent => ({ type: 'powerChanged', tick: T, player, production: 1, consumption: brownOut ? 5 : 1, brownOut });
    const run = (events: SimEvent[], c: CueContext) => cuesFor(events, c).filter((x) => x.name === 'eva.lowPower').length;
    // short on power, then three more consumers while still short, then restored, then short again: two brown-outs
    const seq = [power(true), power(true), power(true), power(true), power(false), power(true), power(true)];
    expect(run(seq, { ...ctx, brownOuts: new Set() })).toBe(2);
    // the set is the caller's memory between ticks: one report per tick still announces once
    const mem = new Set<number>();
    expect([power(true), power(true), power(false), power(true)].map((e) => run([e], { ...ctx, brownOuts: mem }))).toEqual([1, 0, 0, 1]);
    // another player's brown-out is not the viewer's and does not touch the viewer's state
    expect(run([power(true, 2)], { ...ctx, brownOuts: new Set() })).toBe(0);
    // without the memory (the Zero Hour game) every report while short is a request, as before
    expect(run(seq, ctx)).toBe(6);
  });

  it('income: the viewer\'s own cashReceived is a quiet 2-D "cash" cue; another player\'s is not heard', () => {
    const cash = (player: number): SimEvent => ({ type: 'cashReceived', tick: T, player, source: 2, amount: 300 });
    expect(cuesFor([cash(1)], ctx)).toEqual([{ name: 'cash', priority: 1 }]); // no `at`: heard wherever the camera is
    expect(cuesFor([cash(2)], ctx)).toEqual([]);
  });

  it('a delivery aircraft letting go of its load is a positioned "flyby" cue of its template; one with no known position makes none', () => {
    const objectsWith = { ...objects, 9: { owner: 1, kinds: ['aircraft'], template: 'u2050.DropPadDrone', x: 300, y: 400 } };
    const c2: CueContext = { ...ctx, ownerOf: (id) => objectsWith[id as 9]?.owner, templateOf: (id) => objectsWith[id as 9]?.template, posOf: (id) => (objectsWith[id as 9] === undefined ? undefined : { x: objectsWith[id as 9].x, y: objectsWith[id as 9].y }) };
    const delivered = (aircraft: number): SimEvent => ({ type: 'payloadDelivered', tick: T, aircraft, power: null });
    expect(cuesFor([delivered(9)], c2)).toEqual([{ name: 'flyby', variant: 'u2050.DropPadDrone', at: { x: 300, y: 400 }, priority: 1 }]);
    expect(cuesFor([delivered(99)], c2)).toEqual([]);
  });

  it('EVA: base under attack for a hit structure, unit under attack for a unit; only from an enemy, only on your own', () => {
    const hit = (victim: number, source: number | null): SimEvent => ({ type: 'damaged', tick: T, victim, source, amount: 5, damageType: 'x' });
    const eva = (e: SimEvent): string[] => cuesFor([e], ctx).map((c) => c.name).filter((n) => n.startsWith('eva.'));
    expect(eva(hit(2, 3))).toEqual(['eva.baseUnderAttack']);
    expect(eva(hit(1, 3))).toEqual(['eva.unitUnderAttack']);
    expect(eva(hit(4, 1))).toEqual([]); // you hit them
    expect(eva(hit(1, null))).toEqual([]);
    expect(eva(hit(2, 1))).toEqual([]); // friendly fire
  });

  it('a blow sounds on what it struck: a "hit" at the victim with its template and its class; damage over time, healing and bookkeeping make none', () => {
    // solar.io, 2026-10-25: a tank, a building and a soldier sounded alike when hit
    const dmg = (victim: number, damageType: string, amount = 5): SimEvent => ({ type: 'damaged', tick: T, victim, source: 3, amount, damageType });
    const hits = (e: SimEvent) => cuesFor([e], ctx).filter((c) => c.name === 'hit');
    expect(hits(dmg(1, 'armorPiercing'))).toEqual([{ name: 'hit', variant: 'tank', by: 'vehicle', at: { x: 100, y: 100 }, priority: 1 }]);
    expect(hits(dmg(2, 'explosion'))[0]?.by).toBe('structure');
    expect(hits(dmg(3, 'smallArms'))[0]).toMatchObject({ variant: 'grunt', by: 'infantry' }); // whoever owns it: you hear your shots land too
    for (const quiet of ['flame', 'poison', 'healing', 'unresistable', 'SUBDUAL_VEHICLE', 'crush']) expect(hits(dmg(1, quiet)), quiet).toEqual([]);
    expect(hits(dmg(1, 'smallArms', 0))).toEqual([]);
  });

  it('game over makes no cue while the music subsystem plays the end (MultiplayerScripts.scb\'s timers); the 2050 game, which has none, says victory or defeat itself', () => {
    expect(cuesFor([{ type: 'gameOver', tick: T, winners: [1] }], ctx)).toEqual([]);
    expect(cuesFor([{ type: 'gameOver', tick: T, winners: [2] }], ctx)).toEqual([]);
    expect(cuesFor([{ type: 'gameOver', tick: T, winners: [1] }], { ...ctx, endSounds: true }).map((c) => c.name)).toEqual(['eva.victory']);
    expect(cuesFor([{ type: 'gameOver', tick: T, winners: [2] }], { ...ctx, endSounds: true }).map((c) => c.name)).toEqual(['eva.defeat']);
  });

  it('the UI and game-state hooks: queue add and cancel and placement are the viewer\'s own, a refusal for no money is the announcer, a refusal for the place is a buzz', () => {
    const q = (type: 'productionQueued' | 'productionCancelled', producer: number): SimEvent => ({ type, tick: T, producer, entry: 0, ref: 'x' });
    expect(cuesFor([q('productionQueued', 2), q('productionCancelled', 2)], ctx).map((c) => c.name)).toEqual(['ui.queueAdd', 'ui.queueCancel']);
    expect(cuesFor([q('productionQueued', 4)], ctx)).toEqual([]); // the enemy's queue is not yours to hear
    expect(cuesFor([{ type: 'constructionPlaced', tick: T, builder: 1, id: 2, template: 'hq' }], ctx).map((c) => c.name)).toEqual(['ui.placeOk']);
    const rej = (reason: string, player = 1): SimEvent => ({ type: 'commandRejected', tick: T, player, commandType: 'build', objects: [], reason } as unknown as SimEvent);
    expect(cuesFor([rej('cannotAfford')], ctx).map((c) => c.name)).toEqual(['eva.insufficientFunds']);
    expect(cuesFor([rej('illegalLocation')], ctx).map((c) => c.name)).toEqual(['ui.placeInvalid']);
    expect(cuesFor([rej('illegalLocation', 2), rej('queueFull')], ctx)).toEqual([]);
  });

  it('a completed building\'s cue names its builder (the dozer says it) and carries the building; a special power makes a power.initiate cue', () => {
    const [done] = cuesFor([{ type: 'constructionCompleted', tick: T, builder: 7, id: 2 }], ctx);
    expect(done).toMatchObject({ name: 'eva.buildingComplete' });
    expect(done!.variant).toBe(ctx.templateOf(7) ?? '');
    expect(done!.by).toBe(ctx.templateOf(2) ?? '');
    const [p] = cuesFor([{ type: 'specialPowerFired', tick: T, player: 1, power: 'zh.SuperweaponCarpetBomb', source: 1, pos: { x: 5, y: 6 } }], ctx);
    expect(p).toMatchObject({ name: 'power.initiate', variant: 'zh.SuperweaponCarpetBomb', at: { x: 5, y: 6 } });
  });

  it('a jet pack touchdown raises power.land for the Nomad\'s power, where he lands', () => {
    expect(cuesFor([{ type: 'jetPackLanded', tick: T, object: 7, at: { x: 3, y: 4 } }], ctx)).toEqual([{ name: 'power.land', variant: 'u2050.Ability_NomadJetPack', at: { x: 3, y: 4 }, priority: 7 }]);
  });

  it('events in order, and nothing for events with no sound', () => {
    expect(cuesFor([{ type: 'objectCreated', tick: T, id: 1, template: 'tank', owner: 1 }], ctx)).toEqual([]);
  });

  it('acknowledgements are the unit\'s own voice, priority above gunfire', () => {
    expect(ackCue('move', 'tank')).toEqual({ name: 'ack.move', variant: 'tank', priority: 4 });
  });
});

describe('spatialize', () => {
  it('a sound with no place is centred at full volume', () => {
    expect(spatialize({}, { x: 0, y: 0 })).toEqual({ pan: 0, gain: 1 });
  });

  it('pans toward the side it comes from (700 units to the edge) and fades with distance, but not below a fifth', () => {
    expect(spatialize({ at: { x: 700, y: 0 } }, { x: 0, y: 0 }).pan).toBe(1);
    expect(spatialize({ at: { x: -350, y: 0 } }, { x: 0, y: 0 }).pan).toBe(-0.5);
    expect(spatialize({ at: { x: 3000, y: 0 } }, { x: 0, y: 0 }).pan).toBe(1);
    expect(spatialize({ at: { x: 1500, y: 0 } }, { x: 0, y: 0 }).gain).toBeCloseTo(0.5, 9);
    expect(spatialize({ at: { x: 9000, y: 0 } }, { x: 0, y: 0 }).gain).toBe(0.2);
    expect(spatialize({ at: { x: 0, y: 0 } }, { x: 0, y: 0 }).gain).toBe(1);
  });
});
