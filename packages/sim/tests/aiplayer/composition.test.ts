// Composition (docs/plans/2050-ai-roster.md, task R4): with the `composition` feature on, a team line is a role and a budget filled from what the enemy fields. The faction here is
// invented for the test (units that exist nowhere else): the AI is given a plan that names a tank, and a roster that also holds an anti-air tank and a detector. Nothing in the
// doctrine knows these names; it reads weapon targets, damage types and component types.
import { describe, expect, it } from 'vitest';
import type { BitWords, RulesetInput, SkirmishAiDef } from '../../src';
import { withDoctrine } from '../../src';
import { setStatus } from '../../src/core/status';
import { DOCTRINE_INTERVAL_TICKS, THREAT_INTERVAL_TICKS } from '../../src/aiplayer/doctrine';
import { capabilityOf } from '../../src/aiplayer/doctrine/capability';
import { scoreOf } from '../../src/aiplayer/doctrine/composition';
import { AIR_THRESHOLD } from '../../src/aiplayer/doctrine/threat';
import { detectorConfig } from '../fixtures/m6b';
import { cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

type Ruleset = ReturnType<typeof import('../fixtures/skirmishEngine').skirmishRuleset>;

const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
const BASE: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100], ['fx.WarFactory', 2, 1100, 1000],
];
const players = (money: number): HarnessOptions['players'] => [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money, type: 'computer', difficulty: 'normal' },
];

/** The skirmish fixture plus an anti-air tank (hits only aircraft), a detector, and two defence structures (one ground, one anti-air) a dozer can raise. */
const patch = (r: Ruleset): Ruleset => {
  const objects = r.objects ?? [];
  const find = (id: string): (typeof objects)[number] => objects.find((o) => o.id === id) as (typeof objects)[number];
  const tank = find('fx.HeavyTank');
  const ranger = find('fx.Ranger');
  const patriot = find('fx.Patriot');
  const weapons = r.weapons ?? [];
  const tankGun = weapons.find((w) => w.id === 'fx.TankGun') as (typeof weapons)[number];
  const cmd = (id: string, action: string, object: string) => ({ id, action, object, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] });
  const gunSet = (ref: string) => [{ key: '', conditions: [], weapons: [{ slot: 'primary' as const, ref }] }];
  // one-shot carriers: a suicide blast that reaches its own firer (`fx.Bomb`, the way a suicide unit fires), and one whose blast is thrown well clear of the firer (`fx.Remote`)
  const blast = { ...tankGun, id: 'fx.Blast', damage: { primary: 460, primaryRadius: 45, secondary: 0, secondaryRadius: 0, type: 'explosion', deathType: 'normal' }, range: 12, delayBetweenShotsMs: { min: 100, max: 100 }, radiusDamageAffects: ['allies', 'enemies', 'neutrals', 'suicide'], damageDealtAtSelfPosition: true };
  const remoteBlast = { ...blast, id: 'fx.RemoteBlast', range: 150, damageDealtAtSelfPosition: false };
  // stealth carriers: a heavy tank with innate stealth that holds while it moves only (`fx.Veil`), and one that a shot breaks (`fx.Glass`); both cost what the tank costs
  const innate = (forbidden: string[], disguise = false) => ({ key: 'ab.Stealth', type: 'stealth', config: { innateStealth: true, disguisesAsTeam: disguise, stealthForbiddenConditions: forbidden } });
  return {
    ...r,
    weapons: [...weapons, { ...tankGun, id: 'fx.FlakGun', targets: ['airborneVehicle'] }, { ...tankGun, id: 'fx.Designator', damage: { ...tankGun.damage, type: 'status', primary: 5000 } }, blast, remoteBlast],
    objects: [
      ...objects,
      { ...tank, id: 'fx.Flak', cost: { money: 800, buildTimeSec: 10, refund: 0 }, weaponSets: gunSet('fx.FlakGun') },
      { ...tank, id: 'fx.Bomb', weaponSets: gunSet('fx.Blast') }, // a suicide unit at the heavy tank's price: its one blast kills it
      { ...tank, id: 'fx.Remote', weaponSets: gunSet('fx.RemoteBlast') }, // a suicide blast thrown clear of its firer: the firer survives it
      { ...tank, id: 'fx.Marker', weaponSets: gunSet('fx.Designator') }, // a designator: a status shot changes no health, so it does no damage
      { ...tank, id: 'fx.Veil', components: [...(tank.components ?? []), innate(['moving'])] },
      { ...tank, id: 'fx.Glass', components: [...(tank.components ?? []), innate(['firingPrimary'])] },
      { ...tank, id: 'fx.Mask', components: [...(tank.components ?? []), innate([], true)] }, // a disguise an order starts: not innate in the engine's sense
      { ...ranger, id: 'fx.Spotter', cost: { money: 150, buildTimeSec: 5, refund: 0 }, weaponSets: [], components: [...(ranger.components ?? []), { key: 'detector', type: 'stealthDetector', config: detectorConfig }] },
      { ...patriot, id: 'fx.AaTower', weaponSets: gunSet('fx.FlakGun') },
      { ...ranger, id: 'fx.Jammer', cost: { money: 400, buildTimeSec: 5, refund: 0 }, weaponSets: [], components: [...(ranger.components ?? []), { key: 'aura', type: 'aura', config: { condition: 'jammed', radius: 200, side: 'enemy', affectKinds: ['structure'] } }] }, // an aura that works on the enemy's side
    ],
    commands: [...(r.commands ?? []), cmd('fx.CmdTrainFlak', 'unitBuild', 'fx.Flak'), cmd('fx.CmdTrainVeil', 'unitBuild', 'fx.Veil'), cmd('fx.CmdTrainSpotter', 'unitBuild', 'fx.Spotter'), cmd('fx.CmdTrainJammer', 'unitBuild', 'fx.Jammer'), cmd('fx.CmdBuildPatriot', 'dozerConstruct', 'fx.Patriot'), cmd('fx.CmdBuildAaTower', 'dozerConstruct', 'fx.AaTower')],
    commandSets: (r.commandSets ?? []).map((s) => {
      if (s.id === 'fx.WarFactorySet') return { ...s, slots: [...s.slots, { slot: 3, command: 'fx.CmdTrainFlak' }, { slot: 4, command: 'fx.CmdTrainVeil' }] };
      if (s.id === 'fx.BarracksSet') return { ...s, slots: [...s.slots, { slot: 3, command: 'fx.CmdTrainSpotter' }, { slot: 4, command: 'fx.CmdTrainJammer' }] };
      if (s.id === 'fx.DozerSet') return { ...s, slots: [...s.slots, { slot: 7, command: 'fx.CmdBuildPatriot' }, { slot: 8, command: 'fx.CmdBuildAaTower' }] };
      return s;
    }),
  } as Ruleset;
};

