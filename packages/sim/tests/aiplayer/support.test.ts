// Support duties (docs/plans/2050-ai-roster.md, task R7): garrison, transports, escorts and healing transports, with the `support` feature on. The faction is invented for the test
// (a bunker, a carrier, a healing carrier, a healer and a detector that exist nowhere else): the doctrine reads container and component types, never names.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { withDoctrine } from '../../src';
import type { ObjectView } from '../../src';
import { SupportState } from '../../src/aiplayer/doctrine/support';
import { detectorConfig, garrisonConfig } from '../fixtures/m6b';
import { containConfig } from '../fixtures/baseC';
import { riderChangeConfig } from '../fixtures/gla';
import { cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

type Ruleset = ReturnType<typeof import('../fixtures/skirmishEngine').skirmishRuleset>;

const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
const BASE: NonNullable<HarnessOptions['objects']> = [
  ['fx.ChinaCommandCenter', 2, 250, 250], ['fx.Dozer', 2, 200, 200], ['fx.PowerPlant', 2, 300, 300], ['fx.Barracks', 2, 200, 300],
];
const players = (): HarnessOptions['players'] => [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 100, type: 'computer', difficulty: 'normal' },
];
const mux = { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false };
const healConfig = { ...mux, singleBurst: false, healingAmount: 10, healingDelayMs: 1000, startHealingDelayMs: 5000, radius: 0, affectsWholePlayer: false, skipSelfForHealing: false, requiredKindOf: [], forbiddenKindOf: [], initiallyActive: true };

/** The skirmish fixture plus a bunker, an unarmed carrier, a carrier that mends its riders, an unarmed healer and a detector. */
const patch = (r: Ruleset): Ruleset => {
  const objects = r.objects ?? [];
  const find = (id: string): (typeof objects)[number] => objects.find((o) => o.id === id) as (typeof objects)[number];
  const tank = find('fx.HeavyTank');
  const ranger = { ...find('fx.Ranger'), transportSlots: 1 };
  const patriot = find('fx.Patriot');
  const carrier = (id: string, regen: number) => ({
    ...tank, id, kinds: [...tank.kinds, 'transport'], weaponSets: [],
    components: [...(tank.components ?? []), { key: 'contain', type: 'container.transport', config: containConfig({ healthRegenPercentPerSec: regen, exitDelayMs: 0 }) }],
  });
  // a rider vehicle (a bike) with two rider rows: a light gun for the Ranger, a heavy one for the Trooper (infantry with no gun of its own)
  const gun = (r.weapons ?? []).find((w) => w.id === 'fx.TankGun') as NonNullable<Ruleset['weapons']>[number];
  const bikeGun = (id: string, primary: number) => ({ ...gun, id, damage: { ...gun.damage, primary } });
  const row = (template: string, flag: string, index: number) => ({ index, template, modelCondition: `rider${index}`, weaponSetFlag: flag, status: `rider${index}`, commandSet: null, locomotorSet: 'normal' });
  const bikeConfig = { ...riderChangeConfig, initialPayload: null, riders: [row('fx.Ranger', 'weaponRiderLight', 2), row('fx.Trooper', 'weaponRiderHeavy', 3)] };
  return {
    ...r,
    weapons: [...(r.weapons ?? []), bikeGun('fx.BikeGunLight', 20), bikeGun('fx.BikeGunHeavy', 90)],
    objects: [
      ...objects.map((o) => (o.id === 'fx.Ranger' ? { ...o, transportSlots: 1 } : o)),
      { ...tank, id: 'fx.Bike', kinds: [...tank.kinds], weaponSets: [{ key: '', conditions: [], weapons: [] }, { key: 'weaponRiderLight', conditions: ['weaponRiderLight'], weapons: [{ slot: 'primary', ref: 'fx.BikeGunLight' }] }, { key: 'weaponRiderHeavy', conditions: ['weaponRiderHeavy'], weapons: [{ slot: 'primary', ref: 'fx.BikeGunHeavy' }] }], components: [...(tank.components ?? []), { key: 'ride', type: 'container.riderChange', config: bikeConfig }] },
      { ...ranger, id: 'fx.Trooper', weaponSets: [], components: [...(ranger.components ?? [])] },
      { ...patriot, id: 'fx.Bunker', weaponSets: [], geometry: { shape: 'box', majorRadius: 40, minorRadius: 40, height: 30 }, kinds: [...patriot.kinds, 'garrisonable'], components: [...(patriot.components ?? []).filter((c) => c.type !== 'container.garrison'), { key: 'garrison', type: 'container.garrison', config: garrisonConfig }] },
      carrier('fx.Carrier', 0),
      carrier('fx.MedCarrier', 30),
      { ...ranger, id: 'fx.Healer', weaponSets: [], components: [...(ranger.components ?? []), { key: 'heal', type: 'autoHeal', config: healConfig }] },
      { ...ranger, id: 'fx.Spotter', weaponSets: [], components: [...(ranger.components ?? []), { key: 'detector', type: 'stealthDetector', config: detectorConfig }] },
    ],
  } as Ruleset;
};

