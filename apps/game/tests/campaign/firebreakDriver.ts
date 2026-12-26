// The scripted player for mission 3.4 (docs/plans/campaign-act3.md section 2): the autopilot builds and fights for slot 1, and this driver gives the orders a person gives to burn the farm:
// the armed units go at the nearest array block that still stands, the open ones first, and a block is shot with a direct attack once nothing hostile is near it.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { MINUTE, owned } from './missionDriver';
export const ID = 'firebreak';

type GameObject = ReturnType<World['objects']>[number];
/** The stand-in the mission uses for an array block until a killable neutral block exists (docs/plans/campaign-act3.md section 4, R2). */
export const BLOCK = 'u2050.garrison.CivWarehouse';
/** Where each block stands (`objects` under team `block<n>`, the start copy), by block number. */
export const BLOCK_AT: { n: number; x: number; y: number }[] = (() => {
  const seen = new Set<string>();
  const out: { n: number; x: number; y: number }[] = [];
  for (const o of missionDoc(ID).objects ?? []) {
    if (seen.has(o.team)) continue;
    seen.add(o.team);
    out.push({ n: Number(o.team.slice('block'.length)), x: o.at[0], y: o.at[1] });
  }
  return out;
})();

/** The live blocks as the world has them, by block number (a rebuilt block is a new object at the same point). */
export function blocksOf(run: Run): Map<number, GameObject> {
  const out = new Map<number, GameObject>();
  for (const o of run.world.objects()) {
    if (o.template.id !== BLOCK || o.owner !== 0) continue;
    const at = BLOCK_AT.find((b) => Math.hypot(o.pos.x - b.x, o.pos.y - b.y) < 5);
    if (at !== undefined) out.set(at.n, o);
  }
  return out;
}

const armed = (o: GameObject): boolean => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');
const hostileNear = (run: Run, x: number, y: number, r: number): boolean => run.world.objects().some((o) => (o.owner === 2 || o.owner === 3) && !o.template.kinds.includes('structure') && Math.hypot(o.pos.x - x, o.pos.y - y) < r);

const ASSEMBLER = 'u2050.Assembler';
/** The machine repair crews now on the map (owner 3, the script player), as `crew<n>` teams of Assemblers. */
export const crewsOf = (run: Run): GameObject[] => owned(run, 3).filter((o) => o.template.id === ASSEMBLER);

/**
 * The push, given every 10 s: the armed units of slot 1 go to the standing block nearest their centre, the open ones first (the two blocks near the base), and shoot it once nothing hostile is
 * within 450 of it (until then they attack-move there, and the guards fall to the army). With `crews` set, the eight units nearest a repair crew go and kill it instead, as a person would.
 * Returns the block it went for, or null when none stands.
 */
export function pushBlocks(run: Run, crews = true): { n: number; x: number; y: number } | null {
  const army = owned(run, 1).filter(armed);
  const live = blocksOf(run);
  if (army.length === 0 || live.size === 0) return null;
  let rest = army;
  const crew = crews ? crewsOf(run) : [];
  if (crew.length > 0 && army.length > 8) {
    const c = crew[0]!;
    const near = [...army].sort((a, b) => Math.hypot(a.pos.x - c.pos.x, a.pos.y - c.pos.y) - Math.hypot(b.pos.x - c.pos.x, b.pos.y - c.pos.y)).slice(0, 8);
    run.host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: near.map((o) => o.id), to: { x: c.pos.x, y: c.pos.y } } });
    const taken = new Set(near.map((o) => o.id));
    rest = army.filter((o) => !taken.has(o.id));
  }
  const cx = rest.reduce((a, o) => a + o.pos.x, 0) / rest.length;
  const cy = rest.reduce((a, o) => a + o.pos.y, 0) / rest.length;
  const t = BLOCK_AT.filter((b) => live.has(b.n)).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]!;
  const ids = rest.map((o) => o.id);
  if (hostileNear(run, t.x, t.y, 450)) run.host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: ids, to: { x: t.x, y: t.y } } });
  else run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: ids, target: live.get(t.n)!.id } });
  return t;
}

const CAMP = { x: 3000, y: 1250 };
/** The four blocks the massed push burns, in this order: a guarded one first, while the army is whole. */
const BURN_ORDER = [6, 1, 2, 3];
/**
 * The push as a person plays it on Normal, given every 5 s: hold everything at the camp until `gatherMinutes`, then the whole army goes as one group down `BURN_ORDER`. It attack-moves to a
 * block and, once a quarter of it is there, shoots the block and not its guards: the mission counts blocks. Six units peel off to a repair crew while the army can spare them. (`pushBlocks`
 * feeds units in as they are built and clears each guard team first, which the Normal guards beat.) Not one lucky start, but the fight is close and a small change in the build-up can swing a
 * single start: last measured, going at 8, 8.5, 9 and 11 minutes won and going at 9.5 and 10.5 lost. 9 also won with the stall tracker's earlier behaviour. Call it every tick.
 */
export function massedBurn(run: Run, tick: number, gatherMinutes = 9): void {
  if (tick % 150 !== 0) return;
  const send = (type: string, objects: GameObject[], rest: object): void => { if (objects.length > 0) run.host.handle({ t: 'command', command: { type, player: 1, objects: objects.map((o) => o.id), ...rest } as never }); };
  const beat = tick % 300 === 0; // attack-moves are renewed every 10 s: more often and the units never stop to fire
  const army = owned(run, 1).filter(armed);
  if (tick < gatherMinutes * MINUTE) {
    if (beat) send('attackMove', army.filter((o) => Math.hypot(o.pos.x - 3000, o.pos.y - 1150) > 350), { to: CAMP });
    return;
  }
  let rest = army;
  const crew = crewsOf(run)[0];
  if (crew !== undefined && army.length > 14) {
    const near = [...army].sort((a, b) => Math.hypot(a.pos.x - crew.pos.x, a.pos.y - crew.pos.y) - Math.hypot(b.pos.x - crew.pos.x, b.pos.y - crew.pos.y)).slice(0, 6);
    send('attackMove', near, { to: { x: crew.pos.x, y: crew.pos.y } });
    rest = army.filter((o) => !near.includes(o));
  }
  const live = blocksOf(run);
  const t = BLOCK_AT.find((b) => b.n === (BURN_ORDER.find((n) => live.has(n)) ?? [...live.keys()][0]));
  if (t === undefined) return;
  const close = rest.filter((o) => Math.hypot(o.pos.x - t.x, o.pos.y - t.y) < 500).length;
  if (close >= rest.length / 4) send('attackObject', rest, { target: live.get(t.n)!.id });
  else if (beat) send('attackMove', rest, { to: { x: t.x, y: t.y } });
}
