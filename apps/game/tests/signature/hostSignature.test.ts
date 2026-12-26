// Kiln's heat and Argent's Mesh as the real sim host tells the client (docs/components/heat.md, mesh.md; the readouts in packages/client/src/ui/heatModel.ts and meshModel.ts), on
// the real 2050 ruleset: the catalog's heat and Mesh facts per template, the Mesh marks on each tick (only for a side that has a Mesh), the selection's in-the-Mesh count, the heat
// byte of a heat unit, and the person's Coolant.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, generateMap } from '@threat-command/mapkit';
import type { MapGenSettingsV0, RoadTypesV0 } from '@threat-command/packs';
import { createSnapshotDecoder } from '@threat-command/sim';
import type { MapPackInput, SimObject } from '@threat-command/sim';
import { loadBiome, loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { readU2050Rules } from '../../../../packages/mapkit/cli/u2050Host';
import type { FromSim, SimSetup, SkirmishSlotSetup, UiState } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';

const YOU = 1;
const THEM = 2;

/** You (player 1) against player 2, a generated 2-player map, plenty of cash; both seats people, so nothing moves that the test does not order. */
async function game(factions: [string, string]): Promise<SimSetup> {
  const palette = loadPalette('u2050');
  const roadTypes = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
  const settings = {
    schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 4243, players: 2, size: 'S', biome: 'u2050.temperate', symmetry: 'auto',
    relief: 50, plateaus: 1, cliffs: 40, water: 'none', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3,
  } as MapGenSettingsV0;
  const c = await compile(generateMap({ settings, palette, biome: loadBiome('u2050.temperate'), version: '1.3.0' }), { palette, roadTypes });
  const map = { map: c.map, heights: c.heights, cliffs: c.cliffs } as unknown as MapPackInput;
  const slots: SkirmishSlotSetup[] = factions.map((faction, i) => ({ kind: 'human', difficulty: null, faction, color: i, start: i + 1 }));
  return { kind: 'rules', seed: 61, files: readU2050Rules(), spawns: [], map, skirmish: { faction: factions[0], start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots } };
}

function host() {
  const posted: FromSim[] = [];
  return { h: new SimHost({ debugCommands: true, now: () => 0 }, (m) => void posted.push(m)), posted };
}
type World = NonNullable<SimHost['currentWorld']>;

function spawn(h: SimHost, template: string, owner: number, at: { x: number; y: number }): SimObject {
  const w = h.currentWorld as World;
  const before = new Set(w.objects().map((o) => o.id));
  h.handle({ t: 'command', command: { type: 'debug.spawn', player: owner, template, owner, pos: { x: at.x, y: at.y, z: 0 }, yaw: 0 } });
  h.stepOnce();
  const made = w.objects().find((o) => !before.has(o.id) && o.template.id === template);
  expect(made, template).toBeDefined();
  return made as SimObject;
}

const hqOf = (w: World, player: number): SimObject => w.objects().find((o) => o.owner === player && o.template.kinds.includes('structure') && o.template.kinds.includes('commandCenter')) as SimObject;
const ticksOf = (posted: FromSim[]): Extract<FromSim, { t: 'tick' }>[] => posted.filter((m): m is Extract<FromSim, { t: 'tick' }> => m.t === 'tick');
const lastUi = (posted: FromSim[]): UiState | undefined => posted.filter((m): m is Extract<FromSim, { t: 'ui' }> => m.t === 'ui').at(-1)?.ui;

describe('the catalog', () => {
  it('gives each heat unit its tiers, their damage, the burn and the cool-down point, and each Mesh node its radius, reach and anchors; nothing to anything else', async () => {
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionArgent', 'u2050.FactionKiln']) });
    const ready = posted.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready');
    const info = (id: string) => ready?.catalog.find((t) => t.id === id);
    expect(info('u2050.Ram')?.heat).toEqual({ tiers: [0.25, 0.5, 0.75], bonus: [10, 20, 30], resume: 0.5, burn: 12, coolantFactor: 0.5 });
    expect(info('u2050.Ember')?.heat?.burn).toBe(8);
    expect(info('u2050.RelayPylon')?.mesh).toEqual({ radius: 250, reach: 400, anchors: ['u2050.CommandHub', 'u2050.RelayDropAnchor'] });
    expect(info('u2050.SensorStakeStake')?.mesh).toEqual({ radius: 150, reach: 0, anchors: [] });
    expect(info('u2050.Sabre')).toBeDefined();
    expect(info('u2050.Sabre')?.heat).toBeUndefined();
    expect(info('u2050.Sabre')?.mesh).toBeUndefined();
  }, 120_000);
});

describe('Argent\'s Mesh', () => {
  it('each tick carries your nodes, joined while in reach of the Hub, and the selection says how many armed units are inside', async () => {
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionArgent', 'u2050.FactionKiln']) });
    const w = h.currentWorld as World;
    const hub = hqOf(w, YOU);
    expect(hub.template.id).toBe('u2050.CommandHub');
    expect(ticksOf(posted).at(-1)?.mesh?.nodes).toEqual([{ id: hub.id, x: hub.pos.x, y: hub.pos.y, r: 250, joined: true }]);

    const dir = hub.pos.x < (w.objects().find((o) => o.id === hqOf(w, THEM).id)?.pos.x ?? 0) ? 1 : -1;
    const near = spawn(h, 'u2050.RelayPylon', YOU, { x: hub.pos.x + dir * 300, y: hub.pos.y });
    const far = spawn(h, 'u2050.RelayPylon', YOU, { x: hub.pos.x + dir * 900, y: hub.pos.y });
    const inside = spawn(h, 'u2050.Sabre', YOU, { x: hub.pos.x + dir * 150, y: hub.pos.y + 60 });
    const outside = spawn(h, 'u2050.Sabre', YOU, { x: hub.pos.x + dir * 900, y: hub.pos.y + 400 });
    for (let i = 0; i < 30; i++) h.stepOnce();

    const marks = ticksOf(posted).at(-1)?.mesh;
    const joined = new Map(marks?.nodes.map((n) => [n.id, n.joined]));
    expect([joined.get(hub.id), joined.get(near.id), joined.get(far.id)]).toEqual([true, true, false]);
    expect(marks?.anchors.map((a) => a.id)).toEqual([hub.id]);
    // armed units are not nodes
    expect(joined.has(inside.id)).toBe(false);
    // the armed units the Mesh reaches, for the mark on their health bar: the Sabre by the Hub, not the one out in the field, and no node
    expect(marks?.inside).toEqual([inside.id]);

    h.handle({ t: 'select', ids: [inside.id] });
    expect(lastUi(posted)?.mesh).toEqual({ armed: 1, inside: 1, nodes: 0, joined: 0, bonus: 25 });
    h.handle({ t: 'select', ids: [outside.id] });
    expect(lastUi(posted)?.mesh).toEqual({ armed: 1, inside: 0, nodes: 0, joined: 0, bonus: 25 });
    h.handle({ t: 'select', ids: [inside.id, outside.id, near.id, far.id] });
    expect(lastUi(posted)?.mesh).toEqual({ armed: 2, inside: 1, nodes: 2, joined: 1, bonus: 25 });
    // under the Hardlight general a Relay Pylon carries a gun (Defensive mode's pylon gun before the generals); it is still told as a node (joined or not), never as an armed unit outside or inside
    h.handle({ t: 'command', command: { type: 'debug.setUpgrade', player: YOU, objects: [near.id], upgrade: 'u2050.Upgrade_GeneralHardlight', on: true } });
    for (let i = 0; i < 5; i++) h.stepOnce();
    expect((near.slots.weapons as unknown as { maxRange(): number }).maxRange()).toBeGreaterThan(0);
    h.handle({ t: 'select', ids: [near.id, far.id] });
    expect(lastUi(posted)?.mesh).toEqual({ armed: 0, inside: 0, nodes: 2, joined: 1, bonus: 25 });
    // the armed pylon stands in its own cover, but it is a node: its health bar gets no mark
    expect(ticksOf(posted).at(-1)?.mesh?.inside).toEqual([inside.id]);
    // an enemy object selected: nothing told
    h.handle({ t: 'select', ids: [hqOf(w, THEM).id] });
    expect(lastUi(posted)?.mesh).toBeUndefined();
  }, 120_000);

  it('a side with no Mesh is sent no marks', async () => {
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionKiln', 'u2050.FactionArgent']) });
    for (let i = 0; i < 5; i++) h.stepOnce();
    const ticks = ticksOf(posted);
    expect(ticks.length).toBeGreaterThan(5);
    expect(ticks.filter((t) => t.mesh !== undefined)).toEqual([]);
  }, 120_000);
});

describe('Kiln\'s heat', () => {
  it('a heat unit carries its heat byte in the snapshot, and the selection tells whether you own Coolant', async () => {
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionKiln', 'u2050.FactionArgent']) });
    const w = h.currentWorld as World;
    const hq = hqOf(w, YOU);
    const ram = spawn(h, 'u2050.Ram', YOU, { x: hq.pos.x + 120, y: hq.pos.y });

    const dec = createSnapshotDecoder();
    let last: ReturnType<typeof dec.decode> | undefined;
    for (const m of ticksOf(posted)) last = dec.decode(m.buffer);
    const i = Array.from(last?.id ?? []).indexOf(ram.id);
    expect(i).toBeGreaterThanOrEqual(0);
    // a cold Ram: has heat, none of it yet (1 = 0 percent); the HQ has none
    expect(last?.heat?.[i]).toBe(1);
    expect(last?.heat?.[Array.from(last.id).indexOf(hq.id)]).toBe(0);

    h.handle({ t: 'select', ids: [ram.id] });
    expect(lastUi(posted)?.heat).toEqual({ coolant: false });
    h.handle({ t: 'command', command: { type: 'debug.setUpgrade', player: YOU, objects: [ram.id], upgrade: 'u2050.Upgrade_Coolant', on: true } });
    h.stepOnce();
    h.handle({ t: 'select', ids: [ram.id] });
    expect(lastUi(posted)?.heat).toEqual({ coolant: true });
    // no heat unit of yours selected: nothing told
    h.handle({ t: 'select', ids: [hq.id] });
    expect(lastUi(posted)?.heat).toBeUndefined();
  }, 120_000);
});
