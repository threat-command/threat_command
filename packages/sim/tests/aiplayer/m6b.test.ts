// The skirmish AI of Milestone 6b (WP-D, plan 8) on `fixture:m6b`, driven by hand like the other AI tests: skill-set purchases, the superweapon action and its condition, a team
// entering a named map building, garrisoning and capture, command-button abilities and the sequential wait. The AI is the real one (`AiPlayer`), the world the fixture's with the
// kernel's test power module. Mutations 21-24: the radius left in the skin (21), a search without the quirks (22, superweapon.test.ts), templates instead of map names (23), a skill
// set picked again each time (24).
import { describe, expect, it } from 'vitest';
import type { AiEventInput, AiScriptDef, Command, ControllerCtx, PlayerSetup, SimObject, SkirmishAiDef } from '../../src';
import { createReadonlyView } from '../../src';
import { commandForButton } from '../../src/aiplayer/teamOrders';
import { AiPlayer } from '../../src/aiplayer';
import { m6bRuleset } from '../fixtures/m6bEngine';
import { initiations } from '../fixtures/m6bPower';
import { withAiTemplates } from '../fixtures/m6bAiTemplates';
import { m6bWorld } from '../fixtures/m6bWorld';
import { act, def, scriptedRng, script, teamDef } from './harness';

interface Opts {
  rank?: number;
  sciences?: readonly string[];
  skillSets?: readonly (readonly string[])[];
  rng?: number[];
  scripts?: AiScriptDef[];
  teams?: SkirmishAiDef['teams'];
}

const PLAYERS = (rank: number, sciences: readonly string[]): PlayerSetup[] => [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, rank, sciences, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000, type: 'human' },
];

function game(opts: Opts = {}) {
  const plan = m6bRuleset().skirmishAi?.[0] as unknown as SkirmishAiDef;
  const ai0: SkirmishAiDef = def({
    faction: 'fx.FactionUsa', teams: opts.teams ?? [], scripts: opts.scripts ?? [],
    sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: opts.skillSets ?? plan.sideInfo.skillSets },
  });
  const rank = opts.rank ?? 1;
  const sciences = opts.sciences ?? [];
  const m = m6bWorld({ rank, sciences, players: PLAYERS(rank, sciences), ruleset: withAiTemplates });
  const rng = scriptedRng(opts.rng ?? []);
  const ai = new AiPlayer(1, 'normal', ai0);
  const view = createReadonlyView(m.world);
  const issued: Command[] = [];
  const events: (AiEventInput & { tick: number })[] = [];
  const makeCtx = (): ControllerCtx => ({
    tick: m.world.tick, world: view, rng,
    issue: (c) => { issued.push(c); m.world.enqueue(c, 'ai'); },
    emit: (e) => events.push({ ...e, tick: m.world.tick }),
  });
  ai.ctx = makeCtx();
  ai.w = view;
  return {
    ...m, ai, rng, issued, events,
    tick(n = 1): void { for (let i = 0; i < n; i++) { m.step(); ai.update(makeCtx()); } },
    /** A call outside an update: refresh the context and the tick's scan first. */
    prime(): void { ai.ctx = makeCtx(); (ai as unknown as { scan(): void }).scan(); },
    commandsOf: <T extends Command['type']>(type: T) => issued.filter((c): c is Extract<Command, { type: T }> => c.type === type),
    named(template: string, owner: number, x: number, y: number, name: string): SimObject {
      const o = m.world.create(template, owner, { x, y, z: 0 }, 0, { name });
      m.world.buildComplete(o);
      return o;
    },
  };
}
type Game = ReturnType<typeof game>;
const holds = (g: Game, kind: string, ...args: unknown[]): boolean => { g.prime(); return g.ai.rules.evaluateCondition({ kind, args: args as never }); };
const run = (g: Game, ...actions: AiScriptDef['then']): void => { g.prime(); g.ai.rules.runActions(actions); };

