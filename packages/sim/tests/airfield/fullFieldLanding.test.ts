// An order to land at a full airfield is refused when it is given (`noParking`): a parked jet stays parked, instead of taking off and dropping the order.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

/** The fixture airfield as a 2050 capacity field holding `n` aircraft (it has four pads). */
const capacity = (n: number) => (rules: RulesetInput): RulesetInput => {
  const out = structuredClone(rules);
  for (const o of out.objects) {
    if (o.id !== 'fxb.Airfield') continue;
    for (const c of o.components) if (c.type === 'parkingPlace') (c.config as { capacity?: number }).capacity = n;
  }
  return out;
};

/** Two airfields of player 1: `jets` Raptors trained and parked at `home`, `there` Raptors at the other. */
function twoFields(jets: number, there: number, edit?: (r: RulesetInput) => RulesetInput): { w: AirWorld; home: SimObject; full: SimObject; mine: SimObject[] } {
  const w = airWorld(edit === undefined ? {} : { edit });
  for (let i = 0; i < 2; i++) w.create('fx.PowerPlant', 1, 300 + i * 100, 300);
  w.create('fx.SupplyCenter', 1, 500, 300);
  const home = w.create('fxb.Airfield', 1, 700, 900);
  const full = w.create('fxb.Airfield', 1, 2000, 900);
  w.world.enqueue({ type: 'train', player: 1, objects: [home.id], template: 'fxb.Raptor', count: jets });
  w.world.enqueue({ type: 'train', player: 1, objects: [full.id], template: 'fxb.Raptor', count: there });
  const raptors = (): SimObject[] => w.world.objects().filter((o) => o.template.id === 'fxb.Raptor');
  expect(w.until(() => w.events.filter((e) => e.type === 'parked').length === jets + there, 2400).ok).toBe(true);
  return { w, home, full, mine: raptors().filter((o) => o.producer === home.id) };
}

const order = (w: AirWorld, jets: readonly SimObject[], field: SimObject): SimEvent[] => {
  w.world.enqueue({ type: 'enter', player: 1, objects: jets.map((j) => j.id), target: field.id });
  return w.run(600);
};
const refusals = (evs: readonly SimEvent[]) => evs.flatMap((e) => (e.type === 'commandRejected' ? [{ objects: e.objects, reason: e.reason }] : []));
const tookOff = (evs: readonly SimEvent[]): number => evs.filter((e) => e.type === 'tookOff').length;

describe('landing at a full airfield', () => {
  for (const [name, there, edit] of [['every pad held', 4, undefined], ['a capacity field at its limit', 2, capacity(2)]] as const) {
    it(`${name}: a parked jet is refused with noParking and stays where it is`, () => {
      const { w, home, full, mine } = twoFields(1, there, edit);
      const jet = mine[0] as SimObject;
      const at = { ...jet.pos };
      const evs = order(w, [jet], full);
      expect(refusals(evs)).toEqual([{ objects: [jet.id], reason: 'noParking' }]);
      expect(tookOff(evs)).toBe(0);
      expect(jet.pos).toEqual(at);
      expect(jet.producer).toBe(home.id);
    });
  }

  it('a field with room takes the jet: it takes off, lands there and makes it home', () => {
    const { w, full, mine } = twoFields(1, 3);
    const jet = mine[0] as SimObject;
    w.world.enqueue({ type: 'enter', player: 1, objects: [jet.id], target: full.id });
    expect(w.until(() => w.events.filter((e) => e.type === 'parked').length === 5, 2400).ok).toBe(true);
    expect(refusals(w.events)).toEqual([]);
    expect(jet.producer).toBe(full.id);
  });
});
