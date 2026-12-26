// Where the per-tick time of a 2050 AI match goes, by component class and by step phase, inside ONE run: `npx tsx packages/mapkit/cli/componentCost.ts [seed] [from] [to] [top]`.
// Wraps `update` on the prototype of every component class found on a live object (found each tick, wrapped once) and the services' and controllers' per-tick calls, and counts calls and
// milliseconds over ticks from+1..to. Prints one line per row (ms per tick, calls per tick) and the object count, so two checkouts can be compared per system and per object.
// Sampling profilers misattribute across inlining; these timers do not. The timer overhead is the same on both sides of a comparison.
import { performance } from 'node:perf_hooks';
import { loadMap } from './balance/match';
import { setupAiMatch } from './mapAi';
import { U2050_FACTIONS } from './u2050Host';
import { AiPlayer } from '../../sim/src/aiplayer/player';
import { PASS_CLASSES } from '../../sim/src/aiplayer/doctrine/passes';

const SEED = Number(process.argv[2] ?? 3);
const FROM = Number(process.argv[3] ?? 17400);
const TO = Number(process.argv[4] ?? 18000);
const TOP = Number(process.argv[5] ?? 30);
const c = await loadMap({ kind: 'gen', seed: SEED, size: 'M' });
const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS.Kiln], difficulties: ['easy', 'easy'], upgrades: [[], []] });

type Fn = (...a: unknown[]) => unknown;
const stats = new Map<string, { n: number; ms: number }>();
let counting = false;
const wrapFn = (target: Record<string, unknown>, name: string, label: string): void => {
  const orig = target[name] as Fn | undefined;
  if (typeof orig !== 'function') return;
  const s = { n: 0, ms: 0 };
  stats.set(label, s);
  target[name] = function (this: unknown, ...a: unknown[]): unknown {
    if (!counting) return orig.apply(this, a);
    const t0 = performance.now();
    try { return orig.apply(this, a); } finally { s.n++; s.ms += performance.now() - t0; }
  };
};
const svc = world.services as unknown as Record<string, Record<string, unknown>>;
for (const k of ['pathfinder', 'vision', 'powers', 'economy', 'buildAssistant', 'victory', 'partition']) if (svc[k] !== undefined) wrapFn(svc[k] as Record<string, unknown>, 'step', `phase ${k}.step`);
wrapFn(AiPlayer.prototype as unknown as Record<string, unknown>, 'update', 'controller AiPlayer.update (all doctrine passes)');
for (const P of PASS_CLASSES) wrapFn(P.prototype as unknown as Record<string, unknown>, 'update', `doctrine pass ${P.name}`);
const seen = new Set<unknown>();
const wrapClasses = (): void => {
  for (const o of world.objects()) {
    for (const comp of (o as unknown as { components: object[] }).components) {
      const proto = Object.getPrototypeOf(comp) as Record<string, unknown>;
      if (seen.has(proto)) continue;
      seen.add(proto);
      if (Object.hasOwn(proto, 'update')) wrapFn(proto, 'update', `update ${(proto.constructor as { name: string }).name}`);
    }
  }
};
let total = 0;
for (let t = 1; t <= TO; t++) {
  if (t % 50 === 1 || t < 200) wrapClasses();
  counting = t > FROM;
  const t0 = performance.now();
  world.step();
  if (counting) total += performance.now() - t0;
}
const n = TO - FROM;
console.log(`seed ${SEED} ticks ${FROM + 1}..${TO}: ${(total / n).toFixed(4)} ms/tick, ${world.objects().length} objects`);
const sum = (re: RegExp): number => [...stats.entries()].filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v.ms, 0) / n;
console.log(`sum: components ${sum(/^update /).toFixed(4)} phases ${sum(/^phase /).toFixed(4)} controller ${sum(/^controller/).toFixed(4)}; the rest of the tick (command queue, update scheduling, collide, destroy, events) ${(total / n - sum(/^(update|phase|controller)/)).toFixed(4)}`);
console.log(`component update calls per tick (the workload, free of timing noise): ${([...stats.entries()].filter(([k]) => k.startsWith('update ')).reduce((a, [, v]) => a + v.n, 0) / n).toFixed(1)}`);
const rows = [...stats.entries()].map(([k, v]) => ({ k, ms: v.ms / n, calls: v.n / n })).sort((a, b) => b.ms - a.ms).slice(0, TOP);
for (const r of rows) console.log(`${r.ms.toFixed(4)} ms/tick ${r.calls.toFixed(1).padStart(8)} calls/tick  ${r.k}`);