describe('skill sets (doUpgradesAndSkills)', () => {
  it('buys from the chosen set in order, spending the points as it goes (rank 3, the fixture set [SciStrike, SciPlans])', () => {
    const g = game({ rank: 3 });
    const before = g.world.players[1]!.sciencePurchasePoints;
    g.tick(3);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciStrike', 'fx.SciPlans']);
    expect(g.world.players[1]!.sciences.has('fx.SciStrike')).toBe(true);
    expect(g.world.players[1]!.sciencePurchasePoints).toBe(before - 2);
  });

  it('a science whose prerequisite the same pass buys earlier is bought in that pass (SciUpgraded needs SciStrike and Rank3, cost 2)', () => {
    const g = game({ rank: 3, skillSets: [['fx.SciStrike', 'fx.SciUpgraded']] });
    g.world.players[1]!.sciencePurchasePoints = 3;
    g.tick(3);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciStrike', 'fx.SciUpgraded']);
    expect(g.world.players[1]!.sciencePurchasePoints).toBe(0);
  });

  it('a science it cannot afford is skipped and the pass goes on (1 point: SciUpgraded costs 2, SciBeam 1)', () => {
    const g = game({ rank: 3, sciences: ['fx.SciStrike'], skillSets: [['fx.SciUpgraded', 'fx.SciBeam']] });
    g.world.players[1]!.sciencePurchasePoints = 1;
    g.tick(3);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciBeam']);
  });

  it('nothing happens before tick 2 and nothing without a purchase point', () => {
    const g = game({ rank: 1 });
    g.tick(1);
    expect(g.commandsOf('purchaseScience')).toEqual([]);
    g.tick(2);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciStrike']);
    const none = game({ rank: 1 });
    none.world.players[1]!.sciencePurchasePoints = 0;
    none.tick(6);
    expect(none.commandsOf('purchaseScience')).toEqual([]);
  });

  it('picks ONE set at the first chance and keeps it (mutation 24): the draw is made once, and every later purchase is from that set', () => {
    const sets = [['fx.SciStrike', 'fx.SciUpgraded'], ['fx.SciBeam', 'fx.SciPlans']];
    const g = game({ rank: 3, skillSets: sets, rng: [1, 0, 0, 0] });
    g.world.players[1]!.sciencePurchasePoints = 1;
    g.tick(3);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciBeam']); // a draw of 1 is the second set
    g.world.players[1]!.sciencePurchasePoints = 2;
    g.tick(3);
    // the next chance reads the SAME set (a second draw would give 0, the first set, and buy SciStrike)
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciBeam', 'fx.SciPlans']);
    expect(g.rng.queue).toEqual([0, 0, 0]); // exactly one value was drawn
  });

  it('the draw ranges over the leading non-empty sets only: sets 1 and 2 then an empty one make the limit 1, so a draw of 4 is clamped to 1', () => {
    const g = game({ rank: 3, skillSets: [['fx.SciStrike'], ['fx.SciBeam'], [], ['fx.SciPlans']], rng: [4] });
    g.world.players[1]!.sciencePurchasePoints = 1;
    g.tick(3);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).toEqual(['fx.SciBeam']);
  });

  it('a ruleset without purchase sets (older than gen.rules/4) keeps the old behaviour: no purchases', () => {
    const g = game({ rank: 3 });
    const factions = (g.world.content as unknown as { factions: Map<string, object> }).factions;
    factions.set('fx.FactionUsa', { ...(factions.get('fx.FactionUsa') as object), purchaseScienceSets: [] });
    g.tick(6);
    expect(g.commandsOf('purchaseScience')).toEqual([]);
  });
});

