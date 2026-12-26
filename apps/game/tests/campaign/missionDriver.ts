// What the four Act 1 missions' headless tests share (docs/plans/campaign-act1.md, "Mission headless"): reading the mission's state and the scripted orders for slot 1, as a person would give them.
import type { FromSim } from '../../src/sim/protocol';
import type { Run } from './missionHost';
import { lastMission } from './missionHost';

export const MINUTE = 1800;
export interface Pt { x: number; y: number }

export const owned = (run: Run, owner: number) => run.world.objects().filter((o) => o.owner === owner);
export const objectiveStates = (run: Run): Record<string, string> => Object.fromEntries((run.world.mission?.()?.objectives ?? []).map((o) => [o.id, o.state]));
/** The tick a timer ends at, as the world has it. */
export const timerEnd = (run: Run, id: string): number | undefined => run.world.mission?.()?.timers?.find((t) => t.id === id)?.end;
/** The game-over message that ends the game (a defeat notice has `over: false`). */
export const finalOver = (run: Run) => run.messages.find((m): m is Extract<FromSim, { t: 'gameOver' }> => m.t === 'gameOver' && m.over);

const isUnit = (o: { template: { kinds: string[] } }) => !o.template.kinds.includes('structure');
const army = (run: Run) => owned(run, 1).filter(isUnit);

export function order(run: Run, ids: number[], to: Pt, type: 'move' | 'attackMove' = 'move'): void {
  if (ids.length > 0) run.host.handle({ t: 'command', command: { type, player: 1, objects: ids, to } });
}

/** Slot 1's units of a template, by id. */
export const idsOf = (run: Run, template: string): number[] => owned(run, 1).filter((o) => o.template.id === `u2050.${template}`).map((o) => o.id);

/** 1.3, the naive rush the mission must not reward: the first Kite runs to the second position, the second Kite to the third and the Shade to the first. Any one unit in a position's area finds it. Given once, at tick 0. */
export function drivePine(run: Run, tick: number): void {
  if (tick !== 0) return;
  const kites = idsOf(run, 'Kite');
  order(run, [kites[0]!], { x: 2550, y: 1400 });
  order(run, [kites[1]!], { x: 700, y: 2000 });
  order(run, idsOf(run, 'Shade'), { x: 1700, y: 650 });
}

/**
 * 1.3, a reasonable win: a position needs two units in it at once, so the three fliers go together, Shade and Kites, to each open position in turn (A, B, C). Re-ordered every half second. The ground party stays at the drop.
 */
export function drivePineTour(run: Run, tick: number): void {
  if (tick % 15 !== 0) return;
  const st = objectiveStates(run);
  const post = st['findA'] === 'active' ? { x: 1700, y: 650 } : st['findB'] === 'active' ? { x: 2550, y: 1400 } : { x: 700, y: 2000 };
  order(run, army(run).filter((o) => o.template.id === 'u2050.Kite' || o.template.id === 'u2050.Shade').map((o) => o.id), post);
}

/**
 * 1.4: the escort stands where the live convoy's ambush will spring, Menders a little behind (the convoy's Darts outrun it, so it goes ahead of the convoy, not with it), and falls back
 * to the quay between convoys. Every second.
 */
export function driveLift(run: Run, tick: number): void {
  if (tick % 60 !== 30) return;
  const st = objectiveStates(run);
  const post = st['c1'] === 'active' ? { x: 1100, y: 3050 } : st['c2'] === 'active' ? { x: 1200, y: 2000 } : st['c3'] === 'active' ? { x: 1000, y: 1150 } : { x: 700, y: 3600 };
  const units = army(run);
  order(run, units.filter((o) => o.template.id.includes('Mender')).map((o) => o.id), { x: post.x - 80, y: post.y });
  order(run, units.filter((o) => !o.template.id.includes('Mender')).map((o) => o.id), post, 'attackMove');
}
