// Per-tick cost of a real 2050 AI match (Fray against Kiln on a medium generated map, easy and easy): `npx tsx packages/mapkit/cli/scrapMatchTick.ts [seed] [from] [to]`.
// Prints, for ticks from+1..to (default 4801..5400, the 3 minutes after the first wrecks rot): mean ms per tick in total, in the pathfinder's step, and everything else ("rest"), the
// path-search cells touched, the wrecks standing, the object count and the load average. Used for the section 12 gate of docs/plans/2050-faction-identity.md (FI-4); see scripts/fi4-seeds.sh
// and "Cost" in docs/components/scrap.md for how to read it.
//
// The match is chaotic: any rule change forks the AI's choices, so one seed of main and of the branch are two different games, and the path-search share swings by 100x between games (one unit
// that cannot reach its goal repeats a 30000-cell search, on main as well). Machine load moves wall time too. So the gate is read on the median over many seeds, on "rest", and on the path cells.
//
//   SCRAP_OFF=1   (branch only) objects die without leaving a wreck, as on main; everything else of the branch unchanged.
//   SCRAP_FORK=1  (branch only) the same match up to tick `from` (the sim is deterministic), then every standing wreck is removed and no more are left: the window starts from ONE game state
//                 with and without wrecks. Use a short window (`8 4800 4950`); the removal itself costs a few ticks, so compare the path cells, which do not depend on load.
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import { loadMap } from './balance/match';
import { setupAiMatch } from './mapAi';
import { U2050_FACTIONS } from './u2050Host';

const scrapModule = process.env['SCRAP_OFF'] === '1' || process.env['SCRAP_FORK'] === '1' ? await import('../../sim/src/scrap/index').catch(() => undefined) : undefined;
const noWrecks = (): void => { if (scrapModule !== undefined) (scrapModule.WreckOnDeath.prototype as unknown as { onDie: () => void }).onDie = (): void => {}; };
if (process.env['SCRAP_OFF'] === '1') noWrecks();

const SEED = Number(process.argv[2] ?? 8);
const FROM = Number(process.argv[3] ?? 4800);
const TO = Number(process.argv[4] ?? 5400);
const c = await loadMap({ kind: 'gen', seed: SEED, size: 'M' });
const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS.Kiln], difficulties: ['easy', 'easy'], upgrades: [[], []] });
const pf = world.services.pathfinder as unknown as { step: () => void; lastStepCells: number };
let pathMs = 0;
let cells = 0;
let counting = false;
const origStep = pf.step;
pf.step = function (this: unknown): void {
  const t0 = performance.now();
  origStep.call(this);
  if (counting) { pathMs += performance.now() - t0; cells += pf.lastStepCells; }
};
let total = 0;
for (let t = 1; t <= TO; t++) {
  counting = t > FROM;
  if (t === FROM + 1 && process.env['SCRAP_FORK'] === '1' && scrapModule !== undefined) {
    noWrecks();
    for (const o of world.objects()) if (o.template.id === 'u2050.Wreck') world.destroy(o.id);
  }
  const t0 = performance.now();
  world.step();
  if (counting) total += performance.now() - t0;
}
const n = TO - FROM;
const wrecks = world.objects().filter((o) => o.template.id === 'u2050.Wreck').length;
console.log(`seed ${SEED} ticks ${FROM + 1}..${TO}: mean ${(total / n).toFixed(4)} path ${(pathMs / n).toFixed(4)} rest ${((total - pathMs) / n).toFixed(4)} ms/tick, ${cells} path cells, ${wrecks} wrecks, ${world.objects().length} objects, load ${os.loadavg().map((l) => l.toFixed(1)).join(' ')}`);