const plan = (over: Partial<SkirmishAiDef> = {}): SkirmishAiDef => withDoctrine(def({
  scripts: [always], sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] },
  // a wave (it carries a generic hook) of tanks: a budget of 2 x 1,200
  teams: [teamDef('Wave', { productionCondition: 'Always', genericHooks: ['Always'], units: [{ template: 'fx.HeavyTank', min: 1, max: 2 }] })], ...over,
}), ['composition']);

const make = (enemy: HarnessOptions['objects'], over: Partial<SkirmishAiDef> = {}, features = true) =>
  harness(features ? plan(over) : withDoctrine(plan(over), []), { players: players(9000), patch, passEvents: true, objects: [...BASE, ...(enemy ?? [])] });

const templatesOf = (h: ReturnType<typeof make>, proto = 0): string[] => h.ai.teams.lines(proto).map((l) => l.template).sort();

describe('composition: team lines by role', () => {
  it('enemy aircraft: the team gets its anti-air unit, and the AI trains it', () => {
    const h = make([['fx.Jet', 1, 300, 300], ['fx.Jet', 1, 320, 300], ['fx.Jet', 1, 340, 300]]);
    h.tick(2);
    expect(h.ai.doctrine.threat?.air).toBe(3000);
    expect(templatesOf(h)).toContain('fx.Flak');
    h.tick(120);
    expect(h.commandsOf('train').filter((c) => c.template === 'fx.Flak').length).toBeGreaterThan(0);
  });

  it('no aircraft: the same plan keeps its tank and builds no anti-air', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300], ['fx.HeavyTank', 1, 320, 300]]);
    h.tick(2);
    expect(h.ai.doctrine.threat?.air).toBe(0);
    expect(templatesOf(h)).not.toContain('fx.Flak');
    h.tick(120);
    expect(h.commandsOf('train').filter((c) => c.template === 'fx.Flak')).toEqual([]);
  });

  it('feature off: no pass runs, the plan lines stand, and the doctrine writes nothing', () => {
    const h = make([['fx.Jet', 1, 300, 300], ['fx.Jet', 1, 320, 300], ['fx.Jet', 1, 340, 300]], {}, false);
    h.tick(30);
    expect(h.ai.doctrine.threat).toBeNull();
    expect(templatesOf(h)).toEqual(['fx.HeavyTank']);
  });

  it('stealth evidence (damage from an attacker the AI cannot see): the wave gets a detector, and loses it when the evidence is old', () => {
    const h = make([['fx.Ranger', 1, 300, 300]]);
    h.tick(2);
    expect(templatesOf(h)).not.toContain('fx.Spotter');
    const spy = h.w.world.objects().find((o) => o.owner === 1 && o.template.id === 'fx.Ranger');
    const mine = h.w.world.objects().find((o) => o.owner === 2 && o.template.id === 'fx.Dozer');
    expect(spy !== undefined && mine !== undefined).toBe(true);
    setStatus(spy!.status as unknown as BitWords, 'stealthed');
    h.ctxEvents.push({ type: 'damaged', tick: h.world.tick, victim: mine!.id, source: spy!.id, amount: 5, damageType: 'smallArms' } as never);
    h.tick(1);
    expect(h.ai.doctrine.stealthTick).toBeGreaterThan(0);
    h.tick(20);
    const spotter = h.ai.teams.lines(0).find((l) => l.template === 'fx.Spotter');
    expect(spotter).toEqual({ template: 'fx.Spotter', min: 1, max: 1 });
    // two minutes without a new sign and the escort is dropped
    h.tick(4000);
    expect(templatesOf(h)).not.toContain('fx.Spotter');
  });

  it('a wave sent at a defended base takes a jammer (an aura on the enemy side); against an open field it does not (FI-6a-3)', () => {
    const defended = make([['fx.Patriot', 1, 300, 300], ['fx.Patriot', 1, 340, 300], ['fx.Patriot', 1, 380, 300], ['fx.Patriot', 1, 420, 300]]);
    defended.tick(2);
    expect(defended.ai.doctrine.threat!.defence).toBeGreaterThanOrEqual(1500);
    expect(defended.ai.teams.lines(0).find((l) => l.template === 'fx.Jammer')).toEqual({ template: 'fx.Jammer', min: 0, max: 1 });
    const open = make([['fx.HeavyTank', 1, 300, 300], ['fx.HeavyTank', 1, 320, 300]]);
    open.tick(2);
    expect(open.ai.doctrine.threat!.defence).toBe(0);
    expect(templatesOf(open)).not.toContain('fx.Jammer');
  });

  it('a hit from a visible attacker is not stealth evidence', () => {
    const h = make([['fx.Ranger', 1, 300, 300]]);
    h.tick(2);
    const seen = h.w.world.objects().find((o) => o.owner === 1 && o.template.id === 'fx.Ranger');
    const mine = h.w.world.objects().find((o) => o.owner === 2 && o.template.id === 'fx.Dozer');
    h.ctxEvents.push({ type: 'damaged', tick: h.world.tick, victim: mine!.id, source: seen!.id, amount: 5, damageType: 'smallArms' } as never);
    h.tick(20);
    expect(h.ai.doctrine.stealthTick).toBe(-1);
  });

  it('a plan without a wave hook gets the swap but no escort or support extras', () => {
    const h = make([['fx.Ranger', 1, 300, 300]], { teams: [teamDef('Guard', { productionCondition: 'Always', units: [{ template: 'fx.HeavyTank', min: 1, max: 2 }] })] });
    h.tick(2);
    h.ai.doctrine.stealthTick = h.world.tick;
    h.tick(20);
    expect(templatesOf(h)).not.toContain('fx.Spotter');
  });

  it('the threat picture is refreshed every few seconds, not every pass', () => {
    const h = make([['fx.Jet', 1, 300, 300]]);
    h.tick(2);
    const first = h.ai.doctrine.threat;
    h.tick(30);
    expect(h.ai.doctrine.threat).toBe(first);
    h.tick(THREAT_INTERVAL_TICKS);
    expect(h.ai.doctrine.threat).not.toBe(first);
  });
});

