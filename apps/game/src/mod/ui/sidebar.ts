// Forge's sidebar (plan 7 items 8 to 10): the brand, the Workspace nav with the modified count on Unit Editor, the Factions tree (All units, each base side
// with its generals, counts, expand and collapse, a click filters the grid), and the footer: the mod the game plays and where it is saved.
import type { Shell } from './shell';
import { SCREENS } from './shell';
import { fill, h, icon, iconBtn } from './dom';

/** The game's letters in the accent tile: a number name as it is (`2050`), else the initials of its words (`Zero Hour` -> `ZH`). */
export const tileText = (label: string): string => (/^\d+$/.test(label) ? label : label.split(/\s+/).filter(Boolean).map((w) => w[0] as string).join('').slice(0, 2).toUpperCase());

export function brandTile(label: string): HTMLElement {
  const short = tileText(label);
  return h('div', { class: `md-tile${short.length > 2 ? ' long' : ''}`, 'aria-hidden': 'true', text: short });
}

export function brandBlock(label: string, sub = `${label} · Mod App`): HTMLElement {
  return h('div', { class: 'md-brand' }, brandTile(label),
    h('div', { class: 'md-brand-text' }, h('div', { class: 'md-brand-name', text: 'threat_command' }), h('div', { class: 'md-brand-sub', text: sub })));
}

/** What each screen of the nav is for: its tooltip (the icon rail shows no label). */
const SCREEN_TIP: Readonly<Record<string, string>> = {
  editor: 'Unit Editor: every unit in a grid, to change its values',
  profiles: 'Profiles: your saved mods, and which one the game plays',
  import: 'Import Mods: add a mod from a file',
  export: 'Export Mods: save a mod to a file',
  history: 'Version History: the files you exported, to save one again',
  favorites: 'Favorites: the units you starred',
  settings: 'Settings: number format, rows, saving, and reset to default',
};

export class Sidebar {
  readonly el: HTMLElement;
  private readonly rail: HTMLButtonElement;
  private readonly brand: HTMLElement;
  private readonly scroll: HTMLElement;
  private readonly foot: HTMLElement;

  constructor(private readonly app: Shell) {
    this.brand = brandBlock(app.meta.label);
    const rail = iconBtn('menu', 'Show the full sidebar', () => { app.ui.drawer = !app.ui.drawer; app.update(); }, 'md-iconbtn', 'rail-toggle');
    this.rail = rail;
    this.scroll = h('nav', { class: 'md-side-scroll md-scroll', 'aria-label': 'Mod app' });
    this.foot = h('div', { class: 'md-foot' });
    // a column of buttons at the left edge (icons only when collapsed): a tip beside the button, not over its neighbour
    this.el = h('aside', { class: 'md-side', 'aria-label': 'Sidebar', 'data-tip-side': 'right' }, this.brand, h('div', { class: 'md-rail-row' }, rail), this.scroll, this.foot);
  }

