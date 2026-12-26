// The TP3 gate, page half (docs/plans/two-paths.md section 8): a third game, neither Zero Hour nor 2050, plays from engine-native data alone. content/games/test-native.json names packs
// that are the sim's synthetic skirmish ruleset and map, re-namespaced `tn.` (scripts/make-test-native.ts); nothing here is Zero Hour data, and the page learns the game only from its
// manifest and its ruleset. The sim half (the same scenario, run live and replayed from its command log) is packages/sim/tests/scenario/nativeGame.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { factionRowsOf, sideTable } from '../../../packages/client/src/content/sides';
import { PackContentSource } from '../src/data/contentSource';
import type { ReadPackFile } from '../src/data/contentSource';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const PACKS = join(ROOT, 'content', 'packs');
const manifest = JSON.parse(readFileSync(join(ROOT, 'content', 'games', 'test-native.json'), 'utf8')) as Record<string, unknown>;
const game = contentSetOf(manifest);
const readFromDisk: ReadPackFile = async (path) => new Uint8Array(readFileSync(join(PACKS, path)));
const source = () => new PackContentSource(game.label, game.layout, readFromDisk);

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) filesUnder(p, out);
    else out.push(p);
  }
  return out;
}

describe('the manifest of the test game', () => {
  it('names its own namespace and packs, offers every playable faction of its ruleset, and has no install layer', () => {
    expect(game).toMatchObject({ id: 'test-native', namespace: 'tn', layout: { rules: 'tn-rules', maps: 'tn-maps' }, sides: 'ruleset', defaultMap: 'tn.skirmish', ui: { kind: 'html' } });
    const layers = manifest.layers as Record<string, unknown>[];
    expect(layers.length).toBeGreaterThan(0);
    for (const layer of layers) {
      expect('install' in layer, 'an install layer would need a copy of another game').toBe(false);
      expect(typeof layer.pack).toBe('string');
    }
  });

  it('every pack the manifest names is on disk, and no byte of the game\'s packs or manifest names Zero Hour or the 2050 packs', () => {
    const files = [...filesUnder(join(PACKS, 'tn-rules')), ...filesUnder(join(PACKS, 'tn-maps')), join(ROOT, 'content', 'games', 'test-native.json')];
    expect(files.length).toBeGreaterThan(10);
    for (const l of manifest.layers as { pack: string }[]) expect(statSync(join(PACKS, l.pack)).isDirectory(), l.pack).toBe(true);
    const offenders = files.filter((f) => /(^|[^A-Za-z0-9_$])zh[.-]|u2050|\.big\b/.test(readFileSync(f, 'utf8')));
    expect(offenders.map((f) => f.slice(ROOT.length))).toEqual([]);
  });
});

describe('PackContentSource over the test game\'s packs', () => {
  it('reads a valid gen.rules/6 ruleset: its objects, the AI plans and the game data with its hooks', async () => {
    const rules = await source().buildRules();
    expect(Object.keys(rules).sort()).toEqual(['armors', 'commandSets', 'commands', 'crates', 'factions', 'gameData', 'locomotors', 'objectCreationLists', 'objects', 'sciences', 'skirmishAi', 'specialPowers', 'upgrades', 'weapons'].filter((k) => k in rules));
    expect(rules['objects']!.entries.length).toBeGreaterThan(50);
    expect(rules['skirmishAi']!.entries.length).toBeGreaterThanOrEqual(2);
    const gd = rules['gameData']!.entries[0] as { hooks: Record<string, string | null> };
    expect(gd.hooks.nationalismUpgrade).toBe('tn.Upgrade_Nationalism'); // a hook names an id of this game
    for (const kind of ['objects', 'factions', 'skirmishAi']) for (const e of rules[kind]!.entries as { id: string }[]) expect(e.id.startsWith('tn.'), `${kind} ${e.id}`).toBe(true);
  });

  it('refuses a ruleset file that is not valid', async () => {
    const broken: ReadPackFile = async (path) => (path.endsWith('/weapons.json') ? new TextEncoder().encode(JSON.stringify({ schema: 'gen.rules/6', kind: 'weapons', entries: [{ id: 'tn.Bad' }] })) : readFromDisk(path));
    await expect(new PackContentSource('t', game.layout, broken).buildRules()).rejects.toThrow(/weapons.json is invalid/);
  });

  it('lists its maps and hands the sim a sim map; it has no art, and says so', async () => {
    const s = source();
    const index = await s.mapIndex();
    expect(index.maps.map((m) => m.id)).toEqual(['tn.skirmish']);
    const input = await s.mapForSim('tn.skirmish');
    expect('simMap' in input && input.simMap.waypoints!.some((w) => w.name === 'player1Start')).toBe(true);
    await expect(s.mapForSim('tn.nope')).rejects.toThrow(/no map "tn.nope"/);
    await expect(s.loadUnit('tn.Tank')).rejects.toThrow(/no art/);
    expect(await s.skinDoc()).toBeNull();
  });

  it('its sides come from its ruleset: the playable factions, labelled, each in its army', async () => {
    const rules = await source().buildRules();
    const sides = sideTable(game.sides, factionRowsOf(rules['factions']!.entries));
    expect(sides.map(([key, s]) => [key, s.family])).toEqual([['tn.AiChina', 'china'], ['tn.AiUsa', 'usa'], ['tn.FactionChina', 'china'], ['tn.FactionUsa', 'usa']]);
  });
});

