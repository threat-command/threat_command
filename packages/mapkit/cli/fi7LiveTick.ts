// Per-tick cost of a 2050 AI match (Fray against Kiln, generated medium map) with the three FI-7 superweapon effects live: `npx tsx packages/mapkit/cli/fi7LiveTick.ts [seed] [from] [to] [live]`.
// Used for the "within 10% of main" gate of docs/plans/2050-fi7-powers.md slice G (the FI-4 measure, see scrapMatchTick.ts). Main has no such powers, so the same file prints the
// unpowered game too (`live` = 0, the default for a run on main or when the argument is 0): compare it with main for the like-for-like cost, and the live run for the powers' own.
// At tick `from` - 30 it places a Fray Hailstorm and a Kiln Fusion Silo with its Furnace and a Drone Cloud swarm (owner Fray) at the Kiln units, makes the two powers ready; at `from` it fires Contagion at the Kiln units' centre
// and the Deep Bore along a line over Fray structures. Prints mean ms per tick over from+1..to (total, pathfinder, rest), the effects standing at the end and the object count.
import { performance } from 'node:perf_hooks';
import { loadMap } from './balance/match';
import { setupAiMatch } from './mapAi';
import { U2050_FACTIONS } from './u2050Host';

const SEED = Number(process.argv[2] ?? 3);
const FROM = Number(process.argv[3] ?? 17400);
const TO = Number(process.argv[4] ?? 18000);
const LIVE = process.argv[5] === '1';
const c = await loadMap({ kind: 'gen', seed: SEED, size: 'M' });
const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS.Kiln], difficulties: ['easy', 'easy'], upgrades: [[], []] });
const pf = world.services.pathfinder as unknown as { step: () => void };
let pathMs = 0;
let counting = false;
const origStep = pf.step;
pf.step = function (this: unknown): void {
  const t0 = performance.now();
  origStep.call(this);
  if (counting) pathMs += performance.now() - t0;
};
const centre = (owner: number, structures: boolean): { x: number; y: number } => {
  let x = 0, y = 0, n = 0;
  for (const o of world.objects()) {
    if (o.owner !== owner || o.template.kinds.includes('structure') !== structures) continue;
    x += o.pos.x; y += o.pos.y; n++;
  }
  return n === 0 ? { x: 500, y: 500 } : { x: x / n, y: y / n };
};
const spawn = (template: string, owner: number, at: { x: number; y: number }): number => {
  const before = new Set(world.objects().map((o) => o.id));
  world.enqueue({ type: 'debug.spawn', player: owner, template, owner, pos: { x: at.x, y: at.y, z: 0 }, yaw: 0 } as never);
  return before.size;
};
let silo = 0, hail = 0;
let minNew = 0;
const find = (template: string): number => world.objects().filter((o) => o.template.id === template).map((o) => o.id).sort((a, b) => b - a)[0] ?? 0;
let total = 0;
const seen: string[] = [];
for (let t = 1; t <= TO; t++) {
  counting = t > FROM;
  if (LIVE && t === FROM - 30) {
    minNew = Math.max(0, ...world.objects().map((o) => o.id)) + 1;
    const kiln = centre(2, false);
    const fray = centre(1, true);
    spawn('u2050.Hailstorm', 1, { x: fray.x + 60, y: fray.y + 60 });
    spawn('u2050.FusionSilo', 2, { x: kiln.x - 100, y: kiln.y - 100 });
    spawn('u2050.FusionFurnace', 2, { x: kiln.x - 100, y: kiln.y - 160 });
    spawn('u2050.DroneCloudSwarm', 1, kiln);
  }
  if (LIVE && t === FROM - 20) {
    const mine = world.objects().filter((o) => o.id >= minNew && (o.template.id === 'u2050.Hailstorm' || o.template.id === 'u2050.FusionSilo' || o.template.id === 'u2050.FusionFurnace'));
    world.enqueue({ type: 'debug.complete', player: 1, objects: mine.map((o) => o.id) } as never);
  }
  if (LIVE && t === FROM - 1) {
    silo = find('u2050.FusionSilo'); hail = find('u2050.Hailstorm');
    // the power's timer is the player's, shared with any module the AI built: a module we placed is made ready by hand
    for (const [p, id, o] of [[1, 'u2050.Power_Contagion', hail], [2, 'u2050.Power_DeepBore', silo]] as const) for (const s of world.powers.modulesOf(p, id)) if (s.object.id === o) (s as unknown as { setReadyTick: (n: number) => void }).setReadyTick(world.tick);
  }
  if (LIVE && t === FROM) {
    const kiln = centre(2, false);
    const fray = centre(1, true);
    world.enqueue({ type: 'specialPower', player: 1, objects: [hail], power: 'u2050.Power_Contagion', pos: { x: kiln.x, y: kiln.y } } as never);
    world.enqueue({ type: 'specialPower', player: 2, objects: [silo], power: 'u2050.Power_DeepBore', pos: { x: fray.x - 300, y: fray.y }, to: { x: fray.x + 300, y: fray.y } } as never);
  }
  const t0 = performance.now();
  const r = world.step();
  for (const e of r.events as readonly { type: string; power?: string; reason?: string }[]) if (LIVE && t >= FROM - 1 && (e.type === 'specialPowerFired' || e.type === 'commandRejected')) seen.push(t + ' ' + JSON.stringify(e).slice(0, 160));
  if (counting) total += performance.now() - t0;
}
const n = TO - FROM;
const live = (re: RegExp): number => world.objects().filter((o) => re.test(o.template.id)).length;
console.log(`seed ${SEED} live ${LIVE ? 1 : 0} ticks ${FROM + 1}..${TO}: mean ${(total / n).toFixed(4)} path ${(pathMs / n).toFixed(4)} rest ${((total - pathMs) / n).toFixed(4)} ms/tick, objects ${world.objects().length}, cloud ${live(/DroneCloud/)} bore ${live(/Bore/)} contagion ${live(/Contagion/)} silo ${silo} hail ${hail} events [${seen.join(',')}]`);
