// P5 on the real 2050 ruleset and the real sim host: the mode is granted at tick 0 from the slots, the other player's mode reaches nothing the client is sent, and a save keeps it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile, generateMap } from '@threat-command/mapkit';
import type { MapGenSettingsV0, RoadTypesV0 } from '@threat-command/packs';
import { createSnapshotDecoder } from '@threat-command/sim';
import type { MapPackInput } from '@threat-command/sim';
import { contentSetOf, modeUpgradeTable } from '@threat-command/client/content/contentSet';
import { loadBiome, loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { readU2050Rules } from '../../../../packages/mapkit/cli/u2050Host';
import type { FromSim, RestoreResult, SimSaveState, SimSetup, SkirmishSlotSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import { saveOf } from '../../src/save/saveService';
import { scoreRows } from '../../src/ui/theme2050/scoreModel';
import { loadSides } from '../../src/ui/theme2050/screens/load';
import { ownModeLabel, publicSlots } from '../../src/ui/theme2050/modeView';

const MODES = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8'))).modes;
const AGGRESSIVE = 'u2050.Upgrade_ModeAggressive';
const DEFENSIVE = 'u2050.Upgrade_ModeDefensive';

/** Player 1 (you, Argent, Aggressive) against player 2 (a Hard AI Kiln, Defensive), a generated 2-player map. */
async function twoPlayers(modes: [string | undefined, string | undefined] = ['aggressive', 'defensive'], table: Record<string, string> | undefined = modeUpgradeTable(MODES)): Promise<SimSetup> {
  const palette = loadPalette('u2050');
  const roadTypes = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
  const settings = {
    schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 4243, players: 2, size: 'S', biome: 'u2050.temperate', symmetry: 'auto',
    relief: 50, plateaus: 1, cliffs: 40, water: 'none', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3,
  } as MapGenSettingsV0;
  const c = await compile(generateMap({ settings, palette, biome: loadBiome('u2050.temperate'), version: '1.3.0' }), { palette, roadTypes });
  const map = { map: c.map, heights: c.heights, cliffs: c.cliffs } as unknown as MapPackInput;
  const factions = ['u2050.FactionArgent', 'u2050.FactionKiln'];
  const slots: SkirmishSlotSetup[] = factions.map((faction, i) => ({ kind: i === 0 ? 'human' : 'ai', difficulty: i === 0 ? null : 'hard', faction, color: i, start: i + 1, ...(modes[i] === undefined ? {} : { mode: modes[i] as string }) }));
  return { kind: 'rules', seed: 61, files: readU2050Rules(), spawns: [], map, skirmish: { faction: factions[0] as string, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, ...(table === undefined ? {} : { modeUpgrades: table }) } };
}

function host() {
  const posted: FromSim[] = [];
  return { h: new SimHost({ now: () => 0 }, (m) => void posted.push(m)), posted };
}
const upgradesOf = (h: SimHost, player: number): string[] => [...(h.currentWorld as NonNullable<SimHost['currentWorld']>).players[player]!.upgrades].sort();

describe('the grant', () => {
  it('gives each player its mode\'s upgrade at tick 0 and nothing else', async () => {
    const a = host();
    a.h.handle({ t: 'init', setup: await twoPlayers() });
    expect((a.h.currentWorld as NonNullable<SimHost['currentWorld']>).tick).toBe(0);
    expect(upgradesOf(a.h, 1)).toEqual([AGGRESSIVE]);
    expect(upgradesOf(a.h, 2)).toEqual([DEFENSIVE]);
  });

  it('gives a slot with no mode nothing (Zero Hour\'s slots are such)', async () => {
    const a = host();
    a.h.handle({ t: 'init', setup: await twoPlayers([undefined, 'defensive']) });
    expect(upgradesOf(a.h, 1)).toEqual([]);
    expect(upgradesOf(a.h, 2)).toEqual([DEFENSIVE]);
  });

  it('refuses to start when a slot names a mode the table lacks', async () => {
    const a = host();
    a.h.handle({ t: 'init', setup: await twoPlayers(['aggressive', 'defensive'], { defensive: DEFENSIVE }) });
    expect(a.posted.some((m) => m.t === 'error' && /aggressive/.test(m.message))).toBe(true);
  });
});

const MARKERS = /Upgrade_Mode|ModeDefensive|ModeAggressive|Defensive|Aggressive|"defensive"|"aggressive"/;

/** Every string and number in a message, JSON-ready: an ArrayBuffer is a snapshot, decoded for the local player's view. */
function readable(m: FromSim, dec: ReturnType<typeof createSnapshotDecoder>): { text: string; snap?: ReturnType<ReturnType<typeof createSnapshotDecoder>['decode']> } {
  if (m.t === 'tick') {
    const snap = dec.decode(m.buffer);
    return { snap, text: JSON.stringify({ ...m, buffer: snap }, (_k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v)) };
  }
  return { text: JSON.stringify(m) };
}

describe('the other player\'s mode is nowhere in what the client is sent', () => {
  it('ten seconds of play, with the opponent\'s unit under inspection: no ready, ui, tick, snapshot, event or inspect message carries a mode', async () => {
    const a = host();
    a.h.handle({ t: 'init', setup: await twoPlayers() });
    const w = a.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    const enemy = [...w.objects()].find((o) => o.owner === 2);
    expect(enemy).toBeDefined();
    a.h.handle({ t: 'select', ids: [(enemy as { id: number }).id] });
    for (let i = 0; i < 300; i++) a.h.stepOnce(i % 2 === 0);
    const kinds = new Set(a.posted.map((m) => m.t));
    // the scan is only worth something if it saw the messages the client reads
    for (const t of ['ready', 'ui', 'tick'] as const) expect(kinds.has(t)).toBe(true);
    const ui = a.posted.filter((m) => m.t === 'ui');
    expect(ui.some((m) => m.t === 'ui' && m.ui.inspect.length > 0)).toBe(true);
    expect(a.posted.filter((m) => m.t === 'tick').length).toBeGreaterThan(100);
    const dec = createSnapshotDecoder();
    const read = a.posted.map((m) => readable(m, dec));
    expect(read.map((r) => r.text).join('\n')).not.toMatch(MARKERS);
    // and the player blocks of the snapshot carry neither upgrades nor a science for it
    const last = read.filter((r) => r.snap !== undefined).at(-1)?.snap as NonNullable<(typeof read)[number]['snap']>;
    expect(last.players.length).toBe(3);
    for (const p of last.players) expect(p.sciences.join(',')).not.toMatch(/Mode/);
  }, 120_000);

  it('the screens built for the person from the game\'s slots show the opponent\'s mode nowhere, and the person\'s own only in its one place', async () => {
    const slots = ((await twoPlayers()) as { skirmish: { slots: SkirmishSlotSetup[] } }).skirmish.slots;
    const seen = publicSlots(slots);
    const rows = scoreRows([
      { player: 1, name: 'You', color: '#2f6de0', stats: { unitsBuilt: 1, unitsLost: 0, unitsKilled: 0, structuresBuilt: 1, structuresLost: 0, structuresKilled: 0, moneyEarned: 100 }, winner: true, you: true },
      { player: 2, name: 'Kiln', color: '#e0382c', stats: { unitsBuilt: 1, unitsLost: 0, unitsKilled: 0, structuresBuilt: 1, structuresLost: 0, structuresKilled: 0, moneyEarned: 100 }, winner: false, you: false },
    ], seen);
    expect(JSON.stringify(rows)).not.toMatch(MARKERS);
    expect(JSON.stringify(loadSides(seen).theirs)).not.toMatch(MARKERS);
    expect(JSON.stringify(loadSides(seen).mine)).toMatch(/aggressive/);
    expect(ownModeLabel(slots, MODES)).toBe('Aggressive');
    expect(ownModeLabel(seen, MODES)).toBe('Aggressive');
  });
});

describe('save and load', () => {
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

  it('a saved game loads with both modes and plays on with the same hashes as the game that was never saved', async () => {
    const setup = await twoPlayers();
    const a = host();
    a.h.handle({ t: 'init', setup });
    const wa = a.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    for (let i = 0; i < 600; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    const restore = { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string };

    const b = host();
    b.h.handle({ t: 'init', setup, restore });
    for (let i = 0; i < 1000 && b.h.isRestoring; i++) b.h.pump(i);
    expect((b.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result).toMatchObject({ ok: true, tick: 600, hash: state.hash });
    expect(upgradesOf(b.h, 1)).toEqual([AGGRESSIVE]);
    expect(upgradesOf(b.h, 2)).toEqual([DEFENSIVE]);
    const wb = b.h.currentWorld as NonNullable<SimHost['currentWorld']>;
    const straight: string[] = [];
    const loaded: string[] = [];
    for (let i = 0; i < 120; i++) { a.h.stepOnce(); straight.push(hex(wa.hash())); b.h.stepOnce(); loaded.push(hex(wb.hash())); }
    expect(loaded).toEqual(straight);
  }, 120_000);

  it('the same save is not the game of a setup whose modes are the other way round', async () => {
    const setup = await twoPlayers();
    const a = host();
    a.h.handle({ t: 'init', setup });
    for (let i = 0; i < 300; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    const restore = { tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string };
    const flipped = host();
    flipped.h.handle({ t: 'init', setup: await twoPlayers(['defensive', 'aggressive']), restore });
    for (let i = 0; i < 1000 && flipped.h.isRestoring; i++) flipped.h.pump(i);
    expect((flipped.posted.find((p) => p.t === 'restored') as { result: RestoreResult } | undefined)?.result?.ok).toBe(false);
  }, 120_000);
  it('the save document keeps every slot\'s mode in the start it loads from, and shows none in what the save screens list', async () => {
    const setup = await twoPlayers();
    const a = host();
    a.h.handle({ t: 'init', setup });
    for (let i = 0; i < 60; i++) a.h.stepOnce(i % 2 === 0);
    a.h.handle({ t: 'save', id: 1 });
    const state = (a.posted.find((p) => p.t === 'save') as { state: SimSaveState }).state;
    const ready = a.posted.find((p) => p.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
    const slots = (setup as { skirmish: { slots: SkirmishSlotSetup[] } }).skirmish.slots;
    // the players of a save's list, as SaveService.capture takes them from the worker's ready message
    const players = (ready.skirmish?.players ?? []).map((p) => ({ player: p.player, kind: p.kind ?? 'human', difficulty: p.difficulty ?? null, faction: p.faction ?? '', color: p.color ?? 0, start: p.start ?? 0 }));
    const save = saveOf({ state, start: { kind: '2050.skirmish', map: { id: 'm', label: 'M', logicHash: null }, slots }, view: { camera: { x: 0, y: 0, zoom: 1, yaw: 0 }, selection: [], groups: {} } as never, game: '2050', kind: 'manual', players, now: new Date(0), build: null });
    expect((save.start as unknown as { slots: SkirmishSlotSetup[] }).slots.map((s) => s.mode)).toEqual(['aggressive', 'defensive']);
    expect(JSON.stringify(save.meta)).not.toMatch(MARKERS);
  }, 60_000);
});
