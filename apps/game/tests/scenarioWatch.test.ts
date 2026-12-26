// `?game=2050&scenario=<id>` (FI-9): the sim host runs a 2050 scenario at full speed, then plays its ticks back through the pump like a live game, and posts the result after the last tick.
// Before this the page's 2050 start ignored `scenario`, and a `{ ref }` scenario could not be built at all.
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { findScenarioKey, scenarioIndex, scenarioKey } from '../src/debug/scenarioMode';
import { bundledRulesFiles, nativeRulesSource, startScenario2050 } from '../src/games/native2050';
import type { ThemedArt } from '../src/games/native2050';
import { scenarioArt2050 } from '../src/ui/theme2050';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};
const rules = () => nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
const scenarioText = (path: string): string => readFileSync(join(ROOT, 'packages/sim/scenarios', `${path}.json`), 'utf8');

function start(setup: SimSetup): { host: SimHost; sent: FromSim[] } {
  const sent: FromSim[] = [];
  const host = new SimHost({ now: () => 0 }, (m: FromSim) => { sent.push(m); });
  host.handle({ t: 'init', setup });
  return { host, sent };
}

describe('a 2050 scenario watched in the page', () => {
  it('plays a synthetic scenario tick by tick and posts its passing result after the last tick', async () => {
    const files = await rules();
    const { host, sent } = start({ kind: 'rules', seed: 17, files, spawns: [], scenario: { id: 'u2050.mesh.longbow-in-mesh', text: scenarioText('u2050/mesh/longbow-in-mesh') } });
    expect(sent.find((m) => m.t === 'error')).toBeUndefined();
    const ready = sent.find((m) => m.t === 'ready');
    expect(ready && ready.t === 'ready' ? ready.skirmish?.players.map((p) => p.faction) : null).toEqual(['u2050.FactionArgent', 'u2050.FactionKiln']);
    // nothing is played yet: the ticks come from the pump, one per step
    expect(sent.filter((m) => m.t === 'tick')).toHaveLength(0);
    for (let i = 0; i < 199; i++) host.stepOnce();
    expect(sent.filter((m) => m.t === 'tick')).toHaveLength(199);
    expect(sent.find((m) => m.t === 'scenarioResult')).toBeUndefined();
    host.stepOnce();
    const ticks = sent.filter((m) => m.t === 'tick').map((m) => (m.t === 'tick' ? m.tick : -1));
    expect(ticks[0]).toBe(1);
    expect(ticks[199]).toBe(200);
    const result = sent.find((m) => m.t === 'scenarioResult');
    expect(result && result.t === 'scenarioResult' ? { id: result.id, ok: result.result.ok, endTick: result.result.endTick } : null).toEqual({ id: 'u2050.mesh.longbow-in-mesh', ok: true, endTick: 200 });
    // the Longbow's shot is among the events the page is told about
    expect(sent.some((m) => m.t === 'tick' && m.events.some((e) => e.type === 'weaponFired'))).toBe(true);
  });

  it('answers the panels while it plays, as a live tick does: a ui message with the first tick, and the selection\'s facts as the ticks go by', async () => {
    const files = await rules();
    const { host, sent } = start({ kind: 'rules', seed: 17, files, spawns: [], scenario: { id: 'u2050.mesh.longbow-in-mesh', text: scenarioText('u2050/mesh/longbow-in-mesh') } });
    const uis = (): Extract<FromSim, { t: 'ui' }>[] => sent.filter((m): m is Extract<FromSim, { t: 'ui' }> => m.t === 'ui');
    expect(uis()).toHaveLength(0);
    host.stepOnce();
    expect(uis()).toHaveLength(1);
    expect(uis()[0]?.ui.selection).toEqual([]);
    // the Longbow (the first Argent object) selected: its panel is answered from the tick on show, and the Mesh marks are that tick's
    const longbow = sent.find((m) => m.t === 'ready') && (host as unknown as { world: { objects(): { id: number; template: { id: string } }[] } }).world.objects().find((o) => o.template.id === 'u2050.Longbow');
    expect(longbow).toBeDefined();
    host.handle({ t: 'select', ids: [longbow!.id] });
    for (let i = 0; i < 20; i++) host.stepOnce();
    const last = uis().at(-1)!.ui;
    expect(last.selection).toEqual([longbow!.id]);
    expect(last.mesh).toBeDefined();
    expect(last.inspect).toHaveLength(1);
  });

  it('builds the committed library map a { ref, logicHash } scenario names', async () => {
    const files = await rules();
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const src: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) src[f] = new Uint8Array(readFileSync(join(dir, f)));
    const doc = JSON.parse(new TextDecoder().decode(src['map.json'])) as { meta: { requires?: { palette?: string } } };
    const compiled = await compile(await decodeFolder(src), { palette: loadPalette(doc.meta.requires?.palette ?? 'fixture') });
    const text = scenarioText('u2050/s-2p-12');
    const wanted = (JSON.parse(text) as { map: { ref: string; logicHash: string } }).map;
    expect(compiled.logicHash).toBe(wanted.logicHash);
    const { sent } = start({ kind: 'rules', seed: 1, files, spawns: [], map: compiled.mapInput(), scenario: { id: 'u2050.s-2p-12', text, refs: { [wanted.ref]: { map: compiled.mapInput(), logicHash: compiled.logicHash } } } });
    expect(sent.find((m) => m.t === 'error')).toBeUndefined();
    expect(sent.some((m) => m.t === 'ready')).toBe(true);
  }, 180_000);

  it('refuses a library map whose logicHash is not the one the scenario was recorded on', async () => {
    const files = await rules();
    const text = scenarioText('u2050/s-2p-12');
    const wanted = (JSON.parse(text) as { map: { ref: string } }).map;
    const { sent } = start({ kind: 'rules', seed: 1, files, spawns: [], scenario: { id: 'x', text, refs: { [wanted.ref]: { map: {} as never, logicHash: '00' } } } });
    expect(sent.some((m) => m.t === 'error')).toBe(true);
  });

  it('hands the App the 2050 theme\'s art: each new power\'s shortcut and each promotion card draw their render, not a labelled tile', async () => {
    // before, the page gave the App the strings' labels alone (`nativeUiDocs`, no pictures), so the shortcut column and the cards were dark tiles with a name
    let given: ThemedArt | undefined;
    const app = {
      altSkins: null,
      scenarioText: async (id: string) => ({ id, text: scenarioText('u2050/abilities/heat-overheat') }),
      beginScenarioOn: async (_source: unknown, _watch: unknown, _map: string | null, art?: ThemedArt) => { given = art; },
    };
    const skins = { label: 'test art', alias: {}, load: async () => { throw new Error('no art'); } };
    await startScenario2050(app, new URLSearchParams('game=2050&scenario=u2050.abilities.heat-overheat'), skins, {
      rulesPack: new UrlMapPackSource(bundledRulesFiles(), diskFetch), skinPack: new UrlMapPackSource({}, diskFetch), set: game,
      generate: async () => { throw new Error('a synthetic scenario makes no map'); },
      art: scenarioArt2050, // what the page passes (placeholder2050.ts)
    });
    expect(given).toBeDefined();
    const { book, images } = given!;
    // the Kiln column this scenario shows, and every other FI-7 power: the shortcut draws the power's render, which the picture source can paint
    const powers = ['DeepBore', 'CoolantBurst', 'SmokeLine', 'Stoke', 'Conscription', 'RelayDrop', 'Blind', 'Hardline', 'Recall', 'DroneCloud', 'ScrapRain', 'GhostArmy', 'BoltOn', 'Contagion', 'LeanDraw', 'Overclock'];
    for (const power of powers) {
      const atlas = book.command(`u2050.Cmd_Shortcut${power}`).image?.atlas;
      expect(atlas, power).toBe(`icon:u2050.Power_${power}`);
      expect(await images.ready(atlas!), power).toBe(true);
    }
    // a promotion card wears its power's picture (the three superweapons have no card); Argent's four powers and Kiln's four (K13) are cards of its Standard ladder since the generals (`Cmd_PromoteCard_<Ladder>_R<rank>_<Card>`)
    const standardCard: Record<string, string> = { RelayDrop: 'Standard_R2_RelayDrop', Blind: 'Standard_R2_Blind', Hardline: 'Standard_R3_Hardline', Recall: 'Standard_R3_Recall', LeanDraw: 'Standard_R2_LeanDraw', Overclock: 'Standard_R3_ReactorOverclock', CoolantBurst: 'Standard_R2_CoolantBurst', SmokeLine: 'Standard_R2_SmokeLine', Stoke: 'Standard_R3_Stoke', Conscription: 'Standard_R3_Conscription',
      // generals-fray F12: Fray's three level-1 and level-2 powers are Standard ladder cards too
      ScrapRain: 'Standard_R2_ScrapRain', GhostArmy: 'Standard_R2_GhostArmy', BoltOn: 'Standard_R3_BoltOn' };
    for (const power of powers.filter((p) => !['DroneCloud', 'DeepBore', 'Contagion', 'Overclock'].includes(p))) { // N9: Overclock is the Null card Reactor Overclock, which has no picture yet
      const atlas = book.command(standardCard[power] !== undefined ? `u2050.Cmd_PromoteCard_${standardCard[power]}` : `u2050.Cmd_Promote${power}`).image?.atlas;
      expect(atlas, power).toBe(`icon:u2050.Science_${power}`);
      expect(await images.ready(atlas!), power).toBe(true);
    }
  });

  it('finds a scenario by its path or by the id written in the file', () => {
    const index = new Map([['u2050/mesh/longbow-in-mesh', 1], ['zh/basic', 2]]);
    expect(scenarioKey(index, 'u2050.mesh.longbow-in-mesh')).toBe('u2050/mesh/longbow-in-mesh');
    expect(scenarioKey(index, 'zh/basic')).toBe('zh/basic');
    expect(scenarioKey(index, 'u2050.nope')).toBeNull();
  });

  it('finds a scenario whose id does not follow its path, by reading the files (the real Kiln overdrive one)', async () => {
    const index = scenarioIndex(import.meta.glob('../../../packages/sim/scenarios/u2050/overdrive/*.json', { query: '?raw', import: 'default' }));
    expect(index.size).toBe(5);
    expect(scenarioKey(index, 'u2050.kiln.overdrive')).toBeNull(); // the path rule alone misses it
    expect(await findScenarioKey(index, 'u2050.kiln.overdrive')).toBe('u2050/overdrive/kiln-overdrive');
    expect(await findScenarioKey(index, 'u2050.kiln.overdrive-coolant')).toBe('u2050/overdrive/kiln-overdrive-coolant');
    expect(await findScenarioKey(index, 'u2050/overdrive/kiln-overdrive')).toBe('u2050/overdrive/kiln-overdrive');
    expect(await findScenarioKey(index, 'u2050.kiln.nope')).toBeNull();
  });
});
