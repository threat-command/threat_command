// A bare `mod.html` (plan 5.3): a two-card chooser in the mod app's style, one card per game of the build. And the plates the page shows before a game's
// ruleset is open: loading, "this browser has no Zero Hour copy yet" (plan 3.1), folder permission, and errors.
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { NO_SIDE_COLOUR, SIDE_COLOURS } from '@threat-command/client/mods/index';
import { brandBlock } from '../ui/sidebar';
import { btn, h } from '../ui/dom';
import type { Child } from '../ui/dom';

/** The game's name as the mod app writes it: the manifest label without its note (`Zero Hour (your copy)` -> `Zero Hour`). */
export const gameName = (set: Pick<ContentSet, 'label'>): string => set.label.replace(/\s*\(.*\)\s*$/, '');

/** `mod.html?game=<id>`, keeping the QA and data parameters. */
export function modUrl(params: URLSearchParams, game: string): string {
  const to = new URLSearchParams();
  to.set('game', game);
  for (const k of ['dev-data', 'qa', 'qa-library', 'cache']) { const v = params.get(k); if (v !== null) to.set(k, v); }
  return `mod.html?${to.toString()}`;
}

/** The game's own page (`./?game=<id>`), keeping the QA and data parameters: where "Back to game" goes when no game tab opened this one. */
export function gameUrl(params: URLSearchParams, game: string): string {
  const to = new URLSearchParams();
  to.set('game', game);
  for (const k of ['dev-data', 'qa', 'qa-library']) { const v = params.get(k); if (v !== null) to.set(k, v); }
  return `./?${to.toString()}`;
}

export function plate(root: HTMLElement, o: { label: string; title: string; text: Child; actions?: Child[]; busy?: boolean }): void {
  root.replaceChildren(h('div', { class: 'md-plate-wrap' }, h('div', { class: 'md-plate', role: o.busy ? 'status' : 'region', 'aria-live': o.busy ? 'polite' : undefined },
    brandBlock(o.label),
    h('h1', { class: 'md-plate-title', text: o.title }),
    h('p', { class: o.busy ? 'md-loading' : 'md-plate-text' }, o.text),
    o.actions && o.actions.length > 0 ? h('div', { style: 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap' }, ...o.actions) : null)));
}

export function mountChooser(root: HTMLElement, games: readonly ContentSet[], params: URLSearchParams): void {
  document.title = 'Mods - threat_command';
  const cards = games.map((g) => {
    const sides = Array.isArray(g.sides) ? g.sides.map((s) => SIDE_COLOURS[s.key ?? '']).filter((c): c is string => c !== undefined) : [];
    return h('a', { href: modUrl(params, g.id), 'data-game': g.id, title: `Mod ${gameName(g)}: open its units to change them` },
      h('div', { class: 'md-card' },
        h('div', { class: 'md-swatches' }, ...(sides.length > 0 ? sides : [NO_SIDE_COLOUR]).slice(0, 3).map((c) => h('span', { class: 'md-swatch', style: `background:${c}` }))),
        h('div', { class: 'md-choose-name', text: gameName(g) }),
        h('div', { class: 'md-choose-sub', text: `Change ${gameName(g)}'s units: costs, health, weapons, speed. Restore any unit, or the whole game, to default.` })));
  });
  root.replaceChildren(h('div', { class: 'md-plate-wrap' }, h('div', { class: 'md-plate' },
    brandBlock('threat_command', 'Mod App'),
    h('h1', { class: 'md-plate-title', text: 'Which game do you want to mod?' }),
    h('p', { class: 'md-plate-text', text: 'Each game keeps its own mods.' }),
    h('div', { class: 'md-choose' }, ...cards))));
}

/** A button that goes to another page; `title` is its tooltip (what that page is). */
export const linkButton = (label: string, href: string, cls = 'primary lg', act?: string, title?: string): HTMLButtonElement =>
  btn({ label, cls, ...(act ? { act } : {}), ...(title ? { title } : {}), onClick: () => location.assign(href) });
