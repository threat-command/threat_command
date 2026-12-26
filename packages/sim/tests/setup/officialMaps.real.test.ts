// Every official Zero Hour skirmish map on solar.io's stock import: after `spawnMapObjects` and `startSkirmish` (what the game's sim host does) the map's supply
// sources exist as sim objects and a supply dock lies near every start. "Near" is the layout EA drew: the nearest dock is 175 to 722 units from the start building
// on the 64 maps (a command center sees 300), so the bound here is 800; a dock that never reached the sim, or moved, breaks it. Skipped without the pack.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, realParts, rulesetFromFiles, skirmishPlayerSetups, spawnMapObjects, startSkirmish } from '../../src';
import { PACKS_DIR, loadStockMap, stockMapAvailable } from '../fixtures/stock';

const have = stockMapAvailable('tournament-desert');
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no zh-rules and zh-maps pack under ${PACKS_DIR} (GEN_MAPS_PACKS)`);
const rules = (kind: string): { entries: { id: string; kinds: string[] }[] } => JSON.parse(readFileSync(join(PACKS_DIR, 'zh-rules', 'rules', `${kind}.json`), 'utf8')) as { entries: { id: string; kinds: string[] }[] };
const FILES = ['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData'];

describe.skipIf(!have)('official maps: supply near every start', () => {
  it('every official skirmish map has all its supply sources in the sim and a supply dock within 800 units of each start', async () => {
    const index = JSON.parse(readFileSync(join(PACKS_DIR, 'zh-maps', 'maps.json'), 'utf8')) as { maps: { id: string; players: number; skirmish: boolean }[] };
    const files = Object.fromEntries(FILES.map((k) => [k, rules(k)]));
    const content = compileContent(rulesetFromFiles(files));
    const isSource = new Set(rules('objects').entries.filter((o) => o.kinds.includes('supplySource')).map((o) => o.id));
    const bad: string[] = [];
    let starts = 0;
    let maps = 0;
    for (const m of index.maps.filter((x) => x.skirmish)) {
      const { map, doc } = await loadStockMap(m.id.replace(/^zh\./, ''));
      const parts = realParts(map, content);
      const slots = Array.from({ length: m.players }, (_, i) => ({ index: i + 1, faction: 'zh.FactionAmerica', color: i + 1 }));
      const world = createSim({ seed: 1, content: parts.content ?? content, map, players: skirmishPlayerSetups(content, slots), factories: parts.factories, services: parts.services });
      parts.bind?.(world);
      spawnMapObjects(world, map);
      const started = startSkirmish(world, slots.map((s) => ({ player: s.index, faction: s.faction, start: s.index })));
      const sources = world.objects().filter((o) => o.template.kinds.includes('supplySource'));
      const placed = doc.objects.filter((o) => isSource.has(o.object)).length;
      if (sources.length !== placed) bad.push(`${m.id}: ${sources.length} supply sources in the sim, ${placed} placed in the map`);
      const docks = sources.filter((o) => o.template.id === 'zh.SupplyDock');
      for (const s of started) {
        const b = world.get(s.building as number)!;
        const nearest = Math.min(...docks.map((o) => Math.hypot(o.pos.x - b.pos.x, o.pos.y - b.pos.y)));
        if (!(nearest <= 800)) bad.push(`${m.id}: start of player ${s.player}: nearest dock ${Math.round(nearest)}`);
        starts++;
      }
      maps++;
    }
    expect(bad).toEqual([]);
    expect(maps).toBe(64);
    expect(starts).toBe(index.maps.reduce((n, m) => n + m.players, 0));
  }, 600_000);
});