describe('composition: the team-side anti-air gate', () => {
  /**
   * The team's lines after one composition pass that reads a threat picture with `air` as the enemy's aircraft value. The rest of the picture is the real one (one enemy tank),
   * so the aircraft value is the only thing the gate can read. The plan has no anti-air line: a Flak can only come from the gate. The wave is four tanks, so its anti-air
   * share (at least a fifth of 4,800) is enough to buy a Flak (800): without the gate, a Flak would be bought with no aircraft in sight.
   */
  const linesWithAir = (air: number): string[] => {
    const wave = teamDef('Wave', { productionCondition: 'Always', genericHooks: ['Always'], units: [{ template: 'fx.HeavyTank', min: 1, max: 4 }] });
    const h = make([['fx.HeavyTank', 1, 300, 300]], { teams: [wave] });
    h.tick(2);
    h.ai.doctrine.threat = { ...h.ai.doctrine.threat!, air, tick: h.world.tick };
    h.tick(DOCTRINE_INTERVAL_TICKS); // a pass runs on the picture as set (a picture is kept for THREAT_INTERVAL_TICKS)
    return templatesOf(h);
  };

  it('fills the anti-air role at the threshold and above', () => {
    expect(linesWithAir(AIR_THRESHOLD)).toContain('fx.Flak');
    expect(linesWithAir(AIR_THRESHOLD * 3)).toContain('fx.Flak');
  });

  it('does not fill it just below the threshold', () => {
    expect(linesWithAir(AIR_THRESHOLD - 1)).not.toContain('fx.Flak');
  });

  it('does not fill it without enemy aircraft (the pass still composes the team: its lines are not empty)', () => {
    const lines = linesWithAir(0);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines).not.toContain('fx.Flak');
  });
});

