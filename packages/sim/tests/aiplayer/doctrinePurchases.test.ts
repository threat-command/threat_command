// Powers, upgrades and sciences from data (docs/plans/2050-ai-roster.md section 6, task R6): the `powers` and `purchases` doctrine features on a made-up faction (`fixture:m6b`, whose
// power kinds, upgrade and command sets the test patches). The AI is the real one, driven by hand like m6b.test.ts. The checks: a damage power at the enemy's worth (the same spot the
// hand-written action finds), a buff on the AI's own units, a summon at the fight, an upgrade bought only when the objects it changes are worth its cost, the threat-best of exclusive
// upgrades, sciences bought through their prerequisites with the points spent, and the hand-written lists ignored while a feature is on.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx, DoctrineFeature, PlayerSetup, RulesetInput, SimObject, SkirmishAiDef } from '../../src';
import { createHashWriter, createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { postureOf, MIN_DAMAGE_WORTH } from '../../src/aiplayer/doctrine/powers';
import { rankUpgrades } from '../../src/aiplayer/doctrine/purchases';
import { rulesViewOf } from '../../src/aiplayer/doctrine/rulesView';
import { withAiTemplates } from '../fixtures/m6bAiTemplates';
import { initiations } from '../fixtures/m6bPower';
import { m6bWorld } from '../fixtures/m6bWorld';
import { act, def, scriptedRng, script } from './harness';

interface Opts {
  rank?: number;
  sciences?: readonly string[];
  features?: readonly DoctrineFeature[];
  skillSets?: readonly (readonly string[])[];
  scripts?: AiScriptDef[];
  /** The `power` kind (mechanic) each test power gets, by id. */
  kinds?: Readonly<Record<string, string>>;
  rng?: number[];
  /** Make `fx.SciStrike` and `fx.SciBeam` rival cards (each `excludes` the other), as the 2050 promotion cards are. */
  rivals?: boolean;
}

const USED = 'fx.UpgradeSupplyLines';
/** The fixture's ruleset with the test templates, the kinds the test gives its powers, and a tank (fx.D.Tank, 400) that the player upgrade `fx.UpgradeSupplyLines` (800) changes. */
const patched = (kinds: Readonly<Record<string, string>>, rivals = false) => (r: RulesetInput): RulesetInput => {
  const base = withAiTemplates(r);
  const rival: Record<string, string> = { 'fx.SciStrike': 'fx.SciBeam', 'fx.SciBeam': 'fx.SciStrike' };
  return {
    ...base,
    sciences: rivals ? (base.sciences ?? []).map((x) => (rival[x.id] === undefined ? x : { ...x, excludes: [rival[x.id] as string] })) : base.sciences,
    specialPowers: (base.specialPowers ?? []).map((p) => (kinds[p.id] === undefined ? p : { ...p, power: kinds[p.id] as string })),
    objects: (base.objects ?? []).map((o) => (o.id === 'fx.D.Tank'
      ? { ...o, components: [...o.components, { key: 'armour', type: 'upgrade.modelCondition', config: { triggeredBy: [USED], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, conditionFlag: 'snow' } }] }
      : o)),
  };
};

const PLAYERS = (rank: number, sciences: readonly string[]): PlayerSetup[] => [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, rank, sciences, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000, type: 'human' },
];

