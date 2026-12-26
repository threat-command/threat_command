// Test-play (MK-9, docs/plans/maps-2050.md 5.3 "Test-play setup"): the setup's slots (who plays at each start and with which side), the options it hands `testPlay`, and the in-game
// menu Escape opens (Resume, Restart, Return to editor) while the test game is paused. Pure, so Node tests drive both.
import type { EditorApi, EditorState, TestPlayOptions } from '../api';

export type Who = 'you' | 'ai' | 'off';
export interface SlotChoice { start: number; who: Who; side: string }
export interface TestPlayForm { slots: SlotChoice[]; difficulty: TestPlayOptions['difficulty']; cash: number }

export const CASH_CHOICES: readonly number[] = [5000, 10000, 20000, 50000];
export const DIFFICULTIES: readonly { id: TestPlayOptions['difficulty']; label: string }[] = [{ id: 'easiest', label: 'Easiest' }, { id: 'easy', label: 'Easy' }, { id: 'normal', label: 'Normal' }, { id: 'hard', label: 'Hard' }];

/** You at start 1 against one AI at start 2; other starts are left empty. Sides alternate. */
export function defaultTestPlay(s: Pick<EditorState, 'players' | 'testPlaySides'>, prev: TestPlayForm | null = null): TestPlayForm {
  const sides = s.testPlaySides.map((x) => x.id);
  const side = (i: number): string => sides[i % Math.max(1, sides.length)] ?? '';
  const slots = s.players.map((p, i) => {
    const old = prev?.slots.find((x) => x.start === p.index);
    return old ?? { start: p.index, who: (i === 0 ? 'you' : i === 1 ? 'ai' : 'off') as Who, side: side(i) };
  });
  return { slots, difficulty: prev?.difficulty ?? 'normal', cash: prev?.cash ?? 10000 };
}

/** Makes a start yours, an AI's or empty. Only one start can be yours: the start that was yours becomes an AI. */
export function setWho(f: TestPlayForm, start: number, who: Who): TestPlayForm {
  return { ...f, slots: f.slots.map((x) => (x.start === start ? { ...x, who } : who === 'you' && x.who === 'you' ? { ...x, who: 'ai' } : x)) };
}

export function setSide(f: TestPlayForm, start: number, side: string): TestPlayForm {
  return { ...f, slots: f.slots.map((x) => (x.start === start ? { ...x, side } : x)) };
}

/** The options for `testPlay`, or why the game cannot start. With no start of yours, two or more AIs play while you watch. */
export function optionsOf(f: TestPlayForm): { ok: true; options: TestPlayOptions; summary: string } | { ok: false; reason: string } {
  const playing = f.slots.filter((x) => x.who !== 'off');
  if (playing.length < 2) return { ok: false, reason: 'Put at least two starts in play.' };
  const mine = playing.filter((x) => x.who === 'you');
  if (mine.length > 1) return { ok: false, reason: 'Only one start can be yours.' };
  const mode: TestPlayOptions['mode'] = mine.length === 1 ? 'play' : 'watch';
  const ais = playing.length - mine.length;
  const summary = mode === 'play'
    ? `You at start ${mine[0]?.start} against ${ais} ${ais === 1 ? 'AI' : 'AIs'}.`
    : `${playing.length} AIs play each other while you watch.`;
  return { ok: true, summary, options: { mode, difficulty: f.difficulty, cash: f.cash, slots: playing.map((x) => ({ start: x.start, who: x.who === 'you' ? 'you' : 'ai', side: x.side })) } };
}

/**
 * The menu Escape opens during a test game. While it is open the game is paused; Resume (or Escape again) closes it, Restart starts the same test again, Return to editor ends the
 * game and brings the editor back as it was.
 */
export class TestPlayMenu {
  open = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly api: Pick<EditorApi, 'setTestPlayPaused' | 'returnFromTestPlay' | 'testPlay'>, private readonly last: () => TestPlayOptions | null) {}

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private set(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    this.api.setTestPlayPaused(open);
    for (const fn of [...this.listeners]) fn();
  }

  /** A key during a test game: Escape opens or closes the menu. Returns true when the key was the menu's (the caller stops it reaching the game). */
  key(key: string, testing: boolean): boolean {
    if (!testing) { if (this.open) this.set(false); return false; }
    if (key !== 'Escape') return false;
    this.set(!this.open);
    return true;
  }

  resume(): void { this.set(false); }

  returnToEditor(): void {
    this.open = false;
    for (const fn of [...this.listeners]) fn();
    this.api.returnFromTestPlay();
  }

  async restart(): Promise<void> {
    const opts = this.last();
    this.returnToEditor();
    if (opts !== null) await this.api.testPlay(opts);
  }
}