describe('composition: the base defence', () => {
  it('enemy aircraft: the next defence is the anti-air structure; with none it is the ground one', () => {
    const air = make([['fx.Jet', 1, 300, 300], ['fx.Jet', 1, 320, 300]]);
    air.tick(3);
    expect(air.ai.doctrine.defenceChoice('fx.Patriot')).toBe('fx.AaTower');
    const ground = make([['fx.HeavyTank', 1, 300, 300]]);
    ground.tick(3);
    expect(ground.ai.doctrine.defenceChoice('fx.Patriot')).toBe('fx.Patriot');
  });

  it('stealth in play and no detector structure owned: a static detector is wanted when the roster has one, else the plan default stands', () => {
    const h = make([['fx.Ranger', 1, 300, 300]]);
    h.tick(3);
    h.ai.doctrine.stealthTick = h.world.tick;
    expect(h.ai.doctrine.defenceChoice('fx.Patriot')).toBe('fx.Patriot'); // the fixture's detector is a unit, not a structure
  });

  it('feature off: the plan default, untouched', () => {
    const h = make([['fx.Jet', 1, 300, 300]], {}, false);
    h.tick(3);
    expect(h.ai.doctrine.defenceChoice('fx.Patriot')).toBe('fx.Patriot');
  });
});

describe('composition: what a shot does', () => {
  it('a status shot (a designator) does no damage, so a unit with only one has no offence and is no candidate', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300]]);
    h.tick(2);
    const marker = { tpl: h.ai.tpl('fx.Marker')!, cap: capabilityOf(h.ai.tpl('fx.Marker')!, h.ai.w.content) };
    expect(marker.cap.weapons[0]?.damage).toBe(0);
    expect(scoreOf(h.ai, marker, h.ai.doctrine.threat!, null)).toBe(0);
  });
});

