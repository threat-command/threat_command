// Sim worker entry: the fixed-step timer around SimHost (plan 11.1). The timer lives here and in no sim package.
import type { EnginePartsProvider, MapSource, RulesetInput } from '@threat-command/sim';
import simVersion from 'virtual:gen-sim-version';
import { SimHost } from './simHost';
import type { FixtureKit } from './simHost';
import type { FromSim, ToSim } from './protocol';

// The sim's own stand-in engine parts and `fixture:mini` ruleset (packages/sim/tests/fixtures). They exist so the client
// runs, with no game data, until the real movement, pathfinding and combat packages are wired in as `realParts`.
// A glob (not an import) keeps this file type-checking inside the app's rootDir; absent in a checkout without them.
const miniModules = import.meta.glob('../../../../packages/sim/tests/fixtures/miniEngine.ts');
const baseModules = import.meta.glob('../../../../packages/sim/tests/fixtures/baseEngine.ts');
const skirmishModules = import.meta.glob('../../../../packages/sim/tests/fixtures/skirmishEngine.ts');
const skirmishMapModules = import.meta.glob('../../../../packages/sim/tests/fixtures/skirmish.ts');
const glaModules = import.meta.glob('../../../../packages/sim/tests/fixtures/glaEngine.ts');

async function loadFixture(): Promise<FixtureKit | undefined> {
  const load = Object.values(miniModules)[0];
  if (!load) return undefined;
  const m = (await load()) as { miniParts: EnginePartsProvider; miniRuleset(): RulesetInput };
  return { ruleset: m.miniRuleset, parts: m.miniParts };
}

/** `fixture:base` (Milestone 5) for scenarios run in the browser; the client's own world stays on `mini`. */
async function loadBaseFixture(): Promise<FixtureKit | undefined> {
  const load = Object.values(baseModules)[0];
  if (!load) return undefined;
  const m = (await load()) as { baseParts: EnginePartsProvider; baseRuleset(): RulesetInput };
  return { ruleset: m.baseRuleset, parts: m.baseParts };
}

/**
 * `fixture:skirmish` (Milestone 6): the skirmish AI's fixture plans with the real controller, on the fixture's own 1,200-unit map (start waypoints, approach paths, perimeters).
 * The client plays it under `?fixture=skirmish`, so an AI opponent can be watched with no game data.
 */
async function loadSkirmishFixture(): Promise<FixtureKit | undefined> {
  const load = Object.values(skirmishModules)[0];
  const loadMap = Object.values(skirmishMapModules)[0];
  if (!load || !loadMap) return undefined;
  const m = (await load()) as { skirmishParts: EnginePartsProvider; skirmishRuleset(): RulesetInput };
  const mm = (await loadMap()) as { skirmishMap(): MapSource };
  return { ruleset: m.skirmishRuleset, parts: m.skirmishParts, map: mm.skirmishMap };
}

/**
 * `fixture:gla` (GLA milestone): the GLA fixture with its stand-in modules (a tunnel network, a disguise, riders, a hole) for the client's GLA UI under `?fixture=gla`, so the tunnel panel,
 * the disguise rendering, the hole labels and the cursors can be watched with no game data. Player 1 is GLA, player 2 the USA fixture's side (enemies), player 3 neutral.
 */
async function loadGlaFixture(): Promise<FixtureKit | undefined> {
  const load = Object.values(glaModules)[0];
  if (!load) return undefined;
  const m = (await load()) as { glaParts: EnginePartsProvider; glaRuleset(): RulesetInput };
  return {
    ruleset: m.glaRuleset, parts: m.glaParts,
    players: () => [
      { index: 1, faction: 'fxg.FactionGla', color: 2, money: 5000, relations: [{ with: 2, relation: 'enemies' as const }] },
      { index: 2, faction: 'fx.FactionUsa', color: 1, money: 5000 },
      { index: 3, faction: 'fx.FactionChina', color: 3, money: 0 },
    ],
  };
}

const scope = self as unknown as {
  postMessage(m: FromSim, transfer?: Transferable[]): void;
  addEventListener(type: 'message', l: (ev: { data: ToSim }) => void): void;
};

// Messages can arrive while the fixture module loads: take them now and run them once the host exists.
let host: SimHost | null = null;
const early: ToSim[] = [];
scope.addEventListener('message', (ev) => (host ? host.handle(ev.data) : early.push(ev.data)));

const fixture = await loadFixture();
const base = await loadBaseFixture();
const skirmishKit = await loadSkirmishFixture();
const glaKit = await loadGlaFixture();
// Debug commands (debug.spawn, debug.setUpgrade ...) are the dev server's QA seam: `import.meta.env.DEV` is true under `vite` and false in a
// production build, so the shipped worker refuses them and nothing on the page can turn them on (apps/game/tests/simHostDebugCommands.test.ts).
host = new SimHost({ ...(fixture ? { fixture } : {}), ...(base || skirmishKit || glaKit ? { fixtures: { ...(base ? { base } : {}), ...(skirmishKit ? { skirmish: skirmishKit } : {}), ...(glaKit ? { gla: glaKit } : {}) } } : {}), debugCommands: import.meta.env.DEV, now: () => performance.now(), simVersion }, (m, transfer) => scope.postMessage(m, transfer));
for (const m of early.splice(0)) host.handle(m);
const running = host;
setInterval(() => running.pump(performance.now()), 8);
