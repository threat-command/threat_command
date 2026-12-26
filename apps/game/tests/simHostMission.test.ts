// Campaign host (docs/plans/campaign.md section 4): a mission game's world on the page's start path. The director and the placement are stand-ins injected through `HostDeps.mission`
// (the real ones are the sim's, WU A); what is proved here is the host's part: the script players and their relations, the order (placement, then the director), `ui.mission`,
// the slot-only end-screen numbers, the save's `start.mission`, and that a game with no mission is untouched. Setup as in autopilotHuman.test.ts.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { compileMission } from '../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../packages/packs/src/mission';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import type { FromSim, SimSetup, SkirmishSlotSetup } from '../src/sim/protocol';
import { missionFactionId, missionPlayers, SimHost, slotStatsOf } from '../src/sim/simHost';
import { rulesSkirmishOf } from '../src/sim/rulesSkirmish';
import { missionStartOf } from '../src/save/missionStart';
import type { MissionDirector, MissionView, World } from '@threat-command/sim';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

const AI = { easy: 'easy', normal: 'normal', hard: 'hard' } as const;
const doc = (): MissionDoc => ({
  schema: 'gen.mission/0', id: 'probe-test', version: 1, number: '0.1', act: 0, words: 'probe-test', map: { core: 's-2p-12' },
  difficulty: { default: 'easy' }, setup: { cash: 7000, noRushMinutes: 2 },
  players: [
    { slot: 1, kind: 'human', faction: 'u2050.FactionArgent', general: '', start: 1, team: 1 },
    { slot: 2, kind: 'ai', faction: 'u2050.FactionKiln', general: '', start: 2, team: 2, level: AI },
    { slot: 3, kind: 'script', faction: 'u2050.FactionKiln', team: 2, colorOf: 2 },
  ],
  areas: [{ id: 'a', circle: [100, 100, 20] }], units: [], teams: [],
  objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
  triggers: [{ id: 'w', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'end', result: 'win' }] }, { id: 'l', when: [{ type: 'playerDefeated', player: 1 }], do: [{ type: 'end', result: 'lose' }] }],
});
const mission = (d: 'easy' | 'normal' | 'hard' = 'easy') => ({ id: 'probe-test', difficulty: d, mission: compileMission(doc(), d) });

describe('missionFactionId: a mission short key is the ruleset faction id the sim knows', () => {
  it('maps every 2050 short key to its faction id and keeps an id as it is', () => {
    expect(['argent', 'kiln', 'fray', 'null-directive'].map(missionFactionId)).toEqual(['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionNullDirective']);
    expect(missionFactionId('u2050.FactionKiln')).toBe('u2050.FactionKiln');
  });
  it('a script player named by short key gets the faction id', () => {
    const m = mission().mission;
    const short = { ...m, players: m.players.map((p) => (p.kind === 'script' ? { ...p, faction: 'null-directive' } : p)) };
    const out = missionPlayers([{ index: 1, faction: 'a', color: 2 }, { index: 2, faction: 'b', color: 1 }], short);
    expect(out[2]!.faction).toBe('u2050.FactionNullDirective');
  });
});

describe('missionPlayers (pure)', () => {
  const base = [
    { index: 1, faction: 'a', color: 2, type: 'human' as const, money: 7000 },
    { index: 2, faction: 'b', color: 1, type: 'computer' as const, money: 7000 },
  ];
  it('appends the script players in file order wearing their colorOf slot, and relates players by the mission teams', () => {
    const out = missionPlayers(base, mission().mission);
    expect(out.map((p) => [p.index, p.faction, p.color, p.type, p.money])).toEqual([[1, 'a', 2, 'human', 7000], [2, 'b', 1, 'computer', 7000], [3, 'u2050.FactionKiln', 1, 'computer', 0]]);
    const rel = (i: number) => Object.fromEntries((out[i - 1]!.relations ?? []).map((r) => [r.with, r.relation]));
    expect(rel(1)).toEqual({ 2: 'enemies', 3: 'enemies' });
    expect(rel(2)).toEqual({ 1: 'enemies', 3: 'allies' });
    expect(rel(3)).toEqual({ 1: 'enemies', 2: 'allies' });
    expect(out[2]!.difficulty).toBeUndefined();
  });
  it('refuses a setup whose slot count is not the mission slot players', () => {
    expect(() => missionPlayers(base.slice(0, 1), mission().mission)).toThrow(/2 slot players, but the setup has 1/);
  });
  it('refuses a script player coloured after something that is not a slot player', () => {
    const m = structuredClone(mission().mission);
    (m.players[2] as { colorOf: number }).colorOf = 3;
    expect(() => missionPlayers(base, m)).toThrow(/colorOf 3 is not a slot player/);
  });
  it('a script player with its own `color` wears that colour, and one with neither colorOf nor color is refused', () => {
    const m = structuredClone(mission().mission);
    m.players[2] = { slot: 3, kind: 'script', faction: 'u2050.FactionKiln', team: 2, color: 6 };
    expect(missionPlayers(base, m)[2]!.color).toBe(6);
    m.players[2] = { slot: 3, kind: 'script', faction: 'u2050.FactionKiln', team: 2 };
    expect(() => missionPlayers(base, m)).toThrow(/neither colorOf nor color/);
  });
  it('the end-screen numbers keep the slot players only in a mission game, everyone otherwise', () => {
    const rows = [{ player: 1 }, { player: 2 }, { player: 3 }];
    expect(slotStatsOf(rows, 2)).toEqual([{ player: 1 }, { player: 2 }]);
    expect(slotStatsOf(rows, null)).toEqual(rows);
  });
});

