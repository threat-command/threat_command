// The editor's map worker (docs/plans/maps-2050.md MK-10): compile, analyse and generate off the page thread, with the same `@threat-command/mapkit` code the command line runs. The analyser's
// ruleset-side checks need a world made by the game's own engine parts; the worker loads the same kit the sim worker does (the fixture game's, for now) and builds an analysis host from
// it. Nothing here keeps state between requests.
import { analysisHostFromKit, analyze, compile, generateMap, symmetryOf } from '@threat-command/mapkit';
import type { AnalysisHost, CompiledMap, MapSrcFolder } from '@threat-command/mapkit';
import type { MapPaletteV0 } from '@threat-command/packs';
import type { EnginePartsProvider, PlayerSetup, RulesetInput } from '@threat-command/sim';
import { resultOf } from '../maps/result';
import type { CompileResponse, EditorRequest, EditorResponse, FolderPayload } from './protocol';

declare const self: { onmessage: ((e: { data: EditorRequest }) => void) | null; postMessage(m: EditorResponse, transfer?: Transferable[]): void };

const skirmishModules = import.meta.glob('../../../../packages/sim/tests/fixtures/skirmishEngine.ts');

/** The sides the analysis world is made with. The fixture ruleset's factions; a game with its own ruleset brings its own entry. */
const FIXTURE_PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
];

const hosts = new Map<string, Promise<AnalysisHost | undefined>>();
function hostFor(palette: MapPaletteV0): Promise<AnalysisHost | undefined> {
  let h = hosts.get(palette.id);
  if (h === undefined) {
    h = (async () => {
      if (palette.id !== 'fixture') return undefined;
      const load = Object.values(skirmishModules)[0];
      if (load === undefined) return undefined;
      const m = (await load()) as { skirmishParts: EnginePartsProvider; skirmishRuleset(): RulesetInput };
      return analysisHostFromKit({ ruleset: m.skirmishRuleset, parts: m.skirmishParts, players: FIXTURE_PLAYERS });
    })();
    hosts.set(palette.id, h);
  }
  return h;
}

const folderOf = (p: FolderPayload): MapSrcFolder => ({ doc: p.doc, height: p.height, paint: p.paint, passability: p.passability });
const payloadOf = (f: MapSrcFolder): FolderPayload => ({ doc: f.doc, height: f.height, paint: f.paint, passability: f.passability });

async function compileRequest(req: Extract<EditorRequest, { kind: 'compile' }>): Promise<CompileResponse> {
  const t0 = performance.now();
  const c: CompiledMap = await compile(folderOf(req.folder), { palette: req.palette });
  const t1 = performance.now();
  let report: CompileResponse['report'] = null;
  if (req.analyse !== 'none') {
    const host = req.analyse === 'full' ? await hostFor(req.palette) : undefined;
    report = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked }, { palette: req.palette, symmetry: symmetryOf(req.folder.doc), definedElsewhere: (t) => t.startsWith('u2050.'), ...(host === undefined ? {} : { host }) });
  }
  const t2 = performance.now();
  return {
    kind: 'compile', logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash, look: c.look,
    ai: {
      paths: c.ai.paths.map((p) => ({ label: p.role, target: p.target, points: p.points.map(([x, y]) => [x, y] as [number, number]) })),
      areas: c.ai.areas.map((a) => ({ name: a.name, points: a.points.map(([x, y]) => [x, y] as [number, number]) })),
      issues: c.ai.issues,
    },
    report,
    result: req.pack ? resultOf(c, { generate: 0, compile: Math.round(t1 - t0) }) : null,
    ms: { compile: Math.round(t1 - t0), analyse: Math.round(t2 - t1) },
  };
}

self.onmessage = (e) => {
  const req = e.data;
  void (async () => {
    try {
      if (req.kind === 'compile') {
        self.postMessage({ id: req.id, ok: true, value: await compileRequest(req) });
      } else {
        const t0 = performance.now();
        const folder = generateMap({ settings: req.settings, palette: req.palette, biome: req.biome, ...(req.mapId === undefined ? {} : { id: req.mapId }), ...(req.title === undefined ? {} : { title: req.title }), ...(req.author === undefined ? {} : { author: req.author }) });
        self.postMessage({ id: req.id, ok: true, value: { kind: 'generate', folder: payloadOf(folder), ms: Math.round(performance.now() - t0) } });
      }
    } catch (err) {
      self.postMessage({ id: req.id, ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  })();
};
