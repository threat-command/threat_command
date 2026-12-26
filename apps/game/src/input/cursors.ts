// The mouse cursors of the command model (`@threat-command/client/input/mouse` `CursorKind`): attack, move, enter, dock, repair, rally, select, guard, attack-move and the no-go one. EA changes the cursor to
// show what a click would do (its hint messages pick the art, which is EA's content and is not used here); these are this engine's own: small vector glyphs, white-edged so they read on
// grass, sand and snow alike, drawn as SVG data URIs and attached to the scene canvas with `html[data-cursor=...]`. The arrow is the browser's own (no rule). Pure but for `installCursors`.
import type { CursorKind } from '@threat-command/client/input/mouse';

/** Every cursor with art (the arrow has none: the browser's). The hot spot is the centre of the 32 x 32 image. */
export const CURSOR_KINDS: readonly Exclude<CursorKind, 'arrow'>[] = ['select', 'move', 'attack', 'attackMove', 'guard', 'enter', 'capture', 'dock', 'repair', 'salvage', 'rally', 'cannot'];

const EDGE = '#ffffff';
const INK = '#10151c';

/** One glyph: `body` is drawn twice, fat and light under thin and coloured, so it keeps an edge on any ground. */
const glyph = (color: string, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round">`
  + `<g stroke="${INK}" stroke-width="5.5" opacity="0.85">${body}</g><g stroke="${EDGE}" stroke-width="4">${body}</g><g stroke="${color}" stroke-width="2.2">${body}</g></svg>`;

const RING = '<circle cx="16" cy="16" r="8"/>';
const ART: Readonly<Record<Exclude<CursorKind, 'arrow'>, string>> = {
  // selection corners
  select: glyph('#7be07b', '<path d="M7 12V7h5M20 7h5v5M25 20v5h-5M12 25H7v-5"/>'),
  // four chevrons around a dot: go there
  move: glyph('#4fd36a', '<path d="M16 5l-3.5 4M16 5l3.5 4M16 27l-3.5-4M16 27l3.5-4M5 16l4-3.5M5 16l4 3.5M27 16l-4-3.5M27 16l-4 3.5"/><circle cx="16" cy="16" r="1.2"/>'),
  // crosshair: fire at it
  attack: glyph('#ff5a4a', `${RING}<path d="M16 4v7M16 21v7M4 16h7M21 16h7"/>`),
  // crosshair with a chevron: advance and fire
  attackMove: glyph('#ffb13b', `${RING}<path d="M16 4v6M16 22v6M4 16h6M22 16h6"/><path d="M13 17l3-3 3 3"/>`),
  // a shield: hold this
  guard: glyph('#58a6ff', '<path d="M16 5l9 3v7c0 6-4 10-9 12-5-2-9-6-9-12V8z"/>'),
  // an arrow into a doorway: get inside
  enter: glyph('#ffd84a', '<path d="M5 16h13M14 11l5 5-5 5"/><path d="M22 7h5v18h-5"/>'),
  // a pennant on a pole inside a ring: take this building for your side (a capture, or the Levy's claim); kept apart from enter, which garrisons
  capture: glyph('#ff7fbf', '<circle cx="16" cy="16" r="11"/><path d="M12 23.5V8.5M12 9l9.5 3.6L12 16.2"/>'),
  // a down arrow into a tray: unload / load here
  dock: glyph('#4fd1e0', '<path d="M16 5v13M11 14l5 5 5-5"/><path d="M7 21v5h18v-5"/>'),
  // a plus in a ring: mend it
  repair: glyph('#46d6a0', `${RING}<path d="M16 11v10M11 16h10"/>`),
  // a heap of scrap with an arrow lifting out of it: take it apart
  salvage: glyph('#ff9f3a', '<path d="M16 5v10M11 11l5 5 5-5"/><path d="M5 27l5-8 4 4 4-6 9 10z"/>'),
  // a flag on a pole
  rally: glyph('#ffd84a', '<path d="M9 27V5M9 6h14l-4 5 4 5H9"/>'),
  // a ring with a bar through it: no
  cannot: glyph('#ff4f4f', '<circle cx="16" cy="16" r="10"/><path d="M9 23L23 9"/>'),
};

/** The SVG of a cursor. */
export const cursorSvg = (kind: Exclude<CursorKind, 'arrow'>): string => ART[kind];

/** `url(...)` for the CSS `cursor` property. The SVG is percent-encoded, so no quote or `#` reaches the declaration. */
export function cursorUrl(kind: Exclude<CursorKind, 'arrow'>): string {
  return `url("data:image/svg+xml,${encodeURIComponent(ART[kind])}") 16 16`;
}

/** The style sheet: one rule per cursor, on the scene while `html[data-cursor]` names it. The fallback keyword is what a browser without SVG cursors shows. */
export function cursorCss(): string {
  const fallback: Readonly<Record<Exclude<CursorKind, 'arrow'>, string>> = {
    select: 'pointer', move: 'crosshair', attack: 'crosshair', attackMove: 'crosshair', guard: 'crosshair', enter: 'pointer', capture: 'pointer', dock: 'pointer', repair: 'pointer', salvage: 'pointer', rally: 'pointer', cannot: 'not-allowed',
  };
  return CURSOR_KINDS.map((k) => `html[data-cursor="${k}"] #scene { cursor: ${cursorUrl(k)}, ${fallback[k]}; }`).join('\n');
}

/** Puts the cursor sheet in the page, once. */
export function installCursors(doc: Document = document): void {
  if (doc.getElementById('gen-cursors') !== null) return;
  const style = doc.createElement('style');
  style.id = 'gen-cursors';
  style.textContent = cursorCss();
  doc.head.append(style);
}

/** Shows `kind` over the scene: the arrow takes the attribute off. Writes only on a change. */
export function setCursor(kind: CursorKind, root: HTMLElement = document.documentElement): void {
  const have = root.dataset.cursor ?? '';
  const want = kind === 'arrow' ? '' : kind;
  if (have === want) return;
  if (want === '') delete root.dataset.cursor;
  else root.dataset.cursor = want;
}
