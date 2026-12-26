// The doctrine skeleton (docs/plans/2050-ai-roster.md, task R3): the gate that keeps Zero Hour and every 2050 plan with its features off exactly as they were, the ledger, the
// hash and the three hooks. The save and reload of a whole game with every feature on is `doctrineSave.test.ts`.
import { describe, expect, it } from 'vitest';
import type { DoctrineFeature, SkirmishAiDef } from '../../src';
import { createHashWriter, DOCTRINE_FEATURES, withDoctrine } from '../../src';
import { DOCTRINE_FEATURES_V6 } from '@threat-command/packs';
import { Ledger } from '../../src/aiplayer/doctrine';
import type { WorkOrder } from '../../src/aiplayer/state';
import { cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const RANGER = 'fx.Ranger';
const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
const LIST = [
  { template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
  { template: 'fx.ChinaPowerPlant', pos: { x: 200, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
];
const BASE: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100], ['fx.WarFactory', 2, 1100, 1000],
];
const players = (money: number): HarnessOptions['players'] => [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money, type: 'computer', difficulty: 'normal' },
];
const plan = (over: Partial<SkirmishAiDef> = {}): SkirmishAiDef =>
  def({ buildList: LIST, scripts: [always], teams: [teamDef('Rangers', { productionCondition: 'Always', units: [{ template: RANGER, min: 2, max: 2 }] })], ...over });

const hashOf = (ai: { writeHash(h: ReturnType<typeof createHashWriter>): void }): number => {
  const h = createHashWriter();
  ai.writeHash(h);
  return h.digest();
};
/** Runs a plan for `ticks` and returns the controller hash after every 100th tick, and the commands it gave. */
function run(p: SkirmishAiDef, ticks = 900, money = 5000): { hashes: number[]; trains: number; h: ReturnType<typeof harness> } {
  const h = harness(p, { objects: BASE, players: players(money) });
  const hashes: number[] = [];
  for (let t = 0; t < ticks; t += 100) {
    h.tick(100);
    hashes.push(hashOf(h.ai));
  }
  return { hashes, trains: h.commandsOf('train').length, h };
}

describe('the gate: the doctrine is on only for a plan whose block lists a feature', () => {
  it('a plan with no block, and a block with no features, are off', () => {
    for (const p of [plan(), plan({ doctrine: { features: [] } }), withDoctrine(plan(), [])]) {
      const h = harness(p, { objects: BASE, players: players(5000) });
      expect(h.ai.doctrine.on).toBe(false);
      expect(h.ai.doctrine.features).toEqual([]);
    }
  });

  it('features are read from the block, in the fixed order, one at a time', () => {
    for (const f of DOCTRINE_FEATURES) {
      const d = harness(withDoctrine(plan(), [f]), { objects: BASE, players: players(5000) }).ai.doctrine;
      expect(d.on).toBe(true);
      expect(d.features).toEqual([f]);
      for (const other of DOCTRINE_FEATURES) expect(d.has(other)).toBe(other === f);
    }
    const all = harness(withDoctrine(plan(), ['support', 'ledger']), { objects: BASE, players: players(5000) }).ai.doctrine;
    expect(all.features).toEqual<DoctrineFeature[]>(['ledger', 'support']);
  });

  it('the six features are the six of the plan, and the ruleset schema accepts exactly these', () => {
    expect(DOCTRINE_FEATURES).toEqual(['ledger', 'composition', 'abilities', 'powers', 'purchases', 'support']);
    expect([...DOCTRINE_FEATURES_V6]).toEqual([...DOCTRINE_FEATURES]);
  });
});

describe('features off: the controller runs and hashes exactly as the plan engine alone', () => {
  it('no block, an empty block: the same hash after every hundred ticks, and the same commands', () => {
    const none = run(plan());
    const empty = run(plan({ doctrine: { features: [] } }));
    expect(none.trains).toBeGreaterThan(0); // not vacuous: the AI trained something
    expect(none.hashes).toHaveLength(9);
    expect(empty.hashes).toEqual(none.hashes);
    expect(empty.h.issued).toEqual(none.h.issued);
  });

  it('a feature on does write into the hash (so a forced-on plan cannot go unseen), and the same plan twice agrees', () => {
    const off = run(plan());
    const on = run(withDoctrine(plan(), ['ledger']));
    const again = run(withDoctrine(plan(), ['ledger']));
    expect(on.hashes).not.toEqual(off.hashes);
    expect(on.hashes.every((x, i) => x !== off.hashes[i])).toBe(true);
    expect(again.hashes).toEqual(on.hashes);
  });

  it('with the features that have no behaviour in this file on (composition: composition.test.ts; abilities: abilities.test.ts; powers and purchases: doctrinePurchases.test.ts), the skeleton gives the same commands as off (it only adds hash state)', () => {
    const off = run(plan());
    const on = run(withDoctrine(plan(), DOCTRINE_FEATURES.filter((f) => !['composition', 'abilities', 'powers', 'purchases'].includes(f))));
    expect(on.h.issued).toEqual(off.h.issued);
  });
});

describe('the ledger', () => {
  it('claims are ranked: replacing a gatherer, then power, then a saving; army is last', () => {
    const l = new Ledger();
    l.claim('saving', 'S', 300, 0);
    l.claim('power', 'P', 200, 0);
    l.claim('gatherer', 'G', 100, 0);
    expect(l.reservedAgainst('Army')).toBe(600);
    expect(l.reservedAgainst('S')).toBe(300); // the saving's own order waits only for the two ahead of it
    expect(l.reservedAgainst('P')).toBe(100);
    expect(l.reservedAgainst('G')).toBe(0); // the first claim is held back by nothing
  });

  it('holds an order back only while paying for it would eat into the reserve', () => {
    const l = new Ledger();
    l.claim('gatherer', 'Harvester', 1000, 0);
    expect(l.holdsBack('Ranger', 300, 1200)).toBe(true); // 900 left, 1000 held
    expect(l.holdsBack('Ranger', 300, 1300)).toBe(false); // exactly the reserve is left
    expect(l.holdsBack('Harvester', 1000, 1000)).toBe(false); // the claim's own order is never held back by it
    expect(new Ledger().holdsBack('Ranger', 300, 0)).toBe(false); // no claim, no hold
  });

  it('a claim renewed is not doubled; a released claim holds nothing; a lapsed claim goes at its tick', () => {
    const l = new Ledger();
    const a = l.claim('power', 'P', 500, 10, 100);
    l.claim('power', 'P', 400, 20, 100);
    expect(l.claims.map((c) => c.amount)).toEqual([400]);
    l.release(a); // already replaced: nothing happens
    expect(l.claims).toHaveLength(1);
    l.expire(99);
    expect(l.claims).toHaveLength(1);
    l.expire(100);
    expect(l.claims).toEqual([]);
    const id = l.claim('saving', 'S', 50, 0);
    l.release(id);
    expect(l.reservedAgainst('Army')).toBe(0);
  });

  it('its state is in the hash', () => {
    const a = new Ledger();
    const b = new Ledger();
    const of = (l: Ledger): number => { const h = createHashWriter(); l.writeHash(h); return h.digest(); };
    expect(of(a)).toBe(of(b));
    a.claim('power', 'P', 500, 10);
    expect(of(a)).not.toBe(of(b));
    b.claim('power', 'P', 500, 10);
    expect(of(a)).toBe(of(b));
    b.claim('saving', 'S', 1, 10);
    expect(of(a)).not.toBe(of(b));
  });
});

describe('the hook in Economy.startTraining', () => {
  const order = (template: string): WorkOrder => ({ template, factory: 0, numCompleted: 0, numRequired: 1, required: true, gatherer: false, issuedTick: 0 });
  const start = (features: readonly DoctrineFeature[], claim: boolean): { trained: boolean; trains: number } => {
    const h = harness(withDoctrine(plan({ teams: [] }), features), { objects: BASE, players: players(1500) });
    h.tick(2);
    if (claim) h.ai.doctrine.ledger.claim('gatherer', 'fx.Harvester', 1400, h.world.tick);
    const before = h.commandsOf('train').length;
    const trained = h.ai.econ.startTraining(order(RANGER), false);
    return { trained, trains: h.commandsOf('train').length - before };
  };

  it('with the ledger on and a claim ahead of the army, an army order is held and no train command goes out', () => {
    expect(start(['ledger'], true)).toEqual({ trained: false, trains: 0 });
  });

  it('the same order goes out with no claim, with the feature off, or with another feature on', () => {
    expect(start(['ledger'], false)).toEqual({ trained: true, trains: 1 });
    expect(start([], true)).toEqual({ trained: true, trains: 1 }); // a claim in an off ledger is never consulted
    expect(start(['composition'], true)).toEqual({ trained: true, trains: 1 });
  });
});

describe('the hook in Teams.lines', () => {
  it('composition off leaves the unit lines untouched (and the team-size setting still applies); composition on, as a skeleton, returns the same lines', () => {
    const lines = (p: SkirmishAiDef): readonly { template: string; min: number; max: number }[] => harness(p, { objects: BASE, players: players(5000) }).ai.teams.lines(0);
    const base = lines(plan());
    expect(base).toEqual([{ template: RANGER, min: 2, max: 2 }]);
    expect(lines(withDoctrine(plan(), ['composition']))).toEqual(base);
    expect(lines(withDoctrine(plan(), ['ledger']))).toEqual(base);
  });
});
