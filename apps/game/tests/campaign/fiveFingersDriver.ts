// The scripted player for mission 2.1 (docs/plans/campaign-act2.md section 2). Two players share the Jacks' Override on a Kiln pool vehicle, given as a person gives it (`specialPower` with the Jack's
// ability, aimed at a vehicle): `driveMass`, which wins the mission on its own (no autopilot), and `drive`, the autopilot's helper the save and load test plays.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { owned } from './missionDriver';
import { huntNearest } from './landfallDriver';
export const ID = 'five-fingers';

type GameObject = ReturnType<World['objects']>[number];
export const JACK = 'u2050.Jack';
export const OVERRIDE = 'u2050.Ability_JackJackOverride';
/** Within this of the vehicle a Jack sees it and the Override reaches it (vision 150, range 200). */
const NEAR = 150;
export const FINGERS = ['finger1', 'finger2', 'finger3', 'finger4', 'finger5'];

/** The ids a mission team has recorded (the world's own mission state). */
export const membersOf = (run: Run, team: string): readonly number[] => run.world.missionState?.teams.find((t) => t.id === team)?.members ?? [];

/** The pool's vehicles that are still in the world (the team's recorded members), whoever owns them now. */
export function poolOf(run: Run, team: string): GameObject[] {
  const ids = new Set(membersOf(run, team));
  return run.world.objects().filter((o) => ids.has(o.id));
}

/** How many of the five pools hold a vehicle of slot 1. */
export function poolsHeld(run: Run): number {
  return FINGERS.filter((f) => poolOf(run, f).some((o) => o.owner === 1)).length;
}

/**
 * Every Jack of slot 1 presses Override on a pool vehicle still Kiln's, each Jack on a different pool, preferring pools slot 1 holds nothing from, nearest first. A Jack in its reload has its
 * command refused (the sim says so), which costs nothing: the next call tries again. Returns how many Jacks were ordered.
 */
export function stealPools(run: Run): number {
  const { host } = run;
  const jacks = owned(run, 1).filter((o) => o.template.id === JACK);
  const taken = new Set<string>();
  let ordered = 0;
  for (const jack of jacks) {
    const options = FINGERS
      .filter((f) => !taken.has(f))
      .map((f) => ({ f, prey: poolOf(run, f).filter((o) => o.owner !== 1 && o.template.kinds.includes('vehicle')) }))
      .filter((p) => p.prey.length > 0)
      .map((p) => ({ ...p, held: poolOf(run, p.f).some((o) => o.owner === 1) ? 1 : 0, d: Math.hypot(p.prey[0]!.pos.x - jack.pos.x, p.prey[0]!.pos.y - jack.pos.y) }))
      .sort((a, b) => a.held - b.held || a.d - b.d);
    const pick = options[0];
    if (pick === undefined) continue;
    taken.add(pick.f);
    const prey = pick.prey.sort((a, b) => Math.hypot(a.pos.x - jack.pos.x, a.pos.y - jack.pos.y) - Math.hypot(b.pos.x - jack.pos.x, b.pos.y - jack.pos.y))[0]!;
    // out of the Jack's sight (150) the press is refused, so a person walks it up first: move to the vehicle, then press the Override
    const gap = Math.hypot(prey.pos.x - jack.pos.x, prey.pos.y - jack.pos.y);
    if (gap > NEAR) host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [jack.id], to: { x: prey.pos.x + ((jack.pos.x - prey.pos.x) / gap) * 90, y: prey.pos.y + ((jack.pos.y - prey.pos.y) / gap) * 90 } } });
    else host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: [jack.id], power: OVERRIDE, target: prey.id } as never });
    ordered++;
  }
  return ordered;
}

/** Slot 1's armed units (the ones a hunt sends). */
export const armedOf = (run: Run): GameObject[] => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));

/**
 * The scripted help in one place: Jacks steal every 5 s until three pools are held; once `break` is active, from `from` on and with at least `minArmy` armed units, the army hunts the nearest Kiln
 * object every `every` ticks (a person masses the army before sending it, so a trickle does not walk into the Kiln guns).
 */
export function drive(run: Run, tick: number, from: number, minArmy = 30, every = 450): void {
  if (tick % 150 === 0 && poolsHeld(run) < 3) stealPools(run);
  const brk = run.world.mission?.()?.objectives.find((o) => o.id === 'break')?.state === 'active';
  if (brk && tick >= from && tick % every === 0 && armedOf(run).length >= minArmy) huntNearest(run);
}

interface Pt { x: number; y: number }