describe('rulesSkirmishOf carries the mission', () => {
  const slots: SkirmishSlotSetup[] = [{ kind: 'human', difficulty: null, faction: 'f', color: 2, start: 1 }];
  const choices = { slots, startingCash: 1, modes: [], generals: [] };
  it('passes it through; without one the block has no mission key (a plain skirmish is unchanged)', () => {
    expect(rulesSkirmishOf({ ...choices, mission: mission() }).mission).toEqual(mission());
    expect('mission' in rulesSkirmishOf(choices)).toBe(false);
  });
});

describe('save start.mission', () => {
  it('reads back what a save carries, none for a plain skirmish, and refuses a mangled one', () => {
    const m = mission('hard');
    expect(missionStartOf({ kind: '2050.skirmish', mission: JSON.parse(JSON.stringify(m)) })).toEqual(m);
    expect(missionStartOf({ kind: '2050.skirmish' })).toBeNull();
    expect(() => missionStartOf({ mission: { ...m, difficulty: 'easy' } })).toThrow(/differs/);
    expect(() => missionStartOf({ mission: { ...m, mission: { ...m.mission, schema: 'x' } } })).toThrow(/schema/);
    expect(() => missionStartOf({ mission: 'landfall' })).toThrow(/not an object/);
    expect(() => missionStartOf({ mission: { id: 'x' } })).toThrow(/shape/);
  });
});

describe('SimHost builds a mission game', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  const view = (): MissionView => ({ id: 'probe-test', objectives: [{ id: 'o', state: 'active' }], ended: null });
  /** The order of the host's calls. The world's own `setDirector` and `mission` are replaced on this instance so the test sees the host's calls and the stand-in director never runs in the kernel. */
  const standIn = () => {
    const calls: string[] = [];
    const seen: { installed: MissionDirector | null; made: MissionDirector | null; ownedAtPlace: number } = { installed: null, made: null, ownedAtPlace: 0 };
    const deps = {
      place(w: World) {
        calls.push('place');
        seen.ownedAtPlace = w.objects().filter((o) => o.owner === 1).length;
        const world = w as { setDirector?: unknown; mission?: unknown };
        { world.setDirector = (d: MissionDirector | null) => { calls.push('setDirector'); seen.installed = d; }; world.mission = () => view(); }
      },
      createDirector(): MissionDirector { calls.push('createDirector'); seen.made = { step: () => undefined, writeHash: () => undefined }; return seen.made; },
    };
    return { deps, calls, seen };
  };

  const start = async (m: ReturnType<typeof mission> | undefined, deps?: ReturnType<typeof standIn>['deps']) => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0, ...(deps === undefined ? {} : { mission: deps }) }, (x) => { messages.push(x); });
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln').map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'easy' as const, faction: s.faction, color: s.color, start: s.start }));
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: { faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, ...(m === undefined ? {} : { mission: m }) },
    };
    host.handle({ t: 'init', setup });
    return { host, world: host.currentWorld!, messages, ready: messages.find((x): x is Extract<FromSim, { t: 'ready' }> => x.t === 'ready')! };
  };
  const lastUi = (messages: FromSim[]) => [...messages].reverse().find((x): x is Extract<FromSim, { t: 'ui' }> => x.t === 'ui')!;

  it('places the mission after the start, installs the director on the same world, adds the script player and sends ui.mission', async () => {
    const s = standIn();
    const { host, world, messages, ready } = await start(mission(), s.deps);
    expect(messages.filter((x) => x.t === 'error')).toEqual([]);
    expect(s.calls).toEqual(['place', 'createDirector', 'setDirector']);
    expect(s.seen.ownedAtPlace).toBeGreaterThan(0); // startSkirmish had already made slot 1's start
    expect(s.seen.installed).toBe(s.seen.made);
    expect(world.players.length).toBe(4); // neutral + 2 slots + 1 script player
    expect([1, 2, 3].map((i) => [world.players[i]!.faction, world.players[i]!.type])).toEqual([['u2050.FactionArgent', 'human'], ['u2050.FactionKiln', 'computer'], ['u2050.FactionKiln', 'computer']]);
    expect(world.relationship(2, 3)).toBe('allies');
    expect(world.relationship(1, 3)).toBe('enemies');
    expect(world.relationship(3, 1)).toBe('enemies');
    // the page's ready message lists the slot players only; the script player has no start and no controller
    expect(ready.skirmish?.players.map((p) => p.player)).toEqual([1, 2]);
    expect(world.objects().filter((o) => o.owner === 3)).toEqual([]);
    host.stepOnce();
    expect(lastUi(messages).ui.mission).toEqual(view());
  }, 180_000);

  it('a game with no mission never calls the mission seam, adds no player and sends no ui.mission', async () => {
    const s = standIn();
    const { host, world, messages } = await start(undefined, s.deps);
    expect(s.calls).toEqual([]);
    expect(world.players.length).toBe(3); // neutral + 2 slots
    host.stepOnce();
    expect('mission' in lastUi(messages).ui).toBe(false);
  }, 180_000);
});