const wave = (): SkirmishAiDef => def({
  scripts: [always], sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] },
  teams: [teamDef('Wave', { genericHooks: ['Always'], units: [{ template: 'fx.Ranger', min: 1, max: 1 }] })],
});
const withSupport = (features: boolean): SkirmishAiDef => withDoctrine(wave(), features ? ['support'] : []);

const make = (objects: HarnessOptions['objects'], features = true) => harness(withSupport(features), { players: players(), patch, passEvents: true, objects: [...BASE, ...(objects ?? [])] });
type H = ReturnType<typeof make>;

const objs = (h: H, template: string, owner = 2): ObjectView[] => h.w.world.objects().filter((o) => o.owner === owner && o.template.id === template) as unknown as ObjectView[];
const one = (h: H, template: string, owner = 2) => {
  const o = objs(h, template, owner)[0];
  if (o === undefined) throw new Error(`no ${template}`);
  return o;
};
/** Puts the AI's objects of `ids` on a fresh wave team, as the plan engine would. */
function formWave(h: H, ids: number[]): void {
  const inst = h.ai.teams.createInstance(0, true);
  for (const id of ids) h.ai.teams.join(inst, id);
}
const hurt = (o: ObjectView, pct: number): void => { const b = (o as unknown as { slots: { body: { maxHealth: number; changeHealth(d: number): void; health: number } } }).slots.body; b.changeHealth(-(b.health - (b.maxHealth * pct) / 100)); };

describe('support: garrison', () => {
  const setup = (features = true) => make([['fx.Bunker', 2, 450, 250], ['fx.Ranger', 2, 200, 250], ['fx.Ranger', 2, 210, 260], ['fx.Ranger', 1, 800, 250]], features);

  it('an attack on the base: idle infantry of the default team enter the bunker nearest the attacker', () => {
    const h = setup();
    h.tick(40);
    const bunker = one(h, 'fx.Bunker');
    const enters = h.commandsOf('enter').filter((c) => c.target === bunker.id);
    expect(enters.length).toBeGreaterThan(0);
    expect(enters[0]!.objects.length).toBe(2);
    h.tick(400);
    expect(bunker.slots.garrison?.used()).toBe(2);
    expect(h.w.of('garrisoned').filter((e) => e.entered).length).toBe(2);
    expect(h.ai.doctrine.support.garrisons).toEqual([bunker.id]);
  });

  it('no enemy near: nobody garrisons', () => {
    const h = make([['fx.Bunker', 2, 450, 250], ['fx.Ranger', 2, 200, 250], ['fx.Ranger', 1, 1150, 1150]]);
    h.tick(120);
    expect(h.commandsOf('enter')).toEqual([]);
  });

  it('feature off: the same attack leaves the infantry alone, and nothing is written', () => {
    const h = setup(false);
    h.tick(120);
    expect(h.commandsOf('enter')).toEqual([]);
    expect(h.ai.doctrine.on).toBe(false);
  });

  it('a unit that belongs to a wave stays with it', () => {
    const h = setup();
    const r = objs(h, 'fx.Ranger');
    formWave(h, r.map((o) => o.id));
    h.tick(120);
    expect(h.commandsOf('enter')).toEqual([]);
  });

  it('they leave when the bunker falls below its health share, and not before', () => {
    const h = setup();
    h.tick(400);
    const bunker = one(h, 'fx.Bunker');
    expect(bunker.slots.garrison?.used()).toBe(2);
    hurt(bunker, 50);
    h.tick(1);
    h.tick(39);
    expect(h.commandsOf('evacuate')).toEqual([]);
    hurt(bunker, 38); // below the AI's 40 percent
    h.tick(40);
    expect(h.commandsOf('evacuate').some((c) => c.objects.includes(bunker.id))).toBe(true);
    h.tick(30);
    expect(bunker.slots.garrison?.used()).toBe(0);
    expect(h.ai.doctrine.support.garrisons).toEqual([]);
  });

  it('the base calm for a while: the garrison empties', () => {
    const h = setup();
    h.tick(400);
    const bunker = one(h, 'fx.Bunker');
    expect(bunker.slots.garrison?.used()).toBe(2);
    // the attacker goes away
    const e = one(h, 'fx.Ranger', 1) as unknown as { pos: { x: number; y: number } };
    e.pos.x = 1150;
    e.pos.y = 1150;
    h.tick(700);
    expect(h.commandsOf('evacuate').some((c) => c.objects.includes(bunker.id))).toBe(true);
  });
});

