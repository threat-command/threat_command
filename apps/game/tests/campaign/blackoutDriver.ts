// The scripted player for mission 4.4 "Blackout" (docs/plans/campaign-act4.md section 2, 4.4): the autopilot builds for slot 1, and this driver gives the orders it does not know, as a person
// would. The starting group clears the survey post, waits at the wall out of the ring's reach until the mast is charged, fires the Blackout there and pushes the Command Hub. Once the Hub is down
// (the failover), the whole army takes the two relays, one Blackout each, as the mast recharges. Stateless apart from `tally`, so a saved game and its restored copies carry on the same way.
import { commandButtons } from '@threat-command/sim';
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { owned } from './missionDriver';
import type { Pt } from './missionDriver';
export const ID = 'blackout';

type GameObject = ReturnType<World['objects']>[number];
const MAST = 'u2050.Blackout';
const COMMAND = 'u2050.Cmd_PowerBlackout';
const POWER = 'u2050.Power_Blackout';
const HUB = 'u2050.CommandHub';
const RELAY = 'u2050.OpsCenter';
const AUGER = 'u2050.Auger';
const doc = missionDoc(ID);
const area = (id: string): Pt => { const a = doc.areas.find((x) => x.id === id)!; return { x: a.circle[0], y: a.circle[1] }; };
export const POST = area('post');
export const WALL = area('wall');
/** The Hub stands where Argent starts (start 6). */
export const HUB_AT: Pt = { x: 4905.3, y: 1900 };
const near = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (ps: Pt[]): Pt => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length });

/** How close the strike must be to the wall (the staging point, out of every defence's reach) before the Blackout is fired there. */
const AT_WALL = 250;
/** How close the army must be to a relay before its Blackout is fired. */
const AT_RELAY = 700;
/** An enemy this near the army or the relay is fought before the relay is. */
const GUARD_REACH = 300;
/** A later wave: how many must have gathered at the wall (within `GATHERED` of it) before it goes in. */
const WAVE = 14;
const GATHERED = 450;

export const mastOf = (run: Run): GameObject | undefined => owned(run, 1).find((o) => o.template.id === MAST);
/** The mast's button is ready (charged, powered, not mid-run). */
export function mastReady(run: Run): boolean {
  const m = mastOf(run);
  return m !== undefined && commandButtons(run.world, 1, [m.id]).find((b) => b.command === COMMAND)?.state === 'active';
}
/** Presses the Blackout (no target). */
export function fire(run: Run): void {
  const m = mastOf(run);
  if (m !== undefined) run.host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: [m.id], power: POWER } as never });
}

/** The armed units of slot 1 (not structures): what the army is. */
export const armyOf = (run: Run): GameObject[] => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
/** The live Command Hub of Argent's AI, or undefined once it has fallen. */
export const hubOf = (run: Run): GameObject | undefined => owned(run, 2).find((o) => o.template.id === HUB);
/** The live relays of the script player (the failover team), in id order. */
export const relaysOf = (run: Run): GameObject[] => owned(run, 3).filter((o) => o.template.id === RELAY).sort((a, b) => a.id - b.id);
/** Argent's units still standing at the survey post. */
export const postHeld = (run: Run): boolean => owned(run, 3).some((u) => !u.template.kinds.includes('structure') && near(u.pos, POST) < 400);

/** What the driver has done, kept for a save: the ids of the wave (the starting group on its first call), the launch ticks of each Blackout it fired, and how many went in while a wave is inside. */
export interface Tally { strike: number[]; fired: number[]; inside: number; waves: number }
export const newTally = (): Tally => ({ strike: [], fired: [], inside: 0, waves: 0 });

/** The foes an army can shoot at from `at`: enemy armed things within `r` of the army, units before structures, nearest first. */
function foesNear(run: Run, c: Pt, r: number): GameObject[] {
  const foes = run.world.objects().filter((o) => (o.owner === 2 || o.owner === 3) && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable') && near(o.pos, c) < r);
  return foes.sort((a, b) => (Number(a.template.kinds.includes('structure')) - Number(b.template.kinds.includes('structure'))) || near(a.pos, c) - near(b.pos, c));
}

/**
 * A person's fight: the army right-clicks the nearest armed enemy within `r` of it, so the whole army fires on one target; with none in reach it attack-moves to `to`.
 * (An attack-move alone leaves some units standing in front of a small garrison being shot.)
 */
function engage(run: Run, army: GameObject[], to: Pt, r = 450): void {
  if (army.length === 0) return;
  const c = mean(army.map((u) => u.pos));
  const t = foesNear(run, c, r)[0];
  const ids = army.map((u) => u.id);
  if (t === undefined) run.host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: ids, to } });
  else run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: ids, target: t.id } });
}

/**
 * The push: the Mandates screen (they fight whatever stands in the way on the attack-move to `to`), and the Augers break structures, each one on the nearest enemy structure
 * within reach of them, the Hub included. With none in reach the Augers attack-move on.
 */
