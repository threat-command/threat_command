// Protocol v2 (plan 6.12 step 5, WP-D acceptance 3): the snapshot carries construction and the player block, a skirmish starts
// from the setup message, the control bar's buttons and queues come from the sim for the selection, and the placement ghost's colour
// is the worker's answer (mutations 23 and 24). Host and client wired back to back over `fixture:base` and the real engine parts.
import { describe, expect, it } from 'vitest';
import type { BuildAssistant, EnginePartsProvider, FootprintCells, MapPackInput } from '@threat-command/sim';
import { blockedReason, ghostState, movePointer, nextQuery, onAnswer, startPlacement } from '@threat-command/client/ui/placement';
import { baseParts, baseRuleset } from '../../../packages/sim/tests/fixtures/baseEngine';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, SkirmishSetup, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

function wire(baseKit: { ruleset: typeof baseRuleset; parts: EnginePartsProvider } = { ruleset: baseRuleset, parts: baseParts }) {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, fixtures: { base: baseKit }, now: () => 0 }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

const SKIRMISH: SkirmishSetup = { faction: 'fx.FactionUsa', start: 1, opponent: { kind: 'inert', faction: 'fx.FactionChina', start: 2 } };
/** A hand-made stock map pack: 120 x 80 flat samples, two start positions and two supply docks (the plain the host builds without a map has no waypoints). */
function pack(): MapPackInput {
  const sx = 120, sy = 80;
  return {
    map: {
      id: 'zh.test-flat', grid: { samplesX: sx, samplesY: sy, border: 0 }, boundaries: [[sx - 1, sy - 1]], players: [{ name: '' }], teams: [],
      startPositions: [[300, 300, 0], [900, 600, 0]], waypoints: [], waterAreas: [],
      objects: [{ object: 'fx.SupplyDock', position: [500, 500, 0], angle: 0, team: null }, { object: 'fx.SupplyDock', position: [700, 900, 0], angle: 0, team: null }],
    },
    heights: new Uint8Array(sx * sy), cliffs: new Uint8Array(sx * sy),
  };
}
const withStarts = <T>(kit: T): T => kit;

describe('snapshot v2 over the worker boundary', () => {
  it('P1: construction percent, the finished -1 and the player block (money, power, rank) arrive at the client store (mutation 24)', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [{ template: 'fx.CommandCenter', owner: 1, x: 300, y: 300, yawDeg: 0 }] });
    const world = host.currentWorld!;
    world.players[1]!.money = 4321;
    const site = world.create('fx.Barracks', 1, { x: 400, y: 300, z: 0 }, 0, { underConstruction: true });
    site.constructionPercent = 40;
    host.stepOnce();
    const poses = [...client.store.cur.values()];
    expect(poses.find((p) => p.template === 'fx.Barracks')!.construction).toBeCloseTo(40, 4);
    expect(poses.find((p) => p.template === 'fx.CommandCenter')!.construction).toBe(-1);
    const me = client.store.players[1]!;
    expect(me.money).toBe(4321);
    expect([me.energyProduction, me.energyConsumption, me.brownOut, me.rank]).toEqual([0, 0, false, 1]);
    expect(typeof me.radar).toBe('boolean'); // the flag itself is WP-A's (radar upgrades); the field must reach the client
  });

  it('P2: a building being sold reads below -1, and the flags tell selectable and underpowered', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [{ template: 'fx.Patriot', owner: 1, x: 300, y: 300, yawDeg: 0 }] });
    const world = host.currentWorld!;
    const patriot = world.objects().find((o) => o.template.id === 'fx.Patriot')!;
    host.stepOnce();
    const p = client.store.cur.get(patriot.id)!;
    // the Patriot consumes 3 with no plant: the sim browns the owner out and flags the object underpowered
    expect([p.underpowered, p.selectable, p.contained]).toEqual([true, true, false]);
    expect(client.store.players[1]!.brownOut).toBe(true);
    patriot.constructionPercent = -30;
    host.stepOnce();
    expect(client.store.cur.get(patriot.id)!.construction).toBeCloseTo(-30, 4);
  });
});

describe('skirmish start over the worker boundary', () => {
  it('P3: ready carries the start buildings, the focus and the map object counts; player 1 has the start cash and the base objects exist', async () => {
    const { host, client } = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    const ready = await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: SKIRMISH });
    expect(ready.skirmish!.focus).toEqual({ x: 300, y: 300 });
    expect(ready.skirmish!.players.map((p) => p.player)).toEqual([1, 2]);
    expect(ready.skirmish!.mapObjects).toMatchObject({ created: 2, byKind: { supplySource: 2 } });
    const world = host.currentWorld!;
    expect(world.objects().map((o) => `${o.owner}:${o.template.id}`).sort()).toEqual(['0:fx.SupplyDock', '0:fx.SupplyDock', '1:fx.CommandCenter', '1:fx.Dozer', '2:fx.ChinaCommandCenter', '2:fx.Dozer']);
    host.stepOnce();
    expect(client.store.players[1]!.money).toBe(10000);
    expect(client.store.players[2]!.money).toBe(10000);
    expect(world.relationship(1, 2)).toBe('enemies');
  });

  it('P4: the inert opponent has no AI and does nothing for 300 ticks; opponent `none` leaves one player', async () => {
    const { host, client } = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: SKIRMISH });
    const before = host.currentWorld!.objects().filter((o) => o.owner === 2).map((o) => [o.id, o.pos.x, o.pos.y]);
    for (let i = 0; i < 300; i++) host.stepOnce();
    const w = host.currentWorld!;
    expect(w.objects().filter((o) => o.owner === 2).map((o) => [o.id, o.pos.x, o.pos.y])).toEqual(before);
    expect(client.store.players[2]!.money).toBe(10000);

    const solo = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    await solo.client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: { faction: 'fx.FactionUsa', start: 1, opponent: { kind: 'none' } } });
    expect(solo.host.currentWorld!.objects().filter((o) => o.owner === 2)).toEqual([]);
    expect(solo.host.currentWorld!.players[2]).toBeUndefined();
  });

  it('P10: a skirmish that cannot start rejects `init` with the sim`s message instead of waiting for a ready that never comes', async () => {
    const { client } = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    await expect(client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: { ...SKIRMISH, start: 5 } })).rejects.toThrow(/no start position 5/);
    expect(client.errors).toHaveLength(1);
  });

  it('P5: start cash from the game setup replaces the default', async () => {
    const { host, client } = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: { ...SKIRMISH, startingCash: 2500 } });
    host.stepOnce();
    expect(client.store.players[1]!.money).toBe(2500);
  });
});

