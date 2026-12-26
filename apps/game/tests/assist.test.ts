// The 2050 Easiest level on the client side (docs/plans/EASIER_DIFFICULTY_2026-11-08.md): `assistFor` aims the human's bonuses at the Easy-class AIs that are its enemies, and the sim host
// plays Easiest as Easy's AI with the bonuses on player 1.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import type { AiLevel } from '../../../packages/client/src/ui/skirmishSetup';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { aiAssistFor, assistFor } from '../src/ui/theme2050/modeView';
import { SimHost } from '../src/sim/simHost';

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

const ai = (difficulty: AiLevel) => ({ kind: 'ai' as const, difficulty });
const you = { kind: 'human' as const, difficulty: null };

const ONE = { income: 1, buildTime: 1, armor: 1, damage: 1, range: 1, sight: 1 };
const EASIEST_ROW = { income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 };
const EASY_ROW = { income: 2, buildTime: 1.5, armor: 2, damage: 1.5, range: 1, sight: 1 };
const allied = (difficulty: AiLevel, team: number) => ({ kind: 'ai' as const, difficulty, team });

describe('assistFor: the human\'s help is aimed at the Easy-class AIs that are its enemies', () => {
  it('Medium and Hard only: nothing (undefined, so the setup is what it was)', () => {
    expect(assistFor([you, ai('normal'), ai('hard')])).toBeUndefined();
    expect(assistFor([you])).toBeUndefined();
  });
  it('every enemy AI at one Easy-class level: exactly the match-wide object of before, no per-enemy table', () => {
    expect(assistFor([you, ai('easy')])).toStrictEqual({ human: EASY_ROW, smallTeams: [2], teamSizePct: 70 });
    expect(assistFor([you, ai('easy'), ai('easy'), ai('easy')])).toStrictEqual({ human: EASY_ROW, smallTeams: [2, 3, 4], teamSizePct: 70 });
    expect(assistFor([you, ai('easiest')])).toStrictEqual({ human: EASIEST_ROW, smallTeams: [2], teamSizePct: 70 });
    expect(assistFor([you, ai('easiest'), ai('easiest')])).toStrictEqual({ human: EASIEST_ROW, smallTeams: [2, 3], teamSizePct: 70 });
  });
  it('Easy beside Hard: the Easy fight factors against the Easy AI only, and no income, build time, range or sight', () => {
    expect(assistFor([you, ai('hard'), ai('easy')])).toStrictEqual({ human: { ...ONE, versus: [{ player: 3, armor: 2, damage: 1.5 }] }, smallTeams: [3], teamSizePct: 70 });
    expect(assistFor([you, ai('easiest'), ai('normal')])).toStrictEqual({ human: { ...ONE, versus: [{ player: 2, armor: 4, damage: 2 }] }, smallTeams: [2], teamSizePct: 70 });
  });
  it('Easiest beside Easy: each at its own fight factors, the rest from Easy (the strongest enemy)', () => {
    expect(assistFor([you, ai('easiest'), ai('easy')])).toStrictEqual({
      human: { income: 2, buildTime: 1.5, armor: 1, damage: 1, range: 1, sight: 1, versus: [{ player: 2, armor: 4, damage: 2 }, { player: 3, armor: 2, damage: 1.5 }] },
      smallTeams: [2, 3], teamSizePct: 70,
    });
  });
  it('an Easy-class AI on the person\'s team gives nothing, but still builds small teams', () => {
    expect(assistFor([{ ...you, team: 1 }, allied('easy', 1), allied('hard', 2)])).toStrictEqual({ smallTeams: [2], teamSizePct: 70 });
    expect(assistFor([{ ...you, team: 1 }, allied('easiest', 1), allied('normal', 2), allied('normal', 2)])).toStrictEqual({ smallTeams: [2], teamSizePct: 70 });
  });
  it('an ally of another level does not change the help against Easy enemies', () => {
    expect(assistFor([{ ...you, team: 1 }, allied('easiest', 1), allied('easy', 2), allied('easy', 2)])).toStrictEqual({ human: EASY_ROW, smallTeams: [2, 3, 4], teamSizePct: 70 });
  });
  it('team 0 is no team: an AI with team 0 is an enemy, as are two AIs that share a number the person does not', () => {
    expect(assistFor([{ ...you, team: 0 }, { ...ai('easy'), team: 0 }])).toStrictEqual({ human: EASY_ROW, smallTeams: [2], teamSizePct: 70 });
    expect(assistFor([{ ...you, team: 1 }, allied('easy', 2), allied('easy', 2)])).toStrictEqual({ human: EASY_ROW, smallTeams: [2, 3], teamSizePct: 70 });
  });
});

describe('the sim host plays an Easiest 2050 match', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  it('gives player 1 the Easiest assist, runs the AI as Easy, and reports Easiest to the client', async () => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0 }, (m) => { messages.push(m); });
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln').map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'easiest' as const, faction: s.faction, color: s.color, start: s.start }));
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: { faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, ...(assistFor(slots) === undefined ? {} : { assist: assistFor(slots)! }) },
    };
    host.handle({ t: 'init', setup });
    const world = host.currentWorld!;
    expect(world.players[1]!.assist).toEqual({ income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 });
    expect(world.players[2]!.assist).toBeNull();
    expect(world.players[2]!.difficulty).toBe('easy');
    const ready = messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready')!;
    expect(ready.skirmish?.players.map((p) => p.difficulty)).toEqual([null, 'easiest']);
    expect(messages.filter((m) => m.t === 'error')).toEqual([]);
    const before = world.hash();
    for (let i = 0; i < 300; i++) host.stepOnce();
    expect(world.hash()).not.toBe(before);
    expect(world.hash()).not.toBe(1380316108); // the Medium match's tick-300 hash (assistMediumHash.test.ts)
  }, 120_000);
});

describe('aiAssistFor: the AI ladder handicap', () => {
  it('Easy and Easiest slots are handicapped, Hard gets a bonus, Medium and the human get nothing', () => {
    expect(aiAssistFor([you, ai('normal'), ai('hard'), ai('easy'), ai('easiest')])).toEqual([
      { player: 3, assist: { income: 1, buildTime: 1.08, armor: 1.08, damage: 1.08, range: 1, sight: 1 } },
      { player: 4, assist: { income: 1, buildTime: 0.9, armor: 0.9, damage: 0.9, range: 1, sight: 1 } },
      { player: 5, assist: { income: 1, buildTime: 0.9, armor: 0.9, damage: 0.9, range: 1, sight: 1 } },
    ]);
  });
  it('a Medium-only match has none (undefined)', () => {
    expect(aiAssistFor([you, ai('normal')])).toBeUndefined();
  });
});