function push(run: Run, army: GameObject[], to: Pt): void {
  const augers = army.filter((u) => u.template.id === AUGER);
  const mandates = army.filter((u) => u.template.id !== AUGER);
  // while the ring is dark (slot 3 browned out by the Blackout, 10 s) the Mandates walk straight through the gate; once it is lit again they fight what is in front of them
  const dark = (run.world.players[3] as { brownOut?: boolean } | undefined)?.brownOut === true;
  if (dark && hubOf(run) !== undefined) run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: mandates.map((u) => u.id), to } });
  else engage(run, mandates, to);
  if (augers.length === 0) return;
  // the Hub itself first: the Augers go straight for it while the Blackout keeps its defences dark, and break whatever else stands once it is down
  const hub = hubOf(run);
  const ids = augers.map((u) => u.id);
  if (hub !== undefined) { run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: ids, target: hub.id } }); return; }
  run.host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: ids, to } });
}

/** The Core's research chain (the Mandate needs the Escalation Protocol) and the walkers the Colossus builds with idle cash, as in the mission's first minutes. */
const RESEARCH = ['u2050.Upgrade_FirewallI', 'u2050.Upgrade_FirewallII', 'u2050.Upgrade_EscalationProtocol'];
const WALKERS = ['u2050.Mandate', 'u2050.Writ'];
/** Presses the next research step and queues walkers at each Fabricator while the army is under `cap` and the cash holds. A refused press changes nothing. */
export function reinforce(run: Run, cap = 60): void {
  const core = owned(run, 1).find((o) => o.template.id === 'u2050.Core');
  if (core !== undefined) for (const up of RESEARCH) run.host.handle({ t: 'command', command: { type: 'upgrade', player: 1, objects: [core.id], upgrade: up } as never });
  const me = run.world.players[1] as { money?: number; brownOut?: boolean } | undefined;
  // a person does not train into a brown-out: every walker draws power
  if (armyOf(run).length >= cap || (me?.money ?? 0) < 1700 || me?.brownOut === true) return;
  for (const f of owned(run, 1).filter((o) => o.template.id === 'u2050.Fabricator'))
    for (const w of WALKERS) run.host.handle({ t: 'command', command: { type: 'train', player: 1, objects: [f.id], template: w, count: 1 } as never });
}

export interface DriveOptions {
  /** Fire the Blackout whenever the army is in position (default). `false` is the logged no-Blackout run: the army goes in anyway. */
  blackout?: boolean;
}

/**
 * Given every 5 s (150 ticks), the driver's orders for the tick. Returns the phase it acted in: 'post', 'wall', 'push', 'relays' or 'idle' (nothing left to order).
 *  - post: while Argent's post stands, the strike clears it (the optional objective).
 *  - wall: the wave waits at the wall until the mast is charged, then fires there and goes in. The first wave is the starting group; after a wave is spent the army gathers
 *    at the wall again, and the next one goes once enough have gathered, on the next charge.
 *  - push: the wave fights into the gate and on to the Hub.
 *  - relays: once the Hub is down, the whole army takes the relays one at a time, the mast firing as each comes up.
 */
export function driveBlackout(run: Run, tally: Tally, o: DriveOptions = {}): string {
  const blackout = o.blackout !== false;
  const armed = armyOf(run);
  if (tally.strike.length === 0) tally.strike = armed.map((u) => u.id);
  const strike = armed.filter((u) => tally.strike.includes(u.id));
  reinforce(run);
  const hub = hubOf(run);
  // the Hub is still up: the post, then the wall, then the push
  if (hub !== undefined) {
    if (postHeld(run)) { engage(run, strike, POST); return 'post'; }
    // the wave inside is spent once two thirds of it are gone
    if (tally.inside > 0 && strike.length * 3 <= tally.inside) tally.inside = 0;
    if (tally.inside > 0) { push(run, strike, HUB_AT); return 'push'; }
    const first = tally.waves === 0;
    const gathered = first ? strike : armed.filter((u) => near(u.pos, WALL) < GATHERED);
    const ready = first ? strike.length > 0 && near(mean(strike.map((u) => u.pos)), WALL) < AT_WALL : gathered.length >= WAVE;
    if (ready && mastReady(run)) {
      if (blackout) { fire(run); tally.fired.push(run.world.tick); }
      tally.strike = gathered.map((u) => u.id);
      tally.inside = gathered.length;
      tally.waves++;
      push(run, gathered, HUB_AT);
      return 'wall';
    }
    engage(run, first ? strike : armed, WALL, 0);
    return 'wall';
  }
  // the Hub is down: the failover is on, and the whole army takes the relays
  const target = relaysOf(run)[0];
  if (target === undefined || armed.length === 0) return 'idle';
  const c = mean(armed.map((u) => u.pos));
  if (blackout && mastReady(run) && near(c, target.pos) < AT_RELAY) { fire(run); tally.fired.push(run.world.tick); }
  // the guard the failover stood up is fought first, then the relay
  const guard = foesNear(run, c, GUARD_REACH).find((o) => !o.template.kinds.includes('structure'));
  run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: armed.map((u) => u.id), target: (guard ?? target).id } });
  return 'relays';
}
