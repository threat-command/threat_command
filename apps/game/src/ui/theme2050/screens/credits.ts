// The credits (WP-4F): who and what made the 2050 game, from docs/licensing.md's table of sources. Plain text but for the source code's address, a link; Escape or Back returns to the main menu.
import { button, h } from '../dom';
import { FACTION_KEYS, FACTION_LABEL, joinList } from '../factions';

/** Where the source lives (the GPL section 6 source offer for a served build). */
export const SOURCE_CODE_URL = 'https://github.com/threat-command/threat_command';

/** The lines, by heading. Facts only: each one is a row of docs/licensing.md. */
export const CREDITS: readonly { head: string; lines: readonly string[] }[] = [
  { head: 'Design and direction', lines: ['solar.io'] },
  { head: 'Engine', lines: ['threat_command, licensed GPL-3.0-or-later', 'Derived from EA\'s GPL release of the Command & Conquer Generals: Zero Hour source (Copyright 2025 Electronic Arts Inc.). Not affiliated with Electronic Arts.', 'Rendering: Babylon.js (Apache-2.0)', `Source code: ${SOURCE_CODE_URL}`] },
  { head: 'Factions', lines: [`${joinList(FACTION_KEYS.map((k) => FACTION_LABEL[k]), 'and')}: rosters, names and voice scripts written for this game`, 'Concept renders and icons: Google Nano Banana 2.1, through Wiro', '3D models: Tripo'] },
  { head: 'World', lines: ['Terrain and roads: ambientCG (CC0)', 'Sky, water, clouds and effects: made by the engine\'s own tools', 'Maps: the 2050 map generator, and the maps you make in the editor'] },
  { head: 'Sound', lines: [
    'Retro Mecha SFX by Helton Yan, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), https://heltonyan.itch.io/retro-mecha-sfx. Changes: trimmed, re-pitched and mixed with synthesised layers.',
    'Sci-Fi Pack Vol 1 by JC Sounds, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1. Changes: trimmed, re-pitched and mixed with synthesised layers.',
    'Provided as is, without warranties (CC BY 4.0 section 5). More sound and music credits (CC0): THIRD_PARTY_NOTICES.md.'] },
  { head: 'Not in this game', lines: ['No art, sound, map or data of Zero Hour. Zero Hour belongs to Electronic Arts.'] },
];

/** One credit line; the source code's address in it is a link, opened in a new tab so the game stays. */
function line(text: string): HTMLElement {
  if (!text.endsWith(SOURCE_CODE_URL)) return h('p', { text });
  return h('p', {}, text.slice(0, -SOURCE_CODE_URL.length),
    h('a', { href: SOURCE_CODE_URL, target: '_blank', rel: 'noopener', title: 'Open the source code in a new tab', text: SOURCE_CODE_URL }));
}

export class CreditsScreen {
  readonly el: HTMLElement;

  constructor(onBack: () => void) {
    const back = button({ label: 'Back', act: 'credits-back', title: 'Back to the main menu', key: 'Esc', onClick: () => onBack() });
    this.el = h('section', { class: 'sh-sheet sh-credits', id: 'sh-credits', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-credits-title' },
      h('div', { class: 'sh-sheet__panel sh-sheet__panel--narrow' },
        h('header', { class: 'sh-sheet__head' }, h('div', { class: 'sh-kicker', text: 'Threat Command 2050' }), h('h1', { class: 'sh-title', id: 'sh-credits-title', text: 'Credits' })),
        h('div', { class: 'sh-credits__body' }, ...CREDITS.map((c) => h('section', { class: 'sh-credits__group' }, h('h2', { class: 'sh-section-title', text: c.head }), ...c.lines.map(line)))),
        h('footer', { class: 'sh-sheet__foot' }, h('span', { class: 'sh-grow' }), back)));
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack(); } });
  }

  show(): void { this.el.hidden = false; (this.el.querySelector('[data-act="credits-back"]') as HTMLElement | null)?.focus({ preventScroll: true }); }
  hide(): void { this.el.hidden = true; }
}