// ---- the win: a massed push, no autopilot ----
// A person's plan, as it wins by hand: Jacks steal three pools, Partisans take both War Factories for their free troops, a Cache goes by each of the two home docks (a lost one is saved for and
// rebuilt), three Camps print Barbs, whatever waits at home meets a raider, nothing goes forward until the whole force stands, then it goes together and later Barbs follow in groups. It plays
// slot 1 alone: the autopilot spends on one Camp and orders the same army about.

export interface MassPlan { camps: number; tinkers: number; push: number; wave: number }
export const MASS_PLAN: MassPlan = { camps: 3, tinkers: 11, push: 45, wave: 12 };

/** Where the force gathers: by the Camps, short of the south factory. */
const STAGE: Pt = { x: 2900, y: 3150 };
const KILN: Pt = { x: 800, y: 800 };
const CAMPS: readonly Pt[] = [{ x: 3050, y: 3450 }, { x: 3300, y: 3150 }, { x: 2800, y: 3650 }];

/** Whether `o` is the u2050 template of this short name. */
const is = (o: GameObject, name: string): boolean => o.template.id === `u2050.${name}`;
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** `asked`: the tick each waiting unit was last told to gather. Telling a crowd again too soon puts every one back at the end of the path queue, and none leaves. */
interface State { sent: Set<number>; asked: Map<number, number>; tries: number }
const states = new WeakMap<Run, State>();

const command = (run: Run, c: Record<string, unknown>): void => run.host.handle({ t: 'command', command: { player: 1, ...c } as never });

/** The two docks by the home corner, the nearer to the Hideout first: a Cache goes by each. */
const homeDocks = (run: Run, hideout: GameObject): GameObject[] => run.world.objects().filter((o) => is(o, 'SupplyDock')).sort((a, b) => dist(a.pos, hideout.pos) - dist(b.pos, hideout.pos)).slice(0, 2);

/** A Tinker builds the next missing structure (a Cache by each home dock, then the Camps) near its planned spot; a refused spot is tried again beside it. Returns the money to keep back for it. */
function build(run: Run, mine: GameObject[], plan: MassPlan, s: State): number {
  const hideout = mine.find((o) => is(o, 'Hideout'));
  if (hideout === undefined) return 0;
  const camps = mine.filter((o) => is(o, 'Camp')).length;
  const caches = mine.filter((o) => is(o, 'Cache'));
  const bare = homeDocks(run, hideout).find((d) => !caches.some((c) => dist(c.pos, d.pos) < 300));
  // one Cache, then the Camps, then the second Cache
  const next = caches.length === 0 ? 'Cache' : camps < plan.camps ? 'Camp' : bare !== undefined ? 'Cache' : undefined;
  const half = mine.find((o) => o.template.kinds.includes('structure') && o.status.underConstruction);
  const tinker = mine.find((o) => is(o, 'Tinker'));
  if (tinker === undefined) return 0;
  if (half !== undefined) { command(run, { type: 'resumeBuild', objects: [tinker.id], target: half.id }); return 0; }
  if (next === undefined) return 0;
  const n = s.tries++;
  // the Camps stand forward of the base, well apart and in the open: ringed round the Hideout they penned their own Barbs in
  const around = next === 'Cache' ? { x: bare!.pos.x + (hideout.pos.x - bare!.pos.x) * 0.25, y: bare!.pos.y + (hideout.pos.y - bare!.pos.y) * 0.25 } : CAMPS[camps]!;
  const a = n * 0.9, r = 20 * (n % 10);
  command(run, { type: 'build', objects: [tinker.id], template: `u2050.${next}`, pos: { x: around.x + Math.cos(a) * r, y: around.y + Math.sin(a) * r }, yaw: 0 });
  return next === 'Cache' ? 1200 : 0;
}