describe('the control bar`s questions', () => {
  async function skirmish() {
    const w = wire(withStarts({ ruleset: baseRuleset, parts: baseParts }));
    await w.client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: SKIRMISH });
    return w;
  }

  it('P6: selecting the command center answers with its command set`s buttons, costs and times from the sim', async () => {
    const { host, client } = await skirmish();
    const cc = host.currentWorld!.objects().find((o) => o.template.id === 'fx.CommandCenter')!;
    client.select([cc.id]);
    const ui = client.ui!;
    expect(ui.selection).toEqual([cc.id]);
    expect(ui.buttons.map((b) => b.slot)).toEqual([1, 2, 3, 13, 14]);
    const dozer = ui.buttons.find((b) => b.command === 'fx.CmdBuildDozer')!;
    expect([dozer.action, dozer.object, dozer.cost]).toEqual(['unitBuild', 'fx.Dozer', 1000]);
    expect(dozer.timeSec).toBeGreaterThan(0);
    const radar = ui.buttons.find((b) => b.command === 'fx.CmdUpgradeRadar')!;
    expect([radar.upgrade, radar.cost]).toEqual(['fx.UpgradeRadar', 500]);
    expect(ui.inspect).toHaveLength(1);
  });

  it('P7: nothing selected, nothing to show; a selection that dies leaves the bar empty', async () => {
    const { host, client } = await skirmish();
    client.select([]);
    expect(client.ui!.buttons).toEqual([]);
    const dozer = host.currentWorld!.objects().find((o) => o.template.id === 'fx.Dozer' && o.owner === 1)!;
    client.select([dozer.id]);
    expect(client.ui!.buttons.length).toBeGreaterThan(0);
    host.currentWorld!.destroy(dozer.id);
    host.stepOnce();
    expect(client.ui!.selection).toEqual([]);
  });

  it('P8: the same answers are not posted twice: only a change in buttons, queues or inspection reaches the client', async () => {
    const { host, client } = await skirmish();
    const cc = host.currentWorld!.objects().find((o) => o.template.id === 'fx.CommandCenter')!;
    let posts = 0;
    client.onUi = () => void posts++;
    client.select([cc.id]);
    expect(posts).toBe(1);
    for (let i = 0; i < 5; i++) host.stepOnce();
    expect(posts).toBe(1);
    client.select([cc.id]); // a re-select is an explicit question: answered
    expect(posts).toBe(2);
  });
});

describe('placement answers (mutation 23)', () => {
  /** The build assistant of a sim whose only placement rule is the supply border: nothing within 100 of (500, 500). */
  const supplyBorder: BuildAssistant = {
    isLegalToBuild: (_b, _t, pos) => (Math.hypot(pos.x - 500, pos.y - 500) < 100 ? 'tooCloseToSupplies' : 'ok'),
    sell: () => false, cancelConstruction: () => false, footprint: (): FootprintCells => [], step: () => undefined, writeHash: () => undefined,
  };
  const parts: EnginePartsProvider = (map, content) => { const p = baseParts(map, content); return { ...p, services: { ...p.services, buildAssistant: supplyBorder } }; };

  it('P9: the worker answers a placement question with the build assistant`s code, and the ghost shows exactly that', async () => {
    const { host, client } = wire(withStarts({ ruleset: baseRuleset, parts }));
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: [], map: pack(), skirmish: SKIRMISH });
    const dozer = host.currentWorld!.objects().find((o) => o.template.id === 'fx.Dozer' && o.owner === 1)!;
    let state = startPlacement('fx.PowerPlant', dozer.id);
    client.onPlacement = (id, code) => { state = onAnswer(state, id, code); };
    const ask = (x: number, y: number): void => {
      state = movePointer(state, { x, y });
      const n = nextQuery(state);
      state = n.state;
      if (n.query) client.askPlacement(n.query);
    };
    ask(800, 200);
    expect(ghostState(state)).toBe('ok');
    ask(540, 520); // a rule only the sim has: beside a supply dock
    expect(ghostState(state)).toBe('blocked');
    expect(blockedReason(state)).toBe('tooCloseToSupplies');
    ask(500, 700);
    expect(ghostState(state)).toBe('ok');
  });
});