  update(): void {
    const { app } = this;
    const s = app.s;
    const ui = app.ui;
    const railTip = ui.drawer ? 'Fold the sidebar back to icons' : 'Show the full sidebar: names, factions and counts';
    this.rail.title = railTip;
    this.rail.setAttribute('aria-label', railTip);
    const nav = SCREENS.map((it) => {
      const badge = it.id === 'editor' && s.modifiedCount > 0 ? h('span', { class: 'md-badge', 'aria-label': `${s.modifiedCount} modified`, text: String(s.modifiedCount) }) : null;
      const b = h('button', { type: 'button', class: `md-nav${ui.screen === it.id ? ' on' : ''}`, 'aria-current': ui.screen === it.id ? 'page' : undefined, title: SCREEN_TIP[it.id] ?? it.label, 'data-nav': it.id },
        icon(it.icon), h('span', { class: 'md-nav-label', text: it.label }), badge);
      b.addEventListener('click', () => app.go(it.id));
      return b;
    });
    const tree = app.tree();
    const total = s.rows.length;
    const f = ui.query.faction;
    const allBtn = h('button', { type: 'button', class: `md-nav${f.kind === 'all' ? ' on' : ''}`, 'data-faction': 'all', title: `Show all ${total} units in the grid` },
      h('span', { class: 'md-swatch all', style: `background:linear-gradient(135deg,${tree.map((n) => app.colourOf(n.side)).slice(0, 3).join(',') || '#8a93a3,#8a93a3'})` }),
      h('span', { class: 'md-nav-label', text: 'All units' }), h('span', { class: 'md-count', text: String(total) }));
    allBtn.addEventListener('click', () => { ui.query = { ...ui.query, faction: { kind: 'all' } }; app.go('editor'); });
    const sides = tree.map((n) => {
      const open = ui.expanded.has(n.side);
      const on = f.kind === 'side' && f.side === n.side;
      const head = h('button', { type: 'button', class: `md-nav${on ? ' on' : ''}`, 'aria-expanded': n.generals.length > 0 ? String(open) : undefined, 'data-faction': n.side ?? 'none',
        title: `Show the ${n.count} units of ${n.label}${n.generals.length > 0 ? (open && on ? '; click again to fold its generals' : ', and list its generals') : ''}` },
        h('span', { class: `md-caret${open ? ' open' : ''}`, 'aria-hidden': 'true' }, n.generals.length > 0 ? icon('chevronRight') : null),
        h('span', { class: 'md-swatch', style: `background:${app.colourOf(n.side)}` }),
        h('span', { class: 'md-nav-label', style: 'font-weight:500', text: n.label }), h('span', { class: 'md-count', text: String(n.count) }));
      head.addEventListener('click', () => {
        if (open && on) ui.expanded.delete(n.side); else ui.expanded.add(n.side);
        ui.query = { ...ui.query, faction: { kind: 'side', side: n.side } };
        app.go('editor');
      });
      const gens = open && n.generals.length > 0 ? h('div', { style: 'padding:1px 0 2px' }, ...n.generals.map((g) => {
        const gon = f.kind === 'general' && f.general === g.id;
        const b = h('button', { type: 'button', class: `md-gen${gon ? ' on' : ''}`, 'data-general': g.id, title: `Show the ${g.count} units of ${g.label}` },
          h('span', { class: 'md-tick', style: gon ? `background:${app.colourOf(n.side)}` : '' }), h('span', { class: 'md-nav-label', style: 'flex:1', text: g.label }), h('span', { class: 'md-count', text: String(g.count) }));
        b.addEventListener('click', () => { ui.query = { ...ui.query, faction: { kind: 'general', general: g.id } }; app.go('editor'); });
        return b;
      })) : null;
      return h('div', {}, head, gens);
    });
    fill(this.scroll,
      h('div', { class: 'md-side-label', text: 'Workspace' }), ...nav,
      h('div', { class: 'md-factions' },
        h('div', { class: 'md-side-label gap' }, h('span', { text: 'Factions' }), h('span', { class: 'md-mono', text: String(total) })),
        allBtn, ...sides));

    // footer: the mod the game plays, and where it is saved
    const active = s.active;
    const saveLine = this.saveLine();
    const gear = iconBtn('settings', 'Settings', () => app.go('settings'), 'md-iconbtn md-foot-gear');
    gear.title = SCREEN_TIP['settings'] ?? 'Settings';
    fill(this.foot,
      h('div', { class: 'md-avatar', title: app.meta.label, text: tileText(app.meta.label).slice(0, 2) }),
      h('div', { class: 'md-foot-text', title: `${active ? `Mod: ${active.label}` : 'Vanilla: no mod'} · ${saveLine.text}` },
        h('div', { class: 'md-foot-name', 'data-act': 'foot-mod', text: active ? `Mod: ${active.label}` : `Vanilla ${app.meta.label}` }),
        h('div', { class: `md-foot-sub${saveLine.warn ? ' warn' : ''}`, 'data-act': 'foot-save', text: saveLine.text })),
      gear);
  }

  saveLine(): { text: string; warn: boolean } {
    const st = this.app.s.status;
    const where = this.app.deps.storeKind === 'dev' ? `on ${hostLabel()}` : this.app.deps.storeKind === 'browser' ? 'in this browser' : null;
    switch (st.kind) {
      case 'saving': return { text: 'Saving…', warn: false };
      case 'saved': return { text: st.via === 'dev' ? `Saved on ${hostLabel()}` : 'Saved in this browser', warn: false };
      case 'conflict': return { text: 'Changed in another tab', warn: true };
      case 'unavailable': case 'refused': return { text: 'Not saved', warn: true };
      case 'readonly': return { text: 'Read only: saved mods unreadable', warn: true };
      default: return where === null ? { text: 'Cannot save in this browser', warn: true } : { text: `Saves ${where}`, warn: false };
    }
  }
}

/** "devbox" for devbox.example.net (the first DNS label);"this computer" for a loopback address. */
export function hostLabel(host = location.hostname): string {
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]') return 'this computer';
  return host.split('.')[0] ?? host;
}
