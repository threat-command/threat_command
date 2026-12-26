// FI-5d (docs/components/tap.md "Events", done-when T5) on the real 2050 ruleset and the real sim host: an enemy Tap that no detector of the person has found reaches nothing the client
// is sent (no event, no snapshot object, no UI fact, no 'tap' money reason); once the person's detector marks it, the UI facts name the structure and `tapDetected` is told. And the
// tapper's own side: its Tap is in its facts and its `tapPlaced` is told.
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

/** You (player 1) against player 2, a generated 2-player map, plenty of cash. */
async function game(factions: [string, string]): Promise<SimSetup> {
  const palette = loadPalette('u2050');
  const roadTypes = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
  const settings = {
    schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 4243, players: 2, size: 'S', biome: 'u2050.temperate', symmetry: 'auto',
    relief: 50, plateaus: 1, cliffs: 40, water: 'none', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3,
  } as MapGenSettingsV0;
  const c = await compile(generateMap({ settings, palette, biome: loadBiome('u2050.temperate'), version: '1.3.0' }), { palette, roadTypes });
  const map = { map: c.map, heights: c.heights, cliffs: c.cliffs } as unknown as MapPackInput;
  // both seats are people (no AI moves anything), so the only actors are the ones this test orders
  const slots: SkirmishSlotSetup[] = factions.map((faction, i) => ({ kind: 'human', difficulty: null, faction, color: i, start: i + 1 }));
  return { kind: 'rules', seed: 61, files: readU2050Rules(), spawns: [], map, skirmish: { faction: factions[0], start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots } };
}

function host() {
  const posted: FromSim[] = [];
  return { h: new SimHost({ debugCommands: true, now: () => 0 }, (m) => void posted.push(m)), posted };
}
type World = NonNullable<SimHost['currentWorld']>;
const tapOf = (o: SimObject): { building: number; marked: boolean } | undefined => o.components.find((c) => c.type === 'tap') as unknown as { building: number; marked: boolean } | undefined;

/** Spawns `template` for `owner` beside `near` and returns it (a debug command, as the dev QA hooks send it). */
function spawn(h: SimHost, template: string, owner: number, at: { x: number; y: number }): SimObject {
  const w = h.currentWorld as World;
  const before = new Set(w.objects().map((o) => o.id));
  h.handle({ t: 'command', command: { type: 'debug.spawn', player: owner, template, owner, pos: { x: at.x, y: at.y, z: 0 }, yaw: 0 } });
  h.stepOnce();
  const made = w.objects().find((o) => !before.has(o.id) && o.template.id === template);
  expect(made, template).toBeDefined();
  return made as SimObject;
}

/** The headquarters `player` starts with. */
const hqOf = (w: World, player: number): SimObject => w.objects().find((o) => o.owner === player && o.template.kinds.includes('structure') && o.template.kinds.includes('commandCenter')) as SimObject;

/** Orders `hacker` into `target` and steps until it is inside (at most 40 s). */
function tapInto(h: SimHost, hacker: SimObject, target: SimObject): void {
  h.handle({ t: 'command', command: { type: 'enterAndCollide', player: hacker.owner, objects: [hacker.id], target: target.id, kind: 'tap' } });
  for (let i = 0; i < 1200 && tapOf(hacker)?.building !== target.id; i++) h.stepOnce();
  expect(tapOf(hacker)?.building, 'the hacker is inside').toBe(target.id);
}

/** Everything the client was sent since `from`, the snapshots decoded for the person (a decoder reads every snapshot from the first: the template table is sent once). */
function sent(posted: FromSim[], from: number) {
  const dec = createSnapshotDecoder();
  const snaps: ReturnType<typeof dec.decode>[] = [];
  const ticks: Extract<FromSim, { t: 'tick' }>[] = [];
  posted.forEach((m, i) => {
    if (m.t !== 'tick') return;
    const snap = dec.decode(m.buffer);
    if (i >= from) { snaps.push(snap); ticks.push(m); }
  });
  const uis = posted.slice(from).filter((m): m is Extract<FromSim, { t: 'ui' }> => m.t === 'ui').map((m) => m.ui);
  return { ticks, uis, snaps, events: ticks.flatMap((m) => m.events) };
}

const lastTaps = (uis: UiState[]): UiState['taps'] => uis.filter((u) => u.taps !== undefined).at(-1)?.taps;