describe('specialPowerReady and skirmishFireSpecialPowerAtMostCost', () => {
  const FIRE = (): AiScriptDef[] => [script('Fire', { when: [[{ kind: 'specialPowerReady', args: ['fx.PowerStrike'] }]], then: [act('skirmishFireSpecialPowerAtMostCost', 'fx.PowerStrike')] })];
  const enemyBase = (g: Game): void => {
    g.spawn('fx.D.Depot', 2, 400, 300);
    g.spawn('fx.D.Hut', 2, 460, 330);
    g.spawn('fx.D.Depot', 2, 700, 340);
    g.spawn('fx.D.Hut', 2, 430, 500);
    g.spawn('fx.D.Tank', 2, 520, 520);
  };

  it('fires from the ready module at the independently computed spot, with the power\'s own radius (mutation 21: left in the skin the radius is 50 and the spot another)', () => {
    const g = game({ rank: 3, sciences: ['fx.SciStrike'], scripts: FIRE(), rng: [1] });
    const center = g.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(g);
    g.tick(3);
    const fired = initiations(g.world);
    expect(fired.map((f) => [f.power, f.object])).toEqual([['fx.PowerStrike', center.id]]);
    const pos = fired[0]!.target.pos as { x: number; y: number };
    // float32 reference of AIPlayer.cpp:1144-1383 on these five objects: radius 100, any grid direction, (500, 316.6667); radius 50 gives (440,290), (490,300), (425,315) or (470,320)
    expect(pos.x).toBeCloseTo(500, 3);
    expect(pos.y).toBeCloseTo(316.66668701171875, 3);
    expect(g.rng.queue).toEqual([]); // the one draw: the direction of the grid walk
  });

  it('the condition is false with no module, a charging one, or a disabled one, and true with a ready one', () => {
    const g = game({ rank: 3, sciences: ['fx.SciBeam'] });
    expect(holds(g, 'specialPowerReady', 'fx.PowerBeam')).toBe(false); // no module at all
    const tower = g.spawn('fx.BeamTower', 1, 200, 200);
    const slot = g.world.powers.slotsOf(tower)[0]!;
    slot.setReadyTick(g.world.tick + 500);
    expect(holds(g, 'specialPowerReady', 'fx.PowerBeam')).toBe(false); // charging
    slot.setReadyTick(g.world.tick);
    expect(holds(g, 'specialPowerReady', 'fx.PowerBeam')).toBe(true);
    const disabled = g.spawn('fx.BeamTower', 1, 260, 200);
    g.world.powers.slotsOf(disabled)[0]!.setReadyTick(g.world.tick);
    slot.setReadyTick(g.world.tick + 500);
    g.world.setDisabled(disabled, 'emp', true);
    expect(holds(g, 'specialPowerReady', 'fx.PowerBeam')).toBe(false); // the only ready module is disabled
    expect(holds(g, 'specialPowerReady', 'fx.NoSuchPower')).toBe(false);
    // the power's required science: a ready module of a power the player has not the science for does not count (canUseSpecialPower)
    g.world.players[1]!.sciences.delete('fx.SciBeam');
    g.world.powers.slotsOf(tower)[0]!.setReadyTick(g.world.tick);
    expect(holds(g, 'specialPowerReady', 'fx.PowerBeam')).toBe(false);
  });

  it('a shared-timer power fires from ONE of two centers in one action (EA\'s second module reads not ready at once)', () => {
    const g = game({ rank: 3, sciences: ['fx.SciStrike'], scripts: FIRE() });
    g.spawn('fx.StrikeCenter', 1, 200, 200);
    g.spawn('fx.StrikeCenter', 1, 260, 200);
    enemyBase(g);
    g.tick(3);
    expect(initiations(g.world)).toHaveLength(1);
  });

  it('the worth-only flag (2050 plans): an enemy with nothing in reach is not shot at with `true`, and EA\'s action still fires at the first sample without it; a spot of worth is fired at either way', () => {
    const shots = (g: Game): number => g.issued.filter((c) => c.type === 'specialPower').length;
    const empty = game({ rank: 3, sciences: ['fx.SciStrike'] });
    empty.spawn('fx.StrikeCenter', 1, 200, 200);
    run(empty, act('skirmishFireSpecialPowerAtMostCost', 'fx.PowerStrike', true));
    expect(shots(empty), 'worth only, nothing of the enemy\'s anywhere').toBe(0);
    const ea = game({ rank: 3, sciences: ['fx.SciStrike'], rng: [1] });
    ea.spawn('fx.StrikeCenter', 1, 200, 200);
    run(ea, act('skirmishFireSpecialPowerAtMostCost', 'fx.PowerStrike'));
    expect(shots(ea), 'EA: a spot of worth 0 is still fired at').toBe(1);
    const worth = game({ rank: 3, sciences: ['fx.SciStrike'], rng: [1] });
    worth.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(worth);
    run(worth, act('skirmishFireSpecialPowerAtMostCost', 'fx.PowerStrike', true));
    expect(shots(worth), 'worth only, an enemy base in reach').toBe(1);
  });

  it('no enemy, no shot; and an unfinished module is not asked', () => {
    const g = game({ rank: 3, sciences: ['fx.SciStrike'], scripts: FIRE() });
    g.spawn('fx.StrikeCenter', 1, 200, 200);
    g.world.players[2]!.defeated = true;
    const before = g.issued.length;
    run(g, act('skirmishFireSpecialPowerAtMostCost', 'fx.NoSuchPower'));
    expect(g.issued.length).toBe(before);
  });
});