describe('support: transports', () => {
  it('a wave with infantry and a transport loads before it leaves, and unloads short of the target', () => {
    const h = make([['fx.Carrier', 2, 200, 250], ['fx.Ranger', 2, 200, 270], ['fx.Ranger', 2, 210, 270]]);
    const carrier = one(h, 'fx.Carrier');
    formWave(h, [carrier.id, ...objs(h, 'fx.Ranger').map((o) => o.id)]);
    h.tick(30);
    const loads = h.commandsOf('enter').filter((c) => c.target === carrier.id);
    expect(loads.length).toBeGreaterThan(0);
    h.tick(120);
    expect(carrier.slots.contain?.used()).toBe(2);
    expect(h.w.of('contained').length).toBe(2);
    // the wave leaves: the carrier is out of the base, bound for a place 900 away, and keeps its riders
    (carrier.pos as { x: number }).x = 1000;
    h.world.enqueue({ type: 'attackMove', player: 2, objects: [carrier.id], to: { x: 1000, y: 1150 } }, 'ai');
    h.tick(40);
    expect(h.commandsOf('evacuate')).toEqual([]);
    expect(carrier.slots.contain?.used()).toBe(2);
    // then bound for a place 350 away: it unloads short of it
    h.world.enqueue({ type: 'attackMove', player: 2, objects: [carrier.id], to: { x: 1000, y: 600 } }, 'ai');
    h.tick(40);
    expect(h.commandsOf('evacuate').some((c) => c.objects.includes(carrier.id))).toBe(true);
    h.tick(60);
    expect(carrier.slots.contain?.used()).toBe(0);
    // the riders go on to where the carrier was bound
    // (one at a time: they come out of the door one exit apart)
    const sent = h.commandsOf('attackMove').filter((c) => c.to.x === 1000 && c.to.y === 600).flatMap((c) => c.objects).sort();
    expect(sent).toEqual(objs(h, 'fx.Ranger').map((o) => o.id).sort());
    expect(h.ai.doctrine.support.drops).toEqual([]);
  });

  it('a wave with no transport is left alone', () => {
    const h = make([['fx.Ranger', 2, 200, 270]]);
    formWave(h, objs(h, 'fx.Ranger').map((o) => o.id));
    h.tick(60);
    expect(h.commandsOf('enter')).toEqual([]);
  });
});

describe('support: escorts', () => {
  it('a healer (an aura carrier) follows the wave centre', () => {
    const h = make([['fx.HeavyTank', 2, 900, 250], ['fx.HeavyTank', 2, 920, 250], ['fx.Healer', 2, 400, 250]]);
    const tanks = objs(h, 'fx.HeavyTank');
    const healer = one(h, 'fx.Healer');
    formWave(h, [...tanks.map((t) => t.id), healer.id]);
    h.tick(40);
    const moves = h.commandsOf('move').filter((c) => c.objects.includes(healer.id));
    expect(moves.length).toBeGreaterThan(0);
    expect(moves[0]!.to.x).toBeCloseTo(910, 0);
    h.tick(400);
    expect(Math.abs(healer.pos.x - 910)).toBeLessThan(300);
  });

  it('a detector follows the wave', () => {
    const h = make([['fx.HeavyTank', 2, 900, 250], ['fx.Spotter', 2, 500, 250]]);
    const spotter = one(h, 'fx.Spotter');
    formWave(h, [one(h, 'fx.HeavyTank').id, spotter.id]);
    h.tick(40);
    expect(h.commandsOf('move').some((c) => c.objects.includes(spotter.id) && Math.abs(c.to.x - 900) < 2)).toBe(true);
  });

  it('an escort already with the wave is not sent anywhere', () => {
    const h = make([['fx.HeavyTank', 2, 900, 250], ['fx.Healer', 2, 950, 250]]);
    formWave(h, [one(h, 'fx.HeavyTank').id, one(h, 'fx.Healer').id]);
    h.tick(60);
    expect(h.commandsOf('move')).toEqual([]);
  });

  it('feature off: the healer is not sent', () => {
    const h = make([['fx.HeavyTank', 2, 900, 250], ['fx.Healer', 2, 400, 250]], false);
    formWave(h, [one(h, 'fx.HeavyTank').id, one(h, 'fx.Healer').id]);
    h.tick(60);
    expect(h.commandsOf('move')).toEqual([]);
  });
});