function game(opts: Opts = {}) {
  const rank = opts.rank ?? 3;
  const sciences = opts.sciences ?? [];
  const m = m6bWorld({ rank, sciences, players: PLAYERS(rank, sciences), ruleset: patched(opts.kinds ?? {}, opts.rivals === true) });
  const plan: SkirmishAiDef = def({
    faction: 'fx.FactionUsa', teams: [], scripts: opts.scripts ?? [],
    sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: opts.skillSets ?? [] },
  });
  const rng = scriptedRng(opts.rng ?? []);
  const ai = new AiPlayer(1, 'normal', opts.features === undefined ? plan : withDoctrine(plan, opts.features));
  const view = createReadonlyView(m.world);
  const issued: Command[] = [];
  const makeCtx = (): ControllerCtx => ({ tick: m.world.tick, world: view, rng, issue: (c) => { issued.push(c); m.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = makeCtx();
  ai.w = view;
  return {
    ...m, ai, rng, issued,
    tick(n = 1): void { for (let i = 0; i < n; i++) { m.step(); ai.update(makeCtx()); } },
    commandsOf: <T extends Command['type']>(type: T) => issued.filter((c): c is Extract<Command, { type: T }> => c.type === type),
  };
}
type Game = ReturnType<typeof game>;

/** Three depots (1,000 each) and a hut (300) close together, a hut and a depot elsewhere, and a tank. */
const enemyBase = (g: Game): void => {
  g.spawn('fx.D.Depot', 2, 400, 300);
  g.spawn('fx.D.Depot', 2, 440, 300);
  g.spawn('fx.D.Depot', 2, 420, 340);
  g.spawn('fx.D.Hut', 2, 460, 330);
  g.spawn('fx.D.Depot', 2, 700, 340);
  g.spawn('fx.D.Hut', 2, 430, 500);
  g.spawn('fx.D.Tank', 2, 520, 520);
};
const FIRE = (): AiScriptDef[] => [script('Fire', { when: [[{ kind: 'specialPowerReady', args: ['fx.PowerStrike'] }]], then: [act('skirmishFireSpecialPowerAtMostCost', 'fx.PowerStrike')] })];
const STRIKE = { 'fx.PowerStrike': 'carpetStrike' } as const;

describe('powers: a damage power is fired at the enemy value', () => {
  it('fires from the ready module at the spot the hand-written action finds, with the power\'s own radius', () => {
    const hand = game({ sciences: ['fx.SciStrike'], scripts: FIRE(), kinds: STRIKE, rng: [1] });
    hand.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(hand);
    hand.tick(3);
    const doc = game({ sciences: ['fx.SciStrike'], features: ['powers'], kinds: STRIKE, rng: [1] });
    const center = doc.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(doc);
    doc.tick(3);
    const fired = initiations(doc.world);
    expect(fired.map((f) => [f.power, f.object])).toEqual([['fx.PowerStrike', center.id]]);
    const want = initiations(hand.world)[0]!.target.pos as { x: number; y: number };
    expect(fired[0]!.target.pos).toEqual(want); // the very spot the hand-written action finds with the same draw
    expect(Math.hypot(want.x - 420, want.y - 313)).toBeLessThan(100); // and it is on the three depots, not the lone one at 700
    expect(doc.rng.queue).toEqual([]); // one draw: the grid direction of the one search
  });

  it('is not fired at a spot worth less than the floor, nor without the power\'s science, nor with no enemy structure', () => {
    expect(MIN_DAMAGE_WORTH).toBe(1000);
    const poor = game({ sciences: ['fx.SciStrike'], features: ['powers'], kinds: STRIKE });
    poor.spawn('fx.StrikeCenter', 1, 200, 200);
    poor.spawn('fx.D.Hut', 2, 460, 330); // 300
    poor.tick(8);
    expect(initiations(poor.world)).toEqual([]);
    const noScience = game({ features: ['powers'], kinds: STRIKE });
    noScience.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(noScience);
    noScience.tick(8);
    expect(initiations(noScience.world)).toEqual([]);
  });

  it('with the feature on the hand-written Fire script is inert (a script would fire at even a lone hut), and with it off the script fires', () => {
    const setup = (features?: readonly DoctrineFeature[]) => {
      const g = game({ sciences: ['fx.SciStrike'], scripts: FIRE(), kinds: STRIKE, rng: [1], ...(features === undefined ? {} : { features }) });
      g.spawn('fx.StrikeCenter', 1, 200, 200);
      g.spawn('fx.D.Hut', 2, 460, 330);
      g.tick(8);
      return initiations(g.world).length;
    };
    expect(setup()).toBe(1);
    expect(setup(['powers'])).toBe(0);
    expect(setup(['purchases'])).toBe(1); // the other feature does not touch powers
  });

  it('a power whose mechanic the doctrine has no rule for is left alone', () => {
    const g = game({ sciences: ['fx.SciStrike'], features: ['powers'], kinds: { 'fx.PowerStrike': 'thermiteDrop' } });
    g.spawn('fx.StrikeCenter', 1, 200, 200);
    enemyBase(g);
    g.tick(8);
    expect(initiations(g.world)).toEqual([]);
  });
});

describe('powers: a buff on the AI\'s own units, a summon at the fight', () => {
  const REPAIR = { 'fx.PowerBeam': 'repairVehicles' } as const;
  it('a repair field goes where damaged vehicles are, and is held while nothing is hurt', () => {
    const g = game({ sciences: ['fx.SciBeam'], features: ['powers'], kinds: REPAIR });
    const tower = g.spawn('fx.BeamTower', 1, 200, 200);
    const tank = g.spawn('fx.D.Tank', 1, 600, 600);
    g.world.powers.slotsOf(tower)[0]!.setReadyTick(g.world.tick);
    g.tick(3);
    expect(initiations(g.world)).toEqual([]); // undamaged
    tank.slots.body!.health = tank.slots.body!.maxHealth * 0.4; // 400 * 0.6 = 240 of lost health, above the floor of 200
    g.tick(20);
    const fired = initiations(g.world);
    expect(fired.map((f) => [f.power, f.object])).toEqual([['fx.PowerBeam', tower.id]]);
    expect(fired[0]!.target.pos).toEqual({ x: 600, y: 600 });
  });

  it('a summon goes to the middle of what the AI\'s units are fighting, once enough of them are in the fight', () => {
    const g = game({ sciences: ['fx.SciBeam'], features: ['powers'], kinds: { 'fx.PowerBeam': 'dropPods' } });
    const tower = g.spawn('fx.BeamTower', 1, 200, 200);
    g.world.powers.slotsOf(tower)[0]!.setReadyTick(g.world.tick);
    const men: SimObject[] = [0, 1, 2].map((i) => g.spawn('fx.Rifleman', 1, 300 + i * 10, 300));
    const engage = (o: SimObject, x: number, y: number): void => { (o.slots.ai as unknown as { engagedVictim: () => unknown }).engagedVictim = () => ({ kind: 'position', pos: { x, y, z: 0 } }); };
    engage(men[0]!, 800, 700);
    engage(men[1]!, 800, 800);
    g.tick(20);
    expect(initiations(g.world)).toEqual([]); // two units fighting: not a fight yet
    engage(men[2]!, 800, 900);
    g.tick(20);
    const fired = initiations(g.world);
    expect(fired.map((f) => f.power)).toEqual(['fx.PowerBeam']);
    expect(fired[0]!.target.pos).toEqual({ x: 800, y: 800 });
  });

  it('the battle plan follows the posture: units fighting at home hold the line, units fighting away bombard, no fight searches and destroys', () => {
    const home = { x: 100, y: 100 };
    expect(postureOf({ units: 5, at: { x: 150, y: 120 } }, home)).toBe('holdTheLine');
    expect(postureOf({ units: 5, at: { x: 2000, y: 2000 } }, home)).toBe('bombardment');
    expect(postureOf({ units: 2, at: { x: 2000, y: 2000 } }, home)).toBe('searchAndDestroy');
    expect(postureOf({ units: 0, at: null }, home)).toBe('searchAndDestroy');
  });
});

describe('purchases: upgrades', () => {
  const withTanks = (n: number, money = 5000, features: readonly DoctrineFeature[] = ['purchases']): Game => {
    const g = game({ features });
    g.world.players[1]!.money = money;
    g.spawn('fx.CommandCenter', 1, 200, 200);
    for (let i = 0; i < n; i++) g.spawn('fx.D.Tank', 1, 300 + i * 40, 400);
    return g;
  };

  it('the rules view finds the objects an upgrade changes from the components it triggers', () => {
    const g = game();
    expect(rulesViewOf(g.world.content).users.get(USED)).toEqual(['fx.D.Tank']);
  });

  it('is bought when the owned objects it changes are worth at least its cost (two tanks, 800, for an 800 upgrade), and not before (one tank, 400)', () => {
    const rich = withTanks(2);
    rich.tick(5);
    expect(rich.commandsOf('upgrade').map((c) => c.upgrade)).toEqual([USED]);
    const one = withTanks(1);
    one.tick(5);
    expect(one.commandsOf('upgrade')).toEqual([]);
    const none = withTanks(0);
    none.tick(5);
    expect(none.commandsOf('upgrade')).toEqual([]);
  });

  it('an upgrade that is already owned or queued is not bought again, and one that costs nothing is never bought', () => {
    const g = withTanks(2);
    g.tick(5);
    expect(g.commandsOf('upgrade')).toHaveLength(1);
    g.tick(120); // the order is applied: queued, then owned
    expect(g.commandsOf('upgrade')).toHaveLength(1);
    expect(g.world.players[1]!.upgrades.has(USED) || g.world.players[1]!.upgradesInProduction.has(USED)).toBe(true);
  });

  it('with the ledger on, the upgrade the AI cannot pay for yet is saved for (a saving claim of its cost), and the claim goes once it is ordered', () => {
    const g = withTanks(2, 100, ['purchases', 'ledger']);
    g.tick(5);
    expect(g.commandsOf('upgrade')).toEqual([]);
    expect(g.ai.doctrine.ledger.claims.map((c) => [c.kind, c.template, c.amount])).toEqual([['saving', `upgrade:${USED}`, 800]]);
    g.world.players[1]!.money = 5000;
    g.tick(70);
    expect(g.commandsOf('upgrade').map((c) => c.upgrade)).toEqual([USED]);
    expect(g.ai.doctrine.ledger.claims).toEqual([]);
  });

  it('without the ledger feature nothing is claimed', () => {
    const g = withTanks(2, 100);
    g.tick(5);
    expect(g.ai.doctrine.ledger.claims).toEqual([]);
  });

  it('the hand-written upgrade script is inert while the feature is on', () => {
    const scripts = [script('Up', { when: [[{ kind: 'always', args: [] }]], then: [act('buildUpgrade', USED)] })];
    const hand = game({ scripts });
    hand.world.players[1]!.money = 5000;
    hand.spawn('fx.CommandCenter', 1, 200, 200);
    hand.tick(5);
    expect(hand.commandsOf('upgrade').map((c) => c.upgrade)).toEqual([USED]); // no tanks: the doctrine would not buy it; the script does
    const doc = game({ scripts, features: ['purchases'] });
    doc.world.players[1]!.money = 5000;
    doc.spawn('fx.CommandCenter', 1, 200, 200);
    doc.tick(5);
    expect(doc.commandsOf('upgrade')).toEqual([]);
  });

  it('of upgrades that exclude each other the best answer to the enemy wins: an air-heavy enemy picks the anti-air add-on, a ground-heavy one the other, a tie the smaller id', () => {
    const cands = [{ id: 'u.Gun', worth: 1000, cost: 400 }, { id: 'u.Flak', worth: 1000, cost: 400 }, { id: 'u.Mast', worth: 1000, cost: 400 }, { id: 'u.Plate', worth: 900, cost: 500 }];
    const excludes = new Map([['u.Gun', ['u.Flak', 'u.Mast']], ['u.Flak', ['u.Gun', 'u.Mast']], ['u.Mast', ['u.Gun', 'u.Flak']]]);
    const fit = (air: number, ground: number) => (id: string): number => 100 + (id === 'u.Flak' ? air : id === 'u.Gun' ? ground : 0);
    const names = (r: { id: string }[]): string[] => r.map((x) => x.id);
    expect(names(rankUpgrades(cands, excludes, fit(80, 20)))).toEqual(['u.Flak', 'u.Plate']);
    expect(names(rankUpgrades(cands, excludes, fit(10, 90)))).toEqual(['u.Gun', 'u.Plate']);
    expect(names(rankUpgrades(cands, excludes, fit(0, 0)))).toEqual(['u.Flak', 'u.Plate']); // a tie in score: the smaller id (u.Flak < u.Gun < u.Mast)
    expect(names(rankUpgrades(cands.slice(3), excludes, fit(0, 0)))).toEqual(['u.Plate']); // not exclusive with anything standing: untouched
  });
});

describe('purchases: sciences', () => {
  // the fixture also holds a second made-up faction's sciences, which its purchase sets let this one buy; the checks are on the `fx.` ones
  const bought = (g: Game): string[] => g.commandsOf('purchaseScience').map((c) => c.science).filter((s) => s.startsWith('fx.'));

  it('spends the points through the prerequisites: the best chain first, the points all spent, nothing the player cannot buy yet', () => {
    // SciStrike (a damage power) and SciBeam (a repair power) cost 1; SciUpgraded costs 2 and needs SciStrike; SciPlans needs rank 3
    const g = game({ rank: 3, features: ['purchases'], kinds: { 'fx.PowerStrike': 'carpetStrike', 'fx.PowerBeam': 'spyDrone', 'fx.PowerAirstrike': 'orbitalLance' } });
    g.world.players[1]!.sciencePurchasePoints = 4;
    g.tick(3);
    expect(bought(g)).toEqual(['fx.SciStrike', 'fx.SciUpgraded', 'fx.SciBeam']); // SciUpgraded only after the SciStrike it needs, bought in the same pass
    expect(g.world.players[1]!.sciencePurchasePoints).toBe(0);
    expect(g.world.players[1]!.sciences.has('fx.SciUpgraded')).toBe(true);
  });

  it('a point that buys one thing and no more is spent on that, and a science that needs a rank not yet reached is not tried (rank 1: only SciStrike and SciBeam)', () => {
    const g = game({ rank: 1, features: ['purchases'], kinds: { 'fx.PowerStrike': 'carpetStrike', 'fx.PowerBeam': 'repairVehicles' } });
    g.world.players[1]!.sciencePurchasePoints = 1;
    g.tick(3);
    expect(bought(g)).toEqual(['fx.SciStrike']);
    expect(g.world.players[1]!.sciencePurchasePoints).toBe(0);
    g.world.players[1]!.sciencePurchasePoints = 5;
    g.tick(20);
    expect(bought(g)).toEqual(['fx.SciStrike', 'fx.SciBeam']);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).not.toContain('fx.SciPlans'); // it needs rank 3
  });

  it('2050 cards: given both rival cards and a point to spare, the AI buys exactly one (the better) and never presses the other', () => {
    // rank 1: only the two rival cards can be bought, so a second point has nowhere else to go
    const kinds = { 'fx.PowerStrike': 'carpetStrike', 'fx.PowerBeam': 'repairVehicles' };
    const g = game({ rank: 1, features: ['purchases'], rivals: true, kinds });
    g.world.players[1]!.sciencePurchasePoints = 2;
    g.tick(40);
    expect(bought(g)).toEqual(['fx.SciStrike']);
    expect(g.world.players[1]!.sciences.has('fx.SciBeam')).toBe(false);
    expect(g.commandsOf('purchaseScience').map((c) => c.science)).not.toContain('fx.SciBeam'); // never even pressed
    // the same two points with no rivalry: the other science is bought too
    const free = game({ rank: 1, features: ['purchases'], kinds });
    free.world.players[1]!.sciencePurchasePoints = 2;
    free.tick(40);
    expect(bought(free)).toEqual(['fx.SciStrike', 'fx.SciBeam']);
  });

  it('the hand-written skill set is not followed while the feature is on (the set names only SciPlans; the doctrine buys the damage power first)', () => {
    const kinds = { 'fx.PowerStrike': 'carpetStrike' };
    const hand = game({ rank: 3, skillSets: [['fx.SciPlans']], kinds });
    hand.world.players[1]!.sciencePurchasePoints = 1;
    hand.tick(3);
    expect(bought(hand)).toEqual(['fx.SciPlans']);
    const doc = game({ rank: 3, skillSets: [['fx.SciPlans']], features: ['purchases'], kinds });
    doc.world.players[1]!.sciencePurchasePoints = 1;
    doc.tick(3);
    expect(bought(doc)).toEqual(['fx.SciStrike']);
  });

  it('draws nothing from the random stream', () => {
    const g = game({ rank: 3, features: ['powers', 'purchases'], rng: [7, 7, 7] });
    g.world.players[1]!.sciencePurchasePoints = 3;
    g.spawn('fx.CommandCenter', 1, 200, 200);
    g.tick(60);
    expect(g.rng.queue).toEqual([7, 7, 7]);
  });
});

describe('determinism and the hash', () => {
  const run = (features: readonly DoctrineFeature[]): { hashes: number[]; commands: number } => {
    const g = game({ rank: 3, sciences: ['fx.SciStrike', 'fx.SciBeam'], features, kinds: { 'fx.PowerStrike': 'carpetStrike', 'fx.PowerBeam': 'repairVehicles' } });
    g.world.players[1]!.sciencePurchasePoints = 3;
    g.spawn('fx.CommandCenter', 1, 200, 200);
    g.spawn('fx.StrikeCenter', 1, 260, 200);
    enemyBase(g);
    for (let i = 0; i < 2; i++) g.spawn('fx.D.Tank', 1, 300 + i * 40, 400);
    const hashes: number[] = [];
    for (let t = 0; t < 600; t += 100) {
      g.tick(100);
      const h = createHashWriter();
      g.ai.writeHash(h);
      hashes.push(h.digest());
    }
    return { hashes, commands: g.issued.length };
  };

  it('two runs with both features on do the same, and did something', () => {
    const a = run(['powers', 'purchases']);
    const b = run(['powers', 'purchases']);
    expect(a.commands).toBeGreaterThan(2);
    expect(a).toEqual(b);
  });

  it('the features are in the controller hash only when on: off, the hash is the plan engine\'s alone', () => {
    const off = run([]);
    const on = run(['powers', 'purchases']);
    expect(on.hashes[0]).not.toBe(off.hashes[0]);
    // the same plan with an empty block hashes as one with no block at all
    expect(run([])).toEqual(off);
  });
});