describe('a world that is not a skirmish', () => {
  async function playersOf(named: readonly string[] | undefined): Promise<string[]> {
    const s = source();
    const input = await s.mapForSim('tn.skirmish');
    const host = new SimHost({ now: () => 0 }, () => undefined);
    host.handle({ t: 'init', setup: { kind: 'rules', seed: 1, files: await s.buildRules(), spawns: [], ...('simMap' in input ? { simMap: input.simMap } : {}), ...(named === undefined ? {} : { players: named }) } });
    return host.currentWorld!.players.filter((p) => p.index > 0).map((p) => p.faction);
  }

  it('takes the factions the setup names for player 1 and player 2', async () => {
    expect(await playersOf(['tn.FactionChina', 'tn.FactionUsa'])).toEqual(['tn.FactionChina', 'tn.FactionUsa']);
  });

  it('without names, the first two playable factions of the ruleset: no Zero Hour faction is assumed', async () => {
    expect(await playersOf(undefined)).toEqual(['tn.AiChina', 'tn.AiUsa']);
  });
});

describe('the game played through the page\'s sim host', () => {
  /** Runs the AI-versus-AI skirmish for `ticks` ticks and returns the world hash every 30 ticks, with the host's last `ready` message and what the AIs did. */
  async function play(ticks: number) {
    const s = source();
    const files = await s.buildRules();
    const input = await s.mapForSim('tn.skirmish');
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0 }, (m) => { messages.push(m); });
    const setup: SimSetup = {
      kind: 'rules', seed: 71, files, spawns: [], ...('simMap' in input ? { simMap: input.simMap } : {}),
      skirmish: {
        faction: 'tn.AiUsa', start: 1, opponent: { kind: 'none' },
        slots: [{ kind: 'ai', difficulty: 'normal', faction: 'tn.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'tn.AiChina', color: 1, start: 2 }],
      },
    };
    host.handle({ t: 'init', setup });
    const hashes: string[] = [];
    for (let i = 1; i <= ticks; i++) {
      host.stepOnce();
      if (i % 30 === 0) hashes.push(host.currentWorld!.hash());
    }
    const world = host.currentWorld!;
    const produced = [...world.objects()].filter((o) => o.template.id.startsWith('tn.') && o.owner !== 0).length;
    return { hashes, messages, produced, tick: world.tick, ids: [...world.objects()].map((o) => o.template.id) };
  }

  it('starts two AI players on the engine-native map, builds up, and stays deterministic: two runs give the same hash at every 30th tick', async () => {
    const a = await play(3600);
    const b = await play(3600);
    expect(a.tick).toBe(3600);
    expect(a.hashes).toHaveLength(120);
    expect(new Set(a.hashes).size).toBeGreaterThan(100); // the world changes: a run that stood still would repeat one hash
    expect(b.hashes).toEqual(a.hashes);
    const ready = a.messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready')!;
    expect(ready.skirmish?.players.map((p) => [p.faction, p.kind, p.controller])).toEqual([['tn.AiUsa', 'ai', true], ['tn.AiChina', 'ai', true]]);
    // beyond each side's start building and dozer, the AIs have trained and built
    expect(a.ids.filter((id) => id === 'tn.Dozer').length).toBeGreaterThanOrEqual(2);
    expect(a.produced).toBeGreaterThan(16); // the four it starts with, plus what it built and trained (20 on this seed)
    expect(a.messages.filter((m) => m.t === 'error')).toEqual([]);
  });
});