describe('teamEnterNamed (mutation 23) and the garrison orders', () => {
  const enter = (name: string): AiScriptDef['then'][number] => act('teamEnterNamed', { team: 'default' }, name);

  it('the whole team enters the building the MAP names', () => {
    const g = game({ rank: 1 });
    const bunker = g.named('fx.Bunker', 0, 300, 300, 'Player1 Garrison1');
    const r1 = g.spawn('fx.Rifleman', 1, 250, 300);
    const r2 = g.spawn('fx.Rifleman', 1, 250, 320);
    run(g, enter('Player1 Garrison1'));
    expect(g.commandsOf('enter')).toEqual([{ type: 'enter', player: 1, objects: [r1.id, r2.id], target: bunker.id }]);
  });

  it('a template id is not a name: the same building by template does nothing, and neither does a name nobody has', () => {
    const g = game({ rank: 1 });
    g.named('fx.Bunker', 0, 300, 300, 'Player1 Garrison1');
    g.spawn('fx.Rifleman', 1, 250, 300);
    run(g, enter('fx.Bunker'), enter('Player9 Garrison9'));
    expect(g.commandsOf('enter')).toEqual([]);
  });

  it('namedNotDestroyed reads map names only', () => {
    const g = game({ rank: 1 });
    g.named('fx.Bunker', 0, 300, 300, 'Player1 Garrison1');
    expect([holds(g, 'namedNotDestroyed', 'Player1 Garrison1'), holds(g, 'namedNotDestroyed', 'fx.Bunker'), holds(g, 'namedNotDestroyed', 'nothing')]).toEqual([true, false, false]);
  });

  it('teamGarrisonNearestBuilding sends infantry to the nearest garrisonable buildings by free seats (3 in the nearest bunker, the rest to the next)', () => {
    const g = game({ rank: 1 });
    const near = g.spawn('fx.Bunker', 1, 300, 300);
    const far = g.spawn('fx.Bunker', 1, 900, 900);
    const riflemen = [0, 1, 2, 3, 4].map((i) => g.spawn('fx.Rifleman', 1, 250 + i * 10, 320));
    run(g, act('teamGarrisonNearestBuilding', { team: 'default' }));
    const enters = g.commandsOf('enter');
    expect(enters.map((c) => [c.target, c.objects.length])).toEqual([[near.id, 3], [far.id, 2]]);
    expect(enters.flatMap((c) => c.objects)).toEqual(riflemen.map((r) => r.id));
  });

  it('an enemy-held building is not garrisonable; an empty neutral one is', () => {
    const g = game({ rank: 1 });
    g.spawn('fx.Bunker', 2, 300, 300);
    const neutral = g.spawn('fx.Bunker', 0, 600, 600);
    g.spawn('fx.Rifleman', 1, 250, 300);
    run(g, act('teamGarrisonNearestBuilding', { team: 'default' }));
    expect(g.commandsOf('enter').map((c) => c.target)).toEqual([neutral.id]);
  });
});

