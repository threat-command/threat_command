// The Easy help in a mixed match (solar.io, 2026-12-12: "Only against the Easy AI itself"), on the real 2050 rules: a match of the person (player 1), an Easy AI and a Hard AI, built by the
// page's own `rulesSkirmishOf` and played by the sim host. The person's damage dealt and damage taken factors apply against the Easy AI's units and not against the Hard AI's, in both
// directions. Expected numbers are typed by hand: a hit of 100 (armour-piercing) lands as 60 on an HQ in a match without handicaps (the control test), and is then changed by the
// person's Easy row (x1.5 dealt, / 2 taken) and by the AI's own ladder handicap (Easy 0.9 and Hard 1.08 on damage and armour, `aiAssistFor`, untouched by this change).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { makeDamageInfo } from '../../../packages/sim/src/combat/damage';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import { rulesSkirmishOf } from '../src/sim/rulesSkirmish';
import { SimHost } from '../src/sim/simHost';
import type { SimSetup, SkirmishSlotSetup } from '../src/sim/protocol';
import type { SimObject } from '@threat-command/sim';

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

const slotsOf = (levels: readonly ('easy' | 'normal' | 'hard')[], teams: readonly number[] = []): SkirmishSlotSetup[] => [
  { kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 1, start: 1, ...(teams[0] === undefined ? {} : { team: teams[0] }) },
  ...levels.map((difficulty, i) => ({ kind: 'ai' as const, difficulty, faction: 'u2050.FactionKiln', color: i + 2, start: i + 2, ...(teams[i + 1] === undefined ? {} : { team: teams[i + 1] }) })),
];

describe('the Easy help is aimed at the Easy AI alone (real 2050 rules, one Easy and one Hard AI)', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-4p-22');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  /** For each [shooter, victim] pair of players: the health the victim's first body-carrying object loses from a hit of 100 (armour-piercing) by the shooter's first one. */
  async function hits(slots: SkirmishSlotSetup[], pairs: readonly (readonly [number, number])[]): Promise<number[]> {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const host = new SimHost({ now: () => 0 }, () => undefined);
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: rulesSkirmishOf({ slots, startingCash: 10000, modes: game.modes }),
    };
    host.handle({ t: 'init', setup });
    const world = host.currentWorld!;
    const first = (owner: number): SimObject => world.objects().filter((o) => o.owner === owner && o.slots.body !== undefined).sort((a, b) => a.id - b.id)[0]!;
    return pairs.map(([shooter, victim]) => {
      const src = first(shooter);
      const target = first(victim);
      const before = target.slots.body!.health;
      target.slots.body!.attemptDamage(makeDamageInfo({ source: src.id, sourcePlayer: shooter, damageType: 'armorPiercing', amount: 100 }));
      return before - target.slots.body!.health;
    });
  }

  it('control, two Normal AIs (no handicap anywhere): a hit of 100 lands as 60 in both directions', async () => {
    expect(await hits(slotsOf(['normal', 'normal']), [[1, 2], [2, 1], [1, 3], [3, 1]])).toEqual([60, 60, 60, 60].map((x) => expect.closeTo(x, 6)));
  }, 120_000);

  it('Easy AI is player 2 and Hard AI player 3: the person\'s help counts against player 2 only, in both directions', async () => {
    const [toEasy, fromEasy, toHard, fromHard] = await hits(slotsOf(['easy', 'hard']), [[1, 2], [2, 1], [1, 3], [3, 1]]);
    expect(toEasy).toBeCloseTo(100, 6); // 60 x 1.5 (person's damage against the Easy AI) / 0.9 (the Easy AI's own armour handicap)
    expect(fromEasy).toBeCloseTo(27, 6); // 60 x 0.9 (the Easy AI's own damage handicap) / 2 (person's armour against the Easy AI)
    expect(toHard).toBeCloseTo(55.5556, 3); // 60 / 1.08: no help against the Hard AI
    expect(fromHard).toBeCloseTo(64.8, 6); // 60 x 1.08: no help against the Hard AI
  }, 120_000);

  it('with the Hard AI first the rows follow the player numbers, not the order of levels', async () => {
    const [toHard, fromHard, toEasy, fromEasy] = await hits(slotsOf(['hard', 'easy']), [[1, 2], [2, 1], [1, 3], [3, 1]]);
    expect([toHard, fromHard].map((x) => Math.round(x * 1000) / 1000)).toEqual([55.556, 64.8]);
    expect([toEasy, fromEasy].map((x) => Math.round(x * 1000) / 1000)).toEqual([100, 27]);
  }, 120_000);

  it('an Easy AI on the person\'s team gives no help against the Hard enemy', async () => {
    const [toHard, fromHard] = await hits(slotsOf(['easy', 'hard'], [1, 1, 2]), [[1, 3], [3, 1]]);
    expect(toHard).toBeCloseTo(55.5556, 3);
    expect(fromHard).toBeCloseTo(64.8, 6);
  }, 120_000);
});