describe('support: healing transports', () => {
  it('hurt idle infantry enter a healing transport, and it empties when they are mended', () => {
    const h = make([['fx.MedCarrier', 2, 200, 250], ['fx.Ranger', 2, 200, 280], ['fx.Carrier', 2, 210, 250]]);
    const ranger = one(h, 'fx.Ranger');
    hurt(ranger, 30);
    h.tick(40);
    const med = one(h, 'fx.MedCarrier');
    const enters = h.commandsOf('enter').filter((c) => c.objects.includes(ranger.id));
    expect(enters.map((c) => c.target)).toEqual([med.id]); // the plain carrier is not a healer
    h.tick(30);
    expect(med.slots.contain?.used()).toBe(1);
    expect(h.commandsOf('evacuate')).toEqual([]); // still mending
    h.tick(120);
    expect(h.commandsOf('evacuate').some((c) => c.objects.includes(med.id))).toBe(true);
    expect((ranger.slots.body?.health ?? 0) / (ranger.slots.body?.maxHealth ?? 1)).toBeGreaterThanOrEqual(0.9);
    expect(med.slots.contain?.used()).toBe(0);
    expect(h.ai.doctrine.support.healers).toEqual([]);
  });
});

describe('support: riders', () => {
  const rider = (h: H): ObjectView | undefined => {
    const id = one(h, 'fx.Bike').slots.rider?.rider() ?? null;
    return id === null ? undefined : (h.w.world.get(id) as unknown as ObjectView | undefined);
  };

  it('an empty rider vehicle takes the rider whose weapon set hits hardest, not the nearest one', () => {
    // the Ranger stands nearer the bike and carries the light gun; the Trooper is farther and carries the heavy one
    const h = make([['fx.Bike', 2, 200, 250], ['fx.Ranger', 2, 215, 250], ['fx.Trooper', 2, 200, 275]]);
    h.tick(60);
    const bike = one(h, 'fx.Bike');
    const trooper = one(h, 'fx.Trooper');
    const enters = h.commandsOf('enter').filter((c) => c.target === bike.id);
    expect(enters).toHaveLength(1);
    expect(enters[0]!.objects).toEqual([trooper.id]);
    h.tick(300);
    expect(rider(h)?.id).toBe(trooper.id);
    expect(one(h, 'fx.Ranger').containedBy).toBeNull();
  });

  it('a rider of a wave is not taken', () => {
    const h = make([['fx.Bike', 2, 200, 250], ['fx.Trooper', 2, 240, 250]]);
    formWave(h, [one(h, 'fx.Trooper').id]);
    h.tick(60);
    expect(h.commandsOf('enter').filter((c) => c.target === one(h, 'fx.Bike').id)).toEqual([]);
  });

  it('a bike with a rider already in it is left alone', () => {
    const h = make([['fx.Bike', 2, 200, 250], ['fx.Trooper', 2, 240, 250]]);
    const bike = one(h, 'fx.Bike') as unknown as { slots: { contain: { add(o: unknown): boolean } } };
    bike.slots.contain.add(one(h, 'fx.Trooper') as unknown);
    h.tick(60);
    expect(h.commandsOf('enter').filter((c) => c.target === one(h, 'fx.Bike').id)).toEqual([]);
  });

  it('feature off: the empty bike stays empty', () => {
    const h = make([['fx.Bike', 2, 200, 250], ['fx.Trooper', 2, 240, 250]], false);
    h.tick(60);
    expect(h.commandsOf('enter')).toEqual([]);
    expect(one(h, 'fx.Bike').slots.rider?.rider()).toBeNull();
  });
});

describe('support: state', () => {
  it('writes nothing to the hash while off, and its state while on', () => {
    const on = make([['fx.Bunker', 2, 450, 250], ['fx.Ranger', 2, 200, 250], ['fx.Ranger', 1, 800, 250]]);
    on.tick(30);
    const bytes = (st: SupportState): number[] => { const out: number[] = []; st.writeHash({ u8: (v: number) => out.push(v), u16: (v: number) => out.push(v), u32: (v: number) => out.push(v), i32: (v: number) => out.push(v), f64: (v: number) => out.push(v), bool: (v: boolean) => out.push(v ? 1 : 0), str: () => undefined } as never); return out; };
    expect(bytes(on.ai.doctrine.support).length).toBeGreaterThan(3);
    expect(bytes(new SupportState())).toEqual([-1, 0, 0, 0, 0]);
  });
});