describe('an enemy Tap in your structure', () => {
  it('unmarked, it is in nothing you are sent; marked by your detector, the facts name the structure and you are told', async () => {
    // you are Fray; a Kiln Splicer taps your Hideout, so its siphon runs every second for the whole of the unmarked stretch
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionFray', 'u2050.FactionKiln']) });
    const w = h.currentWorld as World;
    const hq = hqOf(w, YOU);
    expect(hq.template.id).toBe('u2050.Hideout');
    const splicer = spawn(h, 'u2050.Splicer', THEM, { x: hq.pos.x + 90, y: hq.pos.y });
    // the person looks at the Hideout the whole time, so the inspect answer is part of what is scanned
    const from = posted.length;
    h.handle({ t: 'select', ids: [hq.id] });
    tapInto(h, splicer, hq);
    // the walk up is in plain sight (a moving hacker is not stealthed); from the tick it is inside, nothing may name it
    const inside = posted.length;
    for (let i = 0; i < 300; i++) h.stepOnce();
    h.handle({ t: 'select', ids: [hq.id] }); // a fresh answer (the host posts one only when it changed)

    // the Tap is real and still unmarked: the sim has it and has siphoned the person's money
    expect(tapOf(splicer)).toMatchObject({ building: hq.id, marked: false });
    expect(w.objects().filter((o) => o.owner === THEM && tapOf(o)?.building === hq.id).length).toBe(1);

    const before = sent(posted, from);
    // the scan saw what the client reads
    expect(before.ticks.length).toBeGreaterThan(300);
    expect(before.uis.length).toBeGreaterThan(0);
    // no Tap event, no 'tap' money reason, and nothing names the hacker
    expect(before.events.filter((e) => e.type.startsWith('tap'))).toEqual([]);
    expect(before.events.filter((e) => e.type === 'moneyChanged' && e.reason === 'tap')).toEqual([]);
    const hidden = sent(posted, inside);
    expect(hidden.ticks.length).toBeGreaterThanOrEqual(300);
    expect(hidden.events.filter((e) => Object.values(e).includes(splicer.id))).toEqual([]);
    // the hacker inside is in no snapshot the person gets
    for (const s of hidden.snaps) expect(Array.from(s.id).includes(splicer.id)).toBe(false);
    // the UI facts: the person's side has Taps (Fray), but no marked structure and no Tap of its own
    for (const u of before.uis) if (u.taps !== undefined) expect(u.taps.marked).toEqual([]);
    expect(lastTaps(before.uis)).toMatchObject({ mine: [], marked: [], count: 0, limit: 3, effect: 'disable' });
    expect(JSON.stringify(before.uis)).not.toMatch(/"marked":\[\d/);

    // a Snoop (Fray's detector, range 200) beside the Hideout marks the Tap
    const mark = posted.length;
    spawn(h, 'u2050.Snoop', YOU, { x: hq.pos.x - 80, y: hq.pos.y });
    for (let i = 0; i < 60; i++) h.stepOnce();
    h.handle({ t: 'select', ids: [hq.id] });
    expect(tapOf(splicer)?.marked).toBe(true);
    const after = sent(posted, mark);
    expect(after.events.filter((e) => e.type === 'tapDetected')).toEqual([expect.objectContaining({ type: 'tapDetected', building: hq.id, owner: YOU, by: THEM })]);
    expect(lastTaps(after.uis)?.marked).toEqual([hq.id]);
    // marked is not seen through: the hacker is still in no snapshot and no event names it
    for (const s of after.snaps) expect(Array.from(s.id).includes(splicer.id)).toBe(false);
    expect(after.events.filter((e) => e.type !== 'tapDetected' && Object.values(e).includes(splicer.id))).toEqual([]);
  }, 120_000);
});

describe('your own Tap', () => {
  it('is in your facts, counted against the limit, and its tapPlaced is told to you', async () => {
    // you are Argent; your Cipher taps the Kiln Command Bunker
    const { h, posted } = host();
    h.handle({ t: 'init', setup: await game(['u2050.FactionArgent', 'u2050.FactionKiln']) });
    const w = h.currentWorld as World;
    const theirs = hqOf(w, THEM);
    const cipher = spawn(h, 'u2050.Cipher', YOU, { x: theirs.pos.x + 90, y: theirs.pos.y });
    const from = posted.length;
    tapInto(h, cipher, theirs);
    for (let i = 0; i < 30; i++) h.stepOnce();
    const s = sent(posted, from);
    expect(s.events.filter((e) => e.type === 'tapPlaced')).toEqual([expect.objectContaining({ building: theirs.id, by: YOU, hacker: cipher.id })]);
    expect(lastTaps(s.uis)).toMatchObject({ mine: [theirs.id], marked: [], count: 1, limit: 3, effect: 'shell' });
  }, 120_000);
});
