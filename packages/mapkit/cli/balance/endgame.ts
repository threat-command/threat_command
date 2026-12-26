// The endgame signal of one match (FI-8 step A3): the attack waves a side sends, read from the sim's command log (`world.commandLog()`, the AI's own orders). Pure: a test feeds it a hand-written log.
import type { LoggedCommand, ObjectId } from '@threat-command/sim';

/** Two attack orders this close (5 seconds at 30 ticks a second) belong to one wave. */
export const WAVE_GAP_TICKS = 5 * 30;

/** One wave: the distinct units the AI ordered to attack in one burst, when the first order was given. */
export interface Wave { tick: number; size: number; orders: number }

/** The orders that send units at the enemy. `followPath` counts only with `attack` set (an army that walks a path and fights what it meets); `enterAndCollide` is left out (a special-case order, not an advance). */
export const isAttackOrder = (c: LoggedCommand['command']): boolean =>
  c.type === 'attackMove' || c.type === 'attackObject' || c.type === 'attackPosition' || c.type === 'hunt' || c.type === 'attackArea' || (c.type === 'followPath' && c.attack === true);

/** The waves each player sent, in order: attack orders from the AI, grouped by a gap of at most `WAVE_GAP_TICKS`. A wave's size is the number of distinct objects ordered in it. */
export function wavesOf(log: readonly LoggedCommand[]): Record<number, Wave[]> {
  const open = new Map<number, { wave: Wave; ids: Set<ObjectId>; last: number }>();
  const out: Record<number, Wave[]> = {};
  const close = (player: number): void => {
    const o = open.get(player);
    if (o === undefined) return;
    (out[player] ??= []).push({ tick: o.wave.tick, size: o.ids.size, orders: o.wave.orders });
    open.delete(player);
  };
  for (const e of log) {
    if (e.source !== 'ai' || !isAttackOrder(e.command)) continue;
    const { player } = e.command;
    const objects = 'objects' in e.command ? e.command.objects : [];
    const cur = open.get(player);
    if (cur === undefined || e.tick - cur.last > WAVE_GAP_TICKS) close(player);
    const w = open.get(player) ?? { wave: { tick: e.tick, size: 0, orders: 0 }, ids: new Set<ObjectId>(), last: e.tick };
    // `size` is filled in when the wave closes (the distinct ids); it stays 0 while the wave is open
    w.wave.orders++;
    w.last = e.tick;
    for (const id of objects) w.ids.add(id);
    open.set(player, w);
  }
  for (const player of [...open.keys()]) close(player);
  return out;
}
