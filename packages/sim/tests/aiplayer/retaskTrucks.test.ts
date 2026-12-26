// 2050 AI rule `gameData.aiData.retaskIdleSupplyTrucks`: a supply centre whose nearest source is empty (queueSupplyTruck, AIPlayer.cpp:285-298) leaves its idle harvesters idle in
// Zero Hour; with the flag they are sent to another centre of ours that still has boxes, and both centres' gatherer counts follow the trucks. Off (the default) nothing changes.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { def, harness } from './harness';
import type { HarnessOptions } from './harness';

const SUPPLY = 'fx.zAiChinaSupplyCenter';
const list: SkirmishAiDef['buildList'] = [
  { template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
  { template: SUPPLY, pos: { x: -100, y: 0 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
  { template: SUPPLY, pos: { x: -100, y: 400 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
];
// centre A (1100,1120) has a dock beside it that is emptied later; centre B (2700,1120), out of A's trucks' 1400 scan distance, has a stocked one
const objects: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], [SUPPLY, 2, 1100, 1120], [SUPPLY, 2, 2700, 1120],
  ['fx.SupplyDock', 0, 1240, 1120], ['fx.SupplyDock', 0, 2840, 1120],
];
const players: HarnessOptions['players'] = [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty: 'normal' }];
const withFlag = (on: boolean): HarnessOptions['patch'] => (r) => {
  const gd = r.gameData as unknown as { aiData: Record<string, unknown> };
  return { ...r, gameData: { ...gd, aiData: { ...gd.aiData, retaskIdleSupplyTrucks: on } } } as typeof r;
};
const prefOf = (o: { slots: Record<string, unknown> }): number | null => (o.slots.supplyTruck as { preferredDock: number | null }).preferredDock;

function scene(flag: boolean) {
  const h = harness(def({ buildList: list }), { objects, players, patch: withFlag(flag) });
  h.tick(2400); // trucks trained and docked at the centres
  const all = [...h.world.objects()];
  const [a, b] = all.filter((o) => o.template.id === SUPPLY).sort((p, q) => p.pos.x - q.pos.x);
  const docks = all.filter((o) => o.template.id === 'fx.SupplyDock').sort((p, q) => p.pos.x - q.pos.x);
  docks[0]?.slots.dock?.setBoxes?.(0); // A's source runs dry
  const mine = () => [...h.world.objects()].filter((o) => o.owner === 2 && o.template.id === 'fx.Truck' && o.slots.body !== undefined);
  const atA = mine().filter((t) => prefOf(t) === a?.id);
  expect(atA.length, 'trucks start at centre A').toBeGreaterThan(0);
  for (const t of atA) h.world.enqueue({ type: 'stop', player: 2, objects: [t.id] }); // idle, the centre still their preferred dock
  h.tick(600);
  return { h, a: a!, b: b!, mine, atA };
}

describe('retaskIdleSupplyTrucks (2050 AI rule)', () => {
  it('on: the idle harvesters of a centre with an empty source are sent to the centre that still has boxes, and the counts follow', () => {
    const { h, a, b, mine, atA } = scene(true);
    for (const t of atA) expect(prefOf(t), 'retasked to B').toBe(b.id);
    const entry = (id: number) => h.ai.base.entries.find((e) => e.objectId === id);
    expect(entry(a.id)?.currentGatherers).toBe(mine().filter((t) => prefOf(t) === a.id).length);
    expect(entry(b.id)?.currentGatherers).toBe(mine().filter((t) => prefOf(t) === b.id).length);
    expect(mine().filter((t) => prefOf(t) === a.id)).toHaveLength(0);
  });

  it('off (default): the same harvesters stay idle at the empty centre, as in Zero Hour', () => {
    const { a, atA } = scene(false);
    for (const t of atA) expect(prefOf(t)).toBe(a.id);
    for (const t of atA) expect((t.slots.supplyTruck as unknown as { stateName: string }).stateName).not.toBe('docking');
  });
});

// one centre whose nearest dock (140 away) runs dry while a stocked dock 250 away is still inside the trucks' scan distance: the AI must put its idle harvesters back on the dock loop
describe('retaskIdleSupplyTrucks: a dry nearest dock with a stocked one further out (2050 AI rule)', () => {
  const one: SkirmishAiDef['buildList'] = list.slice(0, 2);
  const objs: HarnessOptions['objects'] = [
    ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], [SUPPLY, 2, 1100, 1120], ['fx.SupplyDock', 0, 1240, 1120], ['fx.SupplyDock', 0, 1100, 1370],
  ];
  function lone(flag: boolean) {
    const h = harness(def({ buildList: one }), { objects: objs, players, patch: withFlag(flag) });
    h.tick(2400);
    const docks = [...h.world.objects()].filter((o) => o.template.id === 'fx.SupplyDock').sort((p, q) => p.pos.y - q.pos.y);
    docks[0]?.slots.dock?.setBoxes?.(0);
    expect(docks[1]?.slots.dock?.boxesStored?.() ?? 0, 'far dock still stocked').toBeGreaterThan(0);
    const trucks = [...h.world.objects()].filter((o) => o.owner === 2 && o.template.id === 'fx.Truck' && o.slots.body !== undefined);
    expect(trucks.length, 'trucks trained').toBeGreaterThan(0);
    for (const t of trucks) h.world.enqueue({ type: 'stop', player: 2, objects: [t.id] });
    h.tick(900);
    return trucks;
  }
  const idleCount = (ts: ReturnType<typeof lone>) => ts.filter((t) => (t.slots.supplyTruck as unknown as { stateName: string }).stateName === 'idle').length;

  it('on: idle harvesters are sent back to dock', () => {
    expect(idleCount(lone(true))).toBe(0);
  });

  it('off: they stay idle, as in Zero Hour', () => {
    const ts = lone(false);
    expect(idleCount(ts)).toBe(ts.length);
  });
});
