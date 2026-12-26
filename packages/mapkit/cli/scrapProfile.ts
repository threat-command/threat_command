// Where the per-tick time of the Scrap match goes, measured inside ONE run (so the game state is the same for every number): `npx tsx packages/mapkit/cli/scrapProfile.ts [seed] [from] [to]`.
// Wraps the pathfinder's obstacle calls and the zone refresh with timers and counters over ticks from+1..to, and splits the window's ticks into those where an obstacle was added or removed
// ("obstacle ticks") and the rest. Used to name the cost of FI-4 for the section 12 gate (docs/plans/2050-faction-identity.md).
import { performance } from 'node:perf_hooks';
import { loadMap } from './balance/match';
import { setupAiMatch } from './mapAi';
import { U2050_FACTIONS } from './u2050Host';

const SEED = Number(process.argv[2] ?? 8);
const FROM = Number(process.argv[3] ?? 4800);
const TO = Number(process.argv[4] ?? 5400);
const c = await loadMap({ kind: 'gen', seed: SEED, size: 'M' });
const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS.Kiln], difficulties: ['easy', 'easy'], upgrades: [[], []] });

type Fn = (...a: unknown[]) => unknown;
const stats = new Map<string, { n: number; ms: number }>();
let tickObstacle = 0;
const wrap = (target: Record<string, unknown>, name: string, label: string, obstacle: boolean): void => {
  const orig = target[name] as Fn | undefined;
  if (typeof orig !== 'function') { console.log(`(no ${label})`); return; }
  stats.set(label, { n: 0, ms: 0 });
  target[name] = function (this: unknown, ...a: unknown[]): unknown {
    const t0 = performance.now();
    try { return orig.apply(this, a); } finally {
      const s = stats.get(label)!;
      s.n++; s.ms += performance.now() - t0;
      if (obstacle) tickObstacle++;
    }
  };
};
const pf = world.services.pathfinder as unknown as Record<string, unknown>;
wrap(pf, 'addObstacle', 'addObstacle (incl. repath of every unit)', true);
wrap(pf, 'removeObject', 'removeObject', false);
wrap(pf, 'step', 'pathfinder.step', false);
wrap(pf, 'refreshZones', 'refreshZones', false);
wrap(pf, 'invalidateRoutes', 'invalidateRoutes', false);
const zones = pf.zones as Record<string, unknown> | undefined;
if (zones !== undefined) wrap(zones, 'refreshIfDirty', 'zones.refreshIfDirty', false);

const reqBy = new Map<string, number>();
const origReq = pf.request as Fn;
pf.request = function (this: unknown, ...a: unknown[]): unknown {
  const id = (a[0] as { template: { id: string } }).template.id;
  reqBy.set(id, (reqBy.get(id) ?? 0) + 1);
  return origReq.apply(this, a);
};

// the Scrap components themselves (absent on main, where this import fails and nothing is wrapped)
const scrapModule = await import('../../sim/src/scrap/index').catch(() => undefined);
if (scrapModule !== undefined) {
  // SCRAP_OFF=1: the objects die without leaving a wreck (the main behaviour), everything else of the branch unchanged
  if (process.env['SCRAP_OFF'] === '1') (scrapModule.WreckOnDeath.prototype as unknown as { onDie: () => void }).onDie = (): void => {};
  // SCRAP_OFF=inert: wrecks are still made and still rot, but block nothing and nobody gathers them (the same match with wrecks present but inert)
  if (process.env['SCRAP_OFF'] === 'inert') {
    const dieProto = scrapModule.WreckOnDeath.prototype as unknown as { onDie: (c: { world: { objects: () => { template: { id: string }; id: number }[] } }, i: unknown) => void };
    const orig = dieProto.onDie;
    dieProto.onDie = function (this: unknown, c, i): void {
      const before = new Set(c.world.objects().map((o) => o.id));
      orig.call(this, c, i);
      for (const o of c.world.objects()) if (!before.has(o.id) && o.template.id === 'u2050.Wreck') (pf as unknown as { removeObstacle: (o: unknown) => void }).removeObstacle(o);
    };
    (scrapModule.ScrapGather.prototype as unknown as { nearest: () => undefined }).nearest = (): undefined => undefined;
  }
  wrap(scrapModule.WreckBody.prototype as unknown as Record<string, unknown>, 'update', 'WreckBody.update', false);
  wrap(scrapModule.ScrapGather.prototype as unknown as Record<string, unknown>, 'update', 'ScrapGather.update', false);
  wrap(scrapModule.ScrapGather.prototype as unknown as Record<string, unknown>, 'nearest', 'ScrapGather.nearest (inRange scan)', false);
  wrap(scrapModule.WreckOnDeath.prototype as unknown as Record<string, unknown>, 'onDie', 'WreckOnDeath.onDie (create wreck)', false);
}

let searched = 0;
let obstacleTicks = 0, obstacleMs = 0, otherTicks = 0, otherMs = 0;
for (let t = 1; t <= TO; t++) {
  if (t === FROM + 1) { reqBy.clear(); for (const s of stats.values()) { s.n = 0; s.ms = 0; } }
  tickObstacle = 0;
  const t0 = performance.now();
  world.step();
  const dt = performance.now() - t0;
  if (t > FROM) {
    searched += (world.services.pathfinder as unknown as { lastStepCells: number }).lastStepCells;
    if (tickObstacle > 0) { obstacleTicks++; obstacleMs += dt; } else { otherTicks++; otherMs += dt; }
  }
}
const n = TO - FROM;
console.log(`MEAN ${((obstacleMs + otherMs) / n).toFixed(4)} ms/tick (SCRAP_OFF=${process.env['SCRAP_OFF'] ?? 'unset'}) seed ${SEED}`);
console.log(`path-search cells over the window: ${searched}; wrecks standing ${world.objects().filter((o) => o.template.id === 'u2050.Wreck').length}; total ${(world.objects().length)} objects`);
console.log(`seed ${SEED} ticks ${FROM + 1}..${TO}`);
for (const [label, s] of stats) console.log(`${label.padEnd(44)} calls ${String(s.n).padStart(5)}  total ${s.ms.toFixed(2).padStart(8)} ms  = ${(s.ms / n).toFixed(4)} ms/tick`);
console.log(`ticks with an obstacle added: ${obstacleTicks} (${(obstacleMs / Math.max(1, obstacleTicks)).toFixed(3)} ms each, ${(obstacleMs / n).toFixed(4)} ms/tick of the window); other ticks: ${otherTicks} (${(otherMs / Math.max(1, otherTicks)).toFixed(4)} ms each)`);
console.log('path requests by template:', [...reqBy].sort((a, b) => b[1] - a[1]).map(([k, v]) => k + '=' + v).join(' '));