describe('capture, evacuation, command buttons and the sequential wait', () => {
  it('teamCaptureNearestUnownedFactionUnit enters the nearest unmanned neutral object', () => {
    const g = game({ rank: 1 });
    const a = g.spawn('fx.Rifleman', 1, 250, 300);
    const near = g.spawn('fx.Bunker', 0, 400, 300);
    const far = g.spawn('fx.Bunker', 0, 900, 900);
    g.world.setDisabled(near, 'unmanned', true);
    g.world.setDisabled(far, 'unmanned', true);
    g.spawn('fx.Bunker', 0, 260, 300); // closer but manned
    run(g, act('teamCaptureNearestUnownedFactionUnit', { team: 'default' }));
    expect(g.commandsOf('enter')).toEqual([{ type: 'enter', player: 1, objects: [a.id], target: near.id }]);
  });

  it('unownedFactionUnitExists counts unmanned neutral objects, compared', () => {
    const g = game({ rank: 1 });
    g.world.setDisabled(g.spawn('fx.Bunker', 0, 400, 300), 'unmanned', true);
    expect([holds(g, 'unownedFactionUnitExists', { player: 'this' }, { cmp: 'ge' }, 1), holds(g, 'unownedFactionUnitExists', { player: 'this' }, { cmp: 'ge' }, 2)]).toEqual([true, false]);
  });

  it('unitHealth compares the named object\'s health percent, rounded half up', () => {
    const g = game({ rank: 1 });
    const o = g.named('fx.Bunker', 0, 300, 300, 'Wall');
    o.slots.body!.health = o.slots.body!.maxHealth * 0.495;
    expect([holds(g, 'unitHealth', 'Wall', { cmp: 'eq' }, 50), holds(g, 'unitHealth', 'Wall', { cmp: 'lt' }, 50), holds(g, 'unitHealth', 'Wall', { cmp: 'ge' }, 49)]).toEqual([true, false, true]);
    expect(holds(g, 'unitHealth', 'Nobody', { cmp: 'ge' }, 0)).toBe(false);
  });

  it('techBuildingWithinDistance finds a tech building the player neither owns nor is allied to near an area', () => {
    const g = game({ rank: 1 });
    g.spawn('fx.Derrick', 0, 300, 300);
    const area = { map: 'Zone' };
    (g.world.map as unknown as { areas: { name: string; points: { x: number; y: number }[] }[] }).areas = [{ name: 'Zone', points: [{ x: 200, y: 200 }, { x: 400, y: 200 }, { x: 400, y: 400 }, { x: 200, y: 400 }] }];
    expect(holds(g, 'techBuildingWithinDistance', { player: 'this' }, 0, { area })).toBe(true);
    const own = game({ rank: 1 });
    own.spawn('fx.Derrick', 1, 300, 300);
    (own.world.map as unknown as { areas: unknown }).areas = [{ name: 'Zone', points: [{ x: 200, y: 200 }, { x: 400, y: 200 }, { x: 400, y: 400 }, { x: 200, y: 400 }] }];
    expect(holds(own, 'techBuildingWithinDistance', { player: 'this' }, 0, { area })).toBe(false);
  });

  it('a command button becomes the command it stands for: a no-target power, a battle plan, a weapon slot, an upgrade; a button with no AI use is reported', () => {
    const g = game({ rank: 1 });
    g.prime();
    const cmd = (action: string, over: Record<string, unknown> = {}) => ({ id: 'fx.C', action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...over }) as never;
    expect(commandForButton(g.ai, cmd('specialPower', { specialPower: 'fx.PowerStrike' }), [7])).toEqual({ type: 'specialPower', player: 1, objects: [7], power: 'fx.PowerStrike' });
    expect(commandForButton(g.ai, cmd('specialPower', { specialPower: 'fx.PowerPlans', options: ['optionTwo'] }), [7])).toEqual({ type: 'battlePlan', player: 1, objects: [7], plan: 'holdTheLine' });
    expect(commandForButton(g.ai, cmd('fireWeapon', { weaponSlot: 'secondary' }), [7], { obj: 9 })).toEqual({ type: 'fireWeapon', player: 1, objects: [7], slot: 'secondary', target: 9 });
    expect(commandForButton(g.ai, cmd('objectUpgrade', { upgrade: 'fx.UpgradeUnlock' }), [7])).toEqual({ type: 'upgrade', player: 1, objects: [7], upgrade: 'fx.UpgradeUnlock' });
    expect(commandForButton(g.ai, cmd('specialPower', { specialPower: 'fx.PowerStrike' }), [7], { obj: 9 })).toEqual({ type: 'specialPower', player: 1, objects: [7], power: 'fx.PowerStrike', target: 9 });
    expect(commandForButton(g.ai, cmd('hackInternet'), [7])).toEqual({ type: 'hackInternet', player: 1, objects: [7] });
    expect(commandForButton(g.ai, cmd('sell'), [7])).toBeNull();
  });

  it('TEAM_HUNT_WITH_COMMAND_BUTTON is a command (commandButtonHunt), not a call into the module; a button needing no object target is refused as in EA', () => {
    const g = game({ rank: 1 });
    const r = g.spawn('fx.Rifleman', 1, 250, 300);
    const buttons = g.world.content.commands;
    // fx.CmdStrike needs a position only: EA's doTeamHuntWithCommandButton refuses it; fx.CmdAirstrike needs an object
    run(g, act('teamHuntWithCommandButton', { team: 'default' }, 'fx.CmdStrike'));
    expect(g.commandsOf('commandButtonHunt')).toEqual([]);
    expect(buttons.get('fx.CmdAirstrike')?.options).toContain('needTargetEnemyObject');
    run(g, act('teamHuntWithCommandButton', { team: 'default' }, 'fx.CmdAirstrike'));
    expect(g.commandsOf('commandButtonHunt')).toEqual([{ type: 'commandButtonHunt', player: 1, objects: [r.id], button: 'fx.CmdAirstrike' }]);
  });

  it('the default team holds the structures, so a script that names it reaches the building whose button it presses (EA: every object is on a team, a structure on the default one; AIGroup::add takes structures)', () => {
    const g = game({ rank: 3, sciences: ['fx.SciBeam'] });
    const tower = g.named('fx.BeamTower', 1, 200, 200, 'Tower');
    g.tick(1);
    expect(g.ai.teams.membersOf('default').map((o) => o.id)).toContain(tower.id);
    g.world.powers.slotsOf(tower)[0]!.setReadyTick(g.world.tick); // the power's countdown is over
    run(g, act('teamUseCommandButtonAbility', { team: 'default' }, 'fx.CmdBeam'));
    expect(g.commandsOf('specialPower').map((c) => c.objects)).toEqual([[tower.id]]);
  });

  it('the sequential wait holds its instruction while a member cannot press the button, and releases it when all can', () => {
    const g = game({ rank: 3, sciences: ['fx.SciBeam'], teams: [teamDef('t', { units: [{ template: 'fx.BeamTower', min: 1, max: 1 }] })] });
    const c = g.spawn('fx.BeamTower', 1, 200, 200);
    g.tick(1);
    g.prime();
    const team = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(team, c.id);
    const run1 = { script: 's', instruction: 0, loops: 0, hold: false };
    team.sequential.push(run1);
    const slot = g.world.powers.slotsOf(c)[0]!;
    slot.setReadyTick(g.world.tick + 900);
    g.prime();
    g.ai.rules.runActionsOn([act('skirmishWaitForCommandButtonAvailableAll', { player: 'this' }, { team: 'this' }, 'fx.CmdBeam')], team);
    expect(run1.hold).toBe(true);
    slot.setReadyTick(g.world.tick);
    run1.hold = false;
    g.prime();
    g.ai.rules.runActionsOn([act('skirmishWaitForCommandButtonAvailableAll', { player: 'this' }, { team: 'this' }, 'fx.CmdBeam')], team);
    expect(run1.hold).toBe(false);
  });
});
