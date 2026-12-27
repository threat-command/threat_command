// A scripted column run (solar.io, 2026-12-14: "we want the cannon to attack people who go by"): five Argent Darts drive one drawn road of a core map past its armed structures, in file, and the
// run counts what the structures do to them. Usage: `npx tsx tools/maps/column-run.ts <slug> <roadUid> [reverse]` (e.g. `coldwater r001`). It reads the committed map folder and the committed
// 2050 ruleset, so run it before and after a rules or map change and compare. Nothing here changes a file.
import { checkCoreMap, readCoreIndex } from '../../packages/mapkit/cli/coreMaps';
import { u2050Content, u2050Parts } from '../../packages/mapkit/cli/u2050Host';
import { createSim, fromMapPack, spawnMapObjects } from '../../packages/sim/src';
import type { SimEvent } from '../../packages/sim/src';

const [slug, roadUid, flag] = process.argv.slice(2);
if (slug === undefined || roadUid === undefined) throw new Error('usage: column-run.ts <slug> <roadUid> [reverse]');
const COLUMN = 5;
const SPACING = 45;
const UNIT = process.env['UNIT'] ?? 'u2050.Dart'; // a Sabre's brace takes a direct shot out of its front arc, so a column of them head-on to a cannon shows no hits
const MAX_TICKS = 30 * 80; // the road takes about 50 seconds

const index = readCoreIndex();
const { compiled, folder } = await checkCoreMap(slug, index.maps[slug]);
const road = folder.doc.roads.find((r) => r.uid === roadUid);
if (road === undefined) throw new Error(`no road ${roadUid} on ${slug}`);
const path = road.points.map((p) => [p[0], p[1]] as [number, number]);
if (flag === 'reverse') path.reverse();

const source = fromMapPack(compiled.mapInput());
const content = u2050Content();
const parts = u2050Parts(source, content);
const world = createSim({
  seed: 1, content: parts.content ?? content, map: source,
  players: [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 0 },
  ],
  factories: parts.factories, services: parts.services, debugCommands: true,
});
parts.bind?.(world);
spawnMapObjects(world, source);

const armed = world.objects().filter((o) => o.template.id === 'u2050.obj.MisfireCannon' || o.template.id === 'u2050.obj.DroneTower');
// the column starts one spacing behind each other along the first stretch of the road, facing the road's direction
const dir = (() => { const [a, b] = [path[0]!, path[1]!]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; })();
const column = Array.from({ length: COLUMN }, (_, i) => {
  const o = world.create(UNIT, 1, { x: path[0]![0] - dir[0]! * SPACING * i, y: path[0]![1] - dir[1]! * SPACING * i, z: 0 }, Math.atan2(dir[1]!, dir[0]!));
  world.buildComplete(o);
  return o;
});
const hpOf = (id: number): number => world.get(id)?.slots.body?.health ?? 0;
const startHp = column.map((o) => hpOf(o.id));

