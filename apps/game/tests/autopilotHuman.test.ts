// `&autopilotHuman=1` (QA): the sim host lets a controller play the human slot while it stays a human player with its assist (the 2050 Easiest/Easy bonuses stay provable under autopilot).
// Setup as in assist.test.ts.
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
import { assistFor } from '../src/ui/theme2050/modeView';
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


// `&autopilotHuman=1` (QA): the controller plays the human slot, which stays a human player in the sim and keeps the Easiest/Easy assist. Without it an autopilot slot is a computer player.
describe('autopilot on the human slot', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  const start = async (autopilotHuman: boolean) => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0 }, (m) => { messages.push(m); });
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln').map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'easiest' as const, faction: s.faction, color: s.color, start: s.start }));
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: { faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, autopilot: 'easy', ...(autopilotHuman ? { autopilotHuman: true } : {}), ...(assistFor(slots) === undefined ? {} : { assist: assistFor(slots)! }) },
    };
    host.handle({ t: 'init', setup });
    return { host, world: host.currentWorld!, ready: messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready')!, messages };
  };

  it('autopilotHuman: player 1 stays a human player with the Easiest assist, a controller plays it, and it builds', async () => {
    const { host, world, ready, messages } = await start(true);
    expect(world.players[1]!.type).toBe('human');
    expect(world.players[1]!.assist).toEqual({ income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 });
    expect(ready.skirmish?.players.map((p) => [p.kind, p.controller])).toEqual([['human', true], ['ai', true]]);
    const owned = () => world.objects().filter((o) => o.owner === 1).length;
    const before = owned();
    for (let i = 0; i < 1800; i++) host.stepOnce();
    expect(owned()).toBeGreaterThan(before);
    expect(messages.filter((m) => m.t === 'error')).toEqual([]);
  }, 180_000);

  it('without it the autopilot slot is a computer player, as before', async () => {
    const { world, ready } = await start(false);
    expect(world.players[1]!.type).toBe('computer');
    expect(world.players[1]!.assist).toEqual({ income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 });
    expect(ready.skirmish?.players[0]?.controller).toBe(true);
  }, 120_000);
});
