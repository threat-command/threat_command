// What the options screens and the in-game HUD say about the game's mod (docs/plans/mod-app.md 3.6, 5.1, 5.2): the tooltip of Zero Hour's "Mod Units" button, the status line of
// 2050's Mods row, and the mod chip both games' HUDs show in a game. Pure text over small status records the App keeps up to date, so a test hands in literals.

export interface ModsStatus {
  /** The game's name for the line ("2050"). */
  readonly game: string;
  /** `?mods=off`: the page ignores the saved mods. */
  readonly off: boolean;
  /** The label of the active mod, null for Vanilla. */
  readonly mod: string | null;
  /** The number of patches in it. */
  readonly changes: number;
  /** A live change the running game refused: the rest waits for the next game. */
  readonly restartNeeded: boolean;
  /** Why the active mod cannot be read or no longer applies; null when it does. */
  readonly problem: string | null;
}

export const noMods = (game: string): ModsStatus => ({ game, off: false, mod: null, changes: 0, restartNeeded: false, problem: null });

const changesOf = (n: number): string => `${n} change${n === 1 ? '' : 's'}`;

/** The one-line state: `Vanilla`, `Mod: Cheap tanks, 12 changes`. */
export function modsLabel(s: ModsStatus): string {
  if (s.off) return 'Mods are off (?mods=off)';
  if (s.problem !== null) return `Mod problem: ${s.problem}`;
  if (s.mod === null) return 'Vanilla';
  return `Mod: ${s.mod}, ${changesOf(s.changes)}${s.restartNeeded ? ', restart needed' : ''}`;
}

/** The 2050 Mods row's status line: `Playing Vanilla 2050`, `Mod: Cheap tanks · 12 changes · restart needed`. */
export function modsLine(s: ModsStatus): string {
  if (s.off) return 'Mods are off for this page (?mods=off)';
  if (s.problem !== null) return `The saved mod does not apply: ${s.problem}`;
  if (s.mod === null) return `Playing Vanilla ${s.game}`;
  return `Mod: ${s.mod} · ${changesOf(s.changes)}${s.restartNeeded ? ' · restart needed' : ''}`;
}

// ── the in-game chip (plan 3.6 and AC3: the HUD names the mod) ──────────────────────────────────────────────────────────────────────────────────────────────

/** What the running game plays, which the saved status above cannot say: the stack in force can be older than the saved mod (a refused live change, or live changes off). */
export interface ModsInGame {
  /** The label of the stack in force (its top overlay), null for Vanilla (no overlay at all). */
  readonly label: string | null;
  /** The patches in force. */
  readonly changes: number;
  /** The saved mod is not the stack in force: the next game plays the saved one. */
  readonly nextGame: boolean;
}

/** The chip's state. `mod`: a mod changes this game (the accent lamp); `quiet`: nothing does (a mod with no changes, mods off); `warn`: the saved mod does not apply. */
export interface HudModChip {
  /** The mod's name, or the chip's whole word when `prefix` is false (`Mods off`, `Mod not applied`). */
  readonly name: string;
  /** Draw `Mod:` before the name. */
  readonly prefix: boolean;
  /** `12 changes`, `no changes`, or null. */
  readonly count: string | null;
  readonly tone: 'mod' | 'quiet' | 'warn';
  /** A short outline tag after the count: `Next game` (the saved mod waits for the next game), `Check mod` (the saved mod does not apply). */
  readonly tag: { readonly text: string; readonly tone: 'warn' | 'err' } | null;
  /** The tooltip and the button's accessible name: what the game plays, and what a click does. */
  readonly title: string;
}

const OPEN = 'Click to open the mod app.';

/**
 * The HUD's mod chip for a running game, from the saved status and what the game plays; null hides it. Vanilla says nothing (the chip is for a game that is not stock), a mod
 * names itself and its changes, and a saved mod the game is not playing yet says so.
 */
export function hudModChip(s: ModsStatus, g: ModsInGame): HudModChip | null {
  if (s.off) return { name: 'Mods off', prefix: false, count: null, tone: 'quiet', tag: null, title: `Mods are off for this page (?mods=off): this game plays Vanilla ${s.game}. ${OPEN}` };
  const saved = s.mod === null ? 'The saved mod' : `The saved mod "${s.mod}"`;
  if (g.label === null) {
    if (s.problem !== null) return { name: 'Mod not applied', prefix: false, count: null, tone: 'warn', tag: null, title: `${saved} does not apply: ${s.problem}. This game plays Vanilla ${s.game}. ${OPEN}` };
    if (s.mod !== null && g.nextGame) {
      return { name: s.mod, prefix: true, count: changesOf(s.changes), tone: 'quiet', tag: { text: 'Next game', tone: 'warn' }, title: `This game plays Vanilla ${s.game}. ${saved} starts with the next game. ${OPEN}` };
    }
    return null;
  }
  const count = g.changes === 0 ? 'no changes' : changesOf(g.changes);
  const tag = s.problem !== null ? { text: 'Check mod', tone: 'err' as const } : g.nextGame ? { text: 'Next game', tone: 'warn' as const } : null;
  const after = s.problem !== null ? ` ${saved} does not apply: ${s.problem}.` : g.nextGame ? ' Your latest changes start with the next game.' : '';
  return { name: g.label, prefix: true, count, tone: g.changes === 0 ? 'quiet' : 'mod', tag, title: `This game plays the mod "${g.label}", ${count}.${after} ${OPEN}` };
}

/** The chip as one line, as a screen reader and a test read it: `Mod: Cheap tanks · 12 changes · Next game`. */
export const hudModText = (c: HudModChip): string => [c.prefix ? `Mod: ${c.name}` : c.name, c.count, c.tag?.text].filter((p) => p !== null && p !== undefined).join(' · ');