const step = new Map<number, number>(column.map((o) => [o.id, 1]));
const events: SimEvent[] = [];
let done = -1;
for (let t = 0; t < MAX_TICKS && done < 0; t++) {
  for (const o of column) {
    const obj = world.get(o.id);
    if (obj === undefined) continue;
    let k = step.get(o.id)!;
    // advance through every waypoint within 60 units or already passed (the one after it is nearer: a unit that takes a bend wider than 60 would otherwise be sent back to it for ever),
    // then send the unit to the next one a stretch (up to 150 units) ahead
    const off = (i: number): number => Math.hypot(obj.pos.x - path[i]![0], obj.pos.y - path[i]![1]);
    while (k < path.length - 1 && (off(k) < 60 || off(k + 1) < off(k))) k++;
    if (k !== step.get(o.id) || t % 60 === 0) { // a unit that stopped is told again once a second or two
      let j = k;
      let run = 0;
      while (j < path.length - 1 && run < 150) { run += Math.hypot(path[j + 1]![0] - path[j]![0], path[j + 1]![1] - path[j]![1]); j++; }
      world.enqueue({ type: 'move', player: 1, objects: [o.id], to: { x: path[j]![0], y: path[j]![1] } } as never);
      step.set(o.id, k);
    }
  }
  const stepEvents = world.step().events;
  events.push(...stepEvents);
  if (process.env['BLAST'] !== undefined && stepEvents.some((e) => e.type === 'weaponDetonated')) console.log(t, stepEvents.map((e) => e.type).join(','));
  if (process.env['BLAST'] !== undefined && (t === 773 || t === 777 || t === 778)) console.log(t, column.map((o) => { const ob = world.get(o.id)!; return `${o.id}:${ob.pos.x.toFixed(0)},${ob.pos.y.toFixed(0)},${ob.pos.z.toFixed(0)} hp${ob.slots.body?.health}`; }).join(' '));
  if (process.env['TRACE'] !== undefined && t % 300 === 0) console.log(t, column.map((o) => { const ob = world.get(o.id)!; return `${Math.round(ob.pos.x)},${Math.round(ob.pos.y)}@${step.get(o.id)}`; }).join(' '));
  const last = path[path.length - 1]!;
  if (column.filter((o) => { const ob = world.get(o.id); return ob === undefined || Math.hypot(ob.pos.x - last[0], ob.pos.y - last[1]) < 150; }).length >= COLUMN - 1) done = t; // a unit that jams on the way does not hold the count up
}

const ids = new Set(column.map((o) => o.id));
const label = (id: number): string => { const o = world.get(id); return o === undefined ? `#${id}` : `${o.template.id.replace('u2050.obj.', '')}@${Math.round(o.pos.x)},${Math.round(o.pos.y)}`; };
console.log(`${slug} ${roadUid}${flag === 'reverse' ? ' (reversed)' : ''}: ${COLUMN} x ${UNIT}, ${done >= 0 ? `all but at most one reached the road's end at tick ${done}` : `${MAX_TICKS} ticks run`}`);
for (const a of armed) {
  const shots = events.filter((e) => e.type === 'weaponFired' && e.source === a.id);
  const hits = events.filter((e) => e.type === 'damaged' && e.source === a.id && ids.has(e.victim));
  const dmg = hits.reduce((s, e) => s + (e as Extract<SimEvent, { type: 'damaged' }>).amount, 0);
  if (shots.length > 0 || hits.length > 0) console.log(`  ${label(a.id)}: ${shots.length} shots fired, ${hits.length} hits on the column, ${dmg.toFixed(0)} damage`);
}
console.log(`  column ends at ${column.map((o) => { const ob = world.get(o.id); return ob === undefined ? 'dead' : `${Math.round(ob.pos.x)},${Math.round(ob.pos.y)}`; }).join(' ')}; shot ticks ${events.filter((e) => e.type === 'weaponFired').map((e) => e.tick).join(' ')}`);
if (process.env['NEAR'] !== undefined) { const [nx, ny] = process.env['NEAR'].split(',').map(Number); console.log(world.objects().filter((o) => Math.hypot(o.pos.x - nx!, o.pos.y - ny!) < 80).map((o) => `${o.template.id}@${Math.round(o.pos.x)},${Math.round(o.pos.y)}`).join(' ')); }
console.log(`  column ids ${column.map((o) => o.id).join(',')}; targets ${[387, 386].map((i) => world.get(i)?.template.id + '/' + world.get(i)?.owner).join(' ')}; damaged events ${events.filter((e) => e.type === 'damaged').length}`);
console.log(`  blasts: ${events.filter((e) => e.type === 'weaponDetonated').map((e) => { const d = e as Extract<SimEvent, { type: 'weaponDetonated' }>; return `t${d.tick}@${Math.round(d.pos.x)},${Math.round(d.pos.y)}`; }).join(' ')}`);
console.log(`  shots at: ${events.filter((e) => e.type === 'weaponFired').map((e) => JSON.stringify((e as Extract<SimEvent, { type: 'weaponFired' }>).target)).join(' ')}`);
console.log(`  armed structures: ${armed.map((a) => label(a.id)).join(' ')}`);
console.log(`  column health: ${column.map((o, i) => `${hpOf(o.id).toFixed(0)}/${startHp[i]!.toFixed(0)}`).join(' ')}`);
