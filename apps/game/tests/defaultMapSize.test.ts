// Generated maps default to a size that suits the player count (solar.io, 2026-10-23: "default to larger maps by player count"): 2 players Medium (2,800 units), 3 or 4 Large (3,600), 5 to 8 Huge
// (4,800). The player can still choose; the generator's own default (Small) is untouched. The same rule serves the 2050 skirmish setup, the editor's Generate screen and `?game=2050`.
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { resolveSettings } from '../../../packages/mapkit/src/generate/frame';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { defaultForm, defaultSizeFor, settingsOf, withPlayers } from '../src/editor/ui/generate';
import { SIZES } from '../src/editor/ui/library';
import { defaultGenerate } from '../src/ui/theme2050/screens/setup';
import { bundledRulesFiles, startNative2050 } from '../src/games/native2050';
import { UrlMapPackSource } from '../src/games/placeholder2050';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const extent = (id: string): number => SIZES.find((s) => s.id === id)!.extent;

describe('the default size by player count', () => {
  it('is Medium for 2, Large for 3 and 4, Huge for 5 to 8, in world units 2,800, 3,600 and 4,800', () => {
    const table = [2, 3, 4, 5, 6, 7, 8].map((n) => [n, defaultSizeFor(n), extent(defaultSizeFor(n))]);
    expect(table).toEqual([[2, 'M', 2800], [3, 'L', 3600], [4, 'L', 3600], [5, 'XL', 4800], [6, 'XL', 4800], [7, 'XL', 4800], [8, 'XL', 4800]]);
  });

  it('the generator itself still defaults to Small, so a committed map\'s lineage and a bare request are unchanged', () => {
    expect(resolveSettings({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 1 }).size).toBe('S');
  });

  it('the editor\'s Generate form and the 2050 setup start on Medium for the two players they open with, and ask the generator for it', () => {
    expect(defaultForm(1, 'u2050.temperate')).toMatchObject({ players: 2, size: 'M' });
    expect(settingsOf(defaultForm(1, 'u2050.temperate')).size).toBe('M');
    const pick = defaultGenerate();
    expect(pick.source).toBe('generate');
    expect(pick.source === 'generate' && pick.form).toMatchObject({ players: 2, size: 'M' });
  });

  it('a new player count brings its size, unless the player picked another: 2 to 4 players Large, 4 to 8 Huge, a chosen Small stays Small while it has room', () => {
    const two = defaultForm(1, 'b');
    const four = withPlayers(two, 4);
    expect([four.players, four.size]).toEqual([4, 'L']);
    expect(withPlayers(four, 8).size).toBe('XL');
    expect(withPlayers(withPlayers(four, 8), 2).size).toBe('M');
    expect(withPlayers({ ...two, size: 'S' }, 4).size).toBe('S');
    expect(withPlayers({ ...four, size: 'M' }, 8).size).toBe('XL'); // Medium has no room for 8, so the size grows
    expect(settingsOf(four).size).toBe('L');
  });
});

const manifest = JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>;
const game = contentSetOf(manifest);
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

describe('?game=2050 asks for the size that suits the players', () => {
  async function run(query: string): Promise<{ settings: Record<string, unknown>; id: string }> {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const c = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
    const result = { id: c.id, map: c.map, look: c.look, files: c.packFiles({ deflate: (b: Uint8Array) => b }), heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash, aiPaths: [], aiIssues: [], ms: { generate: 1, compile: 1 } };
    const calls: { settings: Record<string, unknown>; id: string }[] = [];
    const host = { altSkins: null as unknown as null, beginRulesSkirmishOn: async () => undefined, showMapIdentity: () => undefined };
    const skins = { label: 't', alias: {}, load: async () => { throw new Error('x'); } };
    const deps = { rulesPack: new UrlMapPackSource(bundledRulesFiles(), diskFetch), skinPack: new UrlMapPackSource({}, diskFetch), set: game, generate: async (s: unknown, _p: string, id: string) => { calls.push({ settings: s as Record<string, unknown>, id }); return result; } };
    await startNative2050(host as never, new URLSearchParams(query), skins, deps as never);
    return calls[0]!;
  }

  it('two players by default: Medium', async () => { expect((await run('game=2050')).settings['size']).toBe('M'); }, 60_000);
  it('four players named in &mapsettings=: Large', async () => { expect((await run('game=2050&mapsettings={"players":4}')).settings['size']).toBe('L'); }, 60_000);
  it('six players: Huge', async () => { expect((await run('game=2050&mapsettings={"players":6}')).settings['size']).toBe('XL'); }, 60_000);
  it('?mapsize=S still wins, and so does a size inside &mapsettings=', async () => {
    expect((await run('game=2050&mapsize=S&mapsettings={"players":6}')).settings['size']).toBe('S');
    expect((await run('game=2050&mapsettings={"players":6,"size":"M"}')).settings['size']).toBe('M');
  }, 60_000);
  it('the map id names the size, so a Medium and a Large map of one seed are two maps', async () => {
    expect((await run('game=2050&mapseed=5')).id).toBe('u2050.seed-5-m');
    expect((await run('game=2050&mapseed=5&mapsettings={"players":4}')).id).toMatch(/^u2050\.seed-5-l-/);
  }, 60_000);
});