describe('SimHost builds a one-slot bare mission (the real director)', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  const bareDoc = (): MissionDoc => ({
    schema: 'gen.mission/0', id: 'bare-test', version: 1, number: '0.2', act: 0, words: 'bare-test', map: { core: 's-2p-12' },
    difficulty: { default: 'easy' }, setup: { cash: 0 },
    players: [
      { slot: 1, kind: 'human', faction: 'u2050.FactionArgent', general: '', start: 1, team: 1, base: 'none' },
      { slot: 2, kind: 'script', faction: 'u2050.FactionKiln', team: 2, color: 5 },
    ],
    areas: [{ id: 'strike', circle: [1400, 1400, 60] }],
    units: [{ team: 'strike', owner: 1, at: 'strike', units: [{ template: 'u2050.Warden', count: 2 }] }],
    teams: [], objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
    triggers: [{ id: 'lost', when: [{ type: 'teamDestroyed', team: 'strike' }], do: [{ type: 'end', result: 'lose' }] }],
  });

  const startBare = async () => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0, debugCommands: true }, (x) => { messages.push(x); });
    const slots: SkirmishSlotSetup[] = [{ kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 1, start: 1 }];
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: { faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 0, slots, mission: { id: 'bare-test', difficulty: 'easy', mission: compileMission(bareDoc(), 'easy') } },
    };
    host.handle({ t: 'init', setup });
    return { host, world: host.currentWorld!, messages, ready: messages.find((x): x is Extract<FromSim, { t: 'ready' }> => x.t === 'ready')! };
  };

  it('starts with no base, the camera on the strike group, the script player in its own colour; a loss ends the game with cause mission and stats for slot 1 only', async () => {
    const { host, world, messages, ready } = await startBare();
    expect(messages.filter((x) => x.t === 'error')).toEqual([]);
    expect(ready.skirmish?.players.map((p) => [p.player, p.building, p.units])).toEqual([[1, null, []]]);
    expect(ready.skirmish?.focus).toEqual({ x: 1400, y: 1400 });
    expect(world.players.length).toBe(3); // neutral + the slot + the script player
    expect(world.players[2]!.color).toBe(5);
    const mine = world.objects().filter((o) => o.owner === 1);
    expect(mine.map((o) => o.template.id)).toEqual(['u2050.Warden', 'u2050.Warden']); // no start building, no start units: the strike group only
    world.enqueue({ type: 'debug.kill', player: 1, objects: mine.map((o) => o.id) });
    for (let i = 0; i < 90 && !messages.some((m) => m.t === 'gameOver'); i++) host.stepOnce();
    const over = messages.find((m): m is Extract<FromSim, { t: 'gameOver' }> => m.t === 'gameOver')!;
    expect(over).toBeDefined();
    expect([over.over, over.winners, over.cause]).toEqual([true, [], 'mission']);
    expect(over.stats.map((r) => r.player)).toEqual([1]);
  }, 180_000);
});