describe('composition: innate stealth', () => {
  /** The candidate the doctrine scores: a template with its capability, as `producibleUnits` gives it. */
  const candOf = (h: ReturnType<typeof make>, id: string) => {
    const tpl = h.ai.tpl(id) as NonNullable<ReturnType<typeof h.ai.tpl>>;
    return { tpl, cap: capabilityOf(tpl, h.ai.w.content) };
  };

  it('an innate stealth unit outranks an equal one when the enemy fields no detector, and not when it fields one', () => {
    const bare = make([['fx.HeavyTank', 1, 300, 300]]);
    bare.tick(2);
    const pic = bare.ai.doctrine.threat!;
    expect(pic.detectors).toBe(0);
    expect(scoreOf(bare.ai, candOf(bare, 'fx.Veil'), pic, null)).toBeGreaterThan(scoreOf(bare.ai, candOf(bare, 'fx.HeavyTank'), pic, null));

    const spotted = make([['fx.HeavyTank', 1, 300, 300], ['fx.Spotter', 1, 320, 300]]);
    spotted.tick(2);
    const seen = spotted.ai.doctrine.threat!;
    expect(seen.detectors).toBe(1);
    expect(scoreOf(spotted.ai, candOf(spotted, 'fx.Veil'), seen, null)).toBe(scoreOf(spotted.ai, candOf(spotted, 'fx.HeavyTank'), seen, null));
  });

  it('a stealth that a shot breaks, or a disguise an order starts, is not counted: it scores as the plain unit does with no detector', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300]]);
    h.tick(2);
    const pic = h.ai.doctrine.threat!;
    expect(capabilityOf(h.ai.tpl('fx.Veil')!, h.ai.w.content).fightStealth).toBe(true);
    for (const id of ['fx.Glass', 'fx.Mask']) {
      expect(capabilityOf(h.ai.tpl(id)!, h.ai.w.content).fightStealth).toBe(false);
      expect(scoreOf(h.ai, candOf(h, id), pic, null)).toBe(scoreOf(h.ai, candOf(h, 'fx.HeavyTank'), pic, null));
    }
  });

  it('no detector: the wave is filled with the stealth unit (it sorts after the plain one, so only the score can pick it)', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300]]);
    h.tick(2);
    expect(templatesOf(h)).toContain('fx.Veil');
  });
});

describe('composition: one-shot units', () => {
  /** The candidate the doctrine scores: a template with its capability, as `producibleUnits` gives it. */
  const candOf = (h: ReturnType<typeof make>, id: string) => {
    const tpl = h.ai.tpl(id) as NonNullable<ReturnType<typeof h.ai.tpl>>;
    return { tpl, cap: capabilityOf(tpl, h.ai.w.content) };
  };
  /** Damage per tick of the first weapon: the raw rate the old score used as if the unit kept firing. */
  const rawPerTick = (h: ReturnType<typeof make>, id: string): number => {
    const w = capabilityOf(h.ai.tpl(id)!, h.ai.w.content).weapons[0]!;
    return w.damage / w.shotTicks;
  };

  it('a one-shot unit does not outrank an equal-cost sustained one on raw damage per second', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300]]);
    h.tick(2);
    const pic = h.ai.doctrine.threat!;
    expect(candOf(h, 'fx.Bomb').cap.cost).toBe(candOf(h, 'fx.HeavyTank').cap.cost);
    expect(rawPerTick(h, 'fx.Bomb')).toBeGreaterThan(rawPerTick(h, 'fx.HeavyTank'));
    expect(scoreOf(h.ai, candOf(h, 'fx.Bomb'), pic, null)).toBeLessThan(scoreOf(h.ai, candOf(h, 'fx.HeavyTank'), pic, null));
  });

  it('only a suicide blast that reaches its firer spends the unit: a blast thrown clear of the firer does not', () => {
    const h = make([['fx.HeavyTank', 1, 300, 300]]);
    h.tick(2);
    expect(capabilityOf(h.ai.tpl('fx.Bomb')!, h.ai.w.content).spends).toBe(true);
    expect(capabilityOf(h.ai.tpl('fx.Remote')!, h.ai.w.content).spends).toBe(false);
    expect(capabilityOf(h.ai.tpl('fx.HeavyTank')!, h.ai.w.content).spends).toBe(false);
  });
});

describe('composition: types', () => {
  it('the helper ruleset is the fixture ruleset (a guard against the patch silently changing nothing)', () => {
    const h = make([]);
    expect(h.ai.tpl('fx.Flak')?.cost.money).toBe(800);
    expect(h.ai.tpl('fx.Spotter')?.components.some((c) => c.type === 'stealthDetector')).toBe(true);
  });
});

export type { RulesetInput };
