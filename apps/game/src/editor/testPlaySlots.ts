// Who plays where in a test game (docs/plans/maps-2050.md 5.3 "Test-play setup", MK-9): the setup screen's slots travel to the App as one URL-style parameter, `slots`, the same way
// `ai`, `autopilot` and `cash` do. `1:you:fx.AiUsa,2:ai:fx.AiChina` is you at start 1 against an AI at start 2. Pure, so the encoding and its checks are tested in Node.
import type { TestPlaySlot } from './api';

/** A start's colour in the game's colour list (`PLAYER_COLORS` of the setup screen: Gold, Red, Blue, Green, Orange, Cyan, Purple, Pink), in the editor's start order. */
export const START_COLOR_INDEX: readonly number[] = [2, 1, 3, 0, 6, 5, 4, 7];

export function encodeTestSlots(slots: readonly TestPlaySlot[]): string {
  return slots.map((s) => `${s.start}:${s.who}:${s.side}`).join(',');
}

export interface DecodedSlot { start: number; who: 'you' | 'ai'; side: string; color: number }

/**
 * The slots of a `slots` parameter, checked against the map: every start exists and is used once, at most one is yours, at least two play. The slot played by you comes first (the
 * sim's player 1 is the person at the keyboard); with none, the first slot is the one the autopilot plays. Throws a sentence the status line can show.
 */
export function decodeTestSlots(text: string, starts: number, sides: readonly string[]): DecodedSlot[] {
  const out: DecodedSlot[] = [];
  for (const part of text.split(',').map((p) => p.trim()).filter((p) => p !== '')) {
    const m = /^(\d+):(you|ai):([A-Za-z0-9._-]+)$/.exec(part);
    if (m === null) throw new Error(`"${part}" is not start:you|ai:side`);
    const start = Number(m[1]);
    if (!(start >= 1 && start <= starts)) throw new Error(`the map has no start ${start}`);
    if (out.some((s) => s.start === start)) throw new Error(`start ${start} is given twice`);
    const side = m[3] as string;
    if (!sides.includes(side)) throw new Error(`"${side}" is not a side of this test game`);
    out.push({ start, who: m[2] as 'you' | 'ai', side, color: START_COLOR_INDEX[start - 1] ?? 0 });
  }
  if (out.length < 2) throw new Error('a test game needs at least two starts in play');
  if (out.filter((s) => s.who === 'you').length > 1) throw new Error('only one start can be yours');
  const mine = out.findIndex((s) => s.who === 'you');
  if (mine > 0) out.unshift(...out.splice(mine, 1));
  return out;
}