/** One tick of the winning plan; call it before every `stepOnce`. */
export function driveMass(run: Run, tick: number, plan: MassPlan = MASS_PLAN): void {
  let s = states.get(run);
  if (s === undefined) states.set(run, s = { sent: new Set(), asked: new Map(), tries: 0 });
  if (tick % 150 === 0 && poolsHeld(run) < 3) stealPools(run);
  if (tick % 30 !== 15) return;
  const mine = owned(run, 1);
  const keep = build(run, mine, plan, s);
  const hideout = mine.find((o) => is(o, 'Hideout'));
  if (hideout !== undefined && mine.filter((o) => is(o, 'Tinker')).length < plan.tinkers && tick % 150 === 15) command(run, { type: 'train', objects: [hideout.id], template: 'u2050.Tinker' });
  // a person saves for a lost (or second) Cache instead of spending every coin on Barbs
  const money = (): number => run.world.players[1]!.money;
  if (tick % 180 === 15) {
    for (const camp of mine.filter((o) => is(o, 'Camp') && !o.status.underConstruction)) if (money() >= keep + 500) command(run, { type: 'train', objects: [camp.id], template: 'u2050.Barb' });
  }

  // Tinkers do not start on the scrap by themselves: every one but the builder is sent to a dock that has a Cache, shared between them, again every 10 s (one sent home by a fight goes back)
  const caches = mine.filter((o) => is(o, 'Cache') && !o.status.underConstruction);
  const docks = run.world.objects().filter((o) => is(o, 'SupplyDock'));
  if (caches.length > 0 && docks.length > 0 && tick % 300 === 15) {
    const worked = caches.map((c) => docks.reduce((a, b) => (dist(a.pos, c.pos) <= dist(b.pos, c.pos) ? a : b)));
    const hands = mine.filter((o) => is(o, 'Tinker')).slice(1).map((o) => o.id);
    worked.forEach((dock, i) => {
      const some = hands.filter((_, j) => j % worked.length === i);
      if (some.length > 0) command(run, { type: 'dock', objects: some, target: dock.id });
    });
  }

  // the two War Factories, the nearer first: every Partisan presses capture on one not yet ours
  const factory = run.world.objects().filter((o) => is(o, 'obj.WarFactory') && o.owner !== 1).sort((a, b) => dist(b.pos, KILN) - dist(a.pos, KILN))[0];
  const partisans = mine.filter((o) => is(o, 'Partisan'));
  if (factory !== undefined && tick % 450 === 15) {
    for (const p of partisans) {
      if (dist(p.pos, factory.pos) > 120) command(run, { type: 'move', objects: [p.id], to: { x: factory.pos.x + 60, y: factory.pos.y + 60 } });
      else command(run, { type: 'specialPower', objects: [p.id], power: 'u2050.Ability_PartisanCapture', target: factory.id });
    }
  }

  // stolen vehicles and Jacks stay home; everything else armed is the force
  const force = mine.filter((o) => is(o, 'Barb') || is(o, 'Razor') || (factory === undefined && is(o, 'Partisan')));
  const waiting = force.filter((o) => !s!.sent.has(o.id));
  const need = s.sent.size === 0 ? plan.push : plan.wave;
  const go = waiting.length >= need && run.world.mission?.()?.objectives.find((o) => o.id === 'break')?.state === 'active';
  if (go) for (const o of waiting) { s.sent.add(o.id); s.asked.delete(o.id); }
  if (tick % 150 !== 15) return;
  // an enemy near anything of ours is met by everything waiting at home
  const own = mine.filter((o) => o.template.kinds.includes('structure') && !o.template.id.startsWith('obj.'));
  const raid = run.world.objects().find((o) => (o.owner === 2 || o.owner === 3) && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && own.some((b) => dist(b.pos, o.pos) < 500));
  if (raid !== undefined) {
    const home = waiting.filter((o) => !s!.sent.has(o.id)).map((o) => o.id);
    if (home.length > 0) command(run, { type: 'attackMove', objects: home, to: raid.pos });
    for (const id of home) s.asked.delete(id);
  }
  const gather = raid !== undefined ? [] : waiting.filter((o) => !s!.sent.has(o.id) && dist(o.pos, STAGE) > 200 && tick - (s!.asked.get(o.id) ?? -1e9) >= 1800).map((o) => o.id);
  for (const id of gather) s.asked.set(id, tick);
  if (gather.length > 0) command(run, { type: 'attackMove', objects: gather, to: STAGE });
  // the sent force attacks the Kiln structure nearest to its front, all together; a unit is told again only every 30 s (see `asked`)
  const sent = force.filter((o) => s!.sent.has(o.id));
  const targets = run.world.objectsOf(2).filter((o) => o.template.kinds.includes('structure'));
  if (sent.length === 0 || targets.length === 0) return;
  const front = sent.reduce((a, b) => (dist(a.pos, KILN) <= dist(b.pos, KILN) ? a : b));
  const target = targets.reduce((a, b) => (dist(a.pos, front.pos) <= dist(b.pos, front.pos) ? a : b));
  const told = sent.filter((o) => tick - (s!.asked.get(o.id) ?? -1e9) >= 900).map((o) => o.id);
  for (const id of told) s.asked.set(id, tick);
  if (told.length > 0) command(run, { type: 'attackMove', objects: told, to: target.pos });
}
