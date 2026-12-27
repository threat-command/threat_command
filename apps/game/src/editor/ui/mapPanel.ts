// The right side of the editor (MK-9): the live check first (does the map play, what is wrong and where, how fair it is), then the starts, then the map's properties. Each section
// folds; findings and starts jump the camera to themselves.
import type { EditorState } from '../api';
import { checkModel, distance } from './check';
import type { Tone } from './check';
import type { UiContext } from './context';
import { button, h, Sections, segmented, showMenu, tag } from './dom';
import type { TagTone } from './dom';
import { icon } from './icons';
import type { IconName } from './icons';
import { SIZES, sizeLabel } from './library';
import { SEASONS_2050 } from '../../ui/theme2050/maps';
import type { MapSeasonV0 } from '@threat-command/packs';

/** The analyser's messages start in lower case; a list shows them as sentences. */
const sentence = (t: string): string => (t === '' ? t : t.charAt(0).toUpperCase() + t.slice(1));

/** Warnings shown before the rest fold away. */
const WARNINGS_SHOWN = 3;

const TONE_ICON: Record<Tone, IconName> = { ok: 'ok', warn: 'warning', error: 'error', pending: 'info', none: 'info' };
const tagTone = (t: Tone): TagTone => (t === 'error' ? 'error' : t === 'warn' ? 'warn' : t === 'ok' ? 'ok' : 'muted');
const TIMES = [{ value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' }, { value: 'evening', label: 'Evening' }, { value: 'night', label: 'Night' }] as const;

export class MapPanel {
  readonly el: HTMLElement;
  private readonly sections = new Sections();
  private readonly checkBody = h('div', { class: 'ed-sec__body', id: 'editor-report' });
  private readonly startsBody = h('div', { class: 'ed-sec__body', id: 'editor-players' });
  private readonly mapBody = h('div', { class: 'ed-sec__body', id: 'editor-props' });
  private readonly checkHead: HTMLElement;
  private readonly heads = new Map<string, HTMLElement>();
  private timeSeg: { set(v: string): void } | null = null;
  private seasonSeg: { set(v: MapSeasonV0): void } | null = null;

  constructor(private readonly ctx: UiContext) {
    this.checkHead = h('span', { class: 'ed-sec__count' });
    this.el = h('aside', { class: 'ed-panel ed-side', 'aria-label': 'Map' },
      this.section('check', 'Check', this.checkBody, this.checkHead),
      this.section('starts', 'Starts', this.startsBody),
      this.section('map', 'Map', this.mapBody));
  }

  private section(id: string, label: string, body: HTMLElement, extra: HTMLElement | null = null): HTMLElement {
    const head = h('button', { type: 'button', class: 'ed-sec__head', 'aria-expanded': 'true', 'data-fold': id }, icon('chevronDown', 14), h('span', { class: 'ed-sec__title', text: label }), extra);
    head.addEventListener('click', () => {
      const folded = new Set(this.ctx.ui.folded);
      if (folded.has(id)) folded.delete(id); else folded.add(id);
      this.ctx.setUi({ folded: [...folded] });
    });
    this.heads.set(id, head);
    return h('section', { class: 'ed-sec', 'data-sec': id }, head, body);
  }

  render(s: EditorState): void {
    for (const [id, head] of this.heads) {
      const open = !this.ctx.ui.folded.includes(id);
      head.setAttribute('aria-expanded', String(open));
      (head.nextElementSibling as HTMLElement).hidden = !open;
    }
    this.sections.when('check', JSON.stringify([s.validation, s.validating, s.players.length, s.testPlay.logicHash, s.testPlay.matchesSaved, s.logicHash]), () => this.renderCheck(s));
    this.sections.when('starts', JSON.stringify(s.players), () => this.renderStarts(s));
    this.sections.when('map', JSON.stringify([s.title, s.author, s.description, s.cells, s.sizeClass, s.logicHash, s.persisted, s.storeLabel, s.storeWritable, s.generated, s.mapId]), () => this.renderMap(s));
    this.timeSeg?.set(s.timeOfDay);
    this.seasonSeg?.set(s.season);
  }

  private renderCheck(s: EditorState): void {
    const m = checkModel(s);
    this.checkHead.replaceChildren(m.findings.length === 0 ? '' : tag(`${m.findings.length}`, tagTone(m.tone)));
    const head = h('div', { class: `ed-verdict ed-verdict--${m.tone}`, role: 'status', 'aria-live': 'polite' },
      h('span', { class: 'ed-verdict__icon' }, icon(TONE_ICON[m.tone], 20)),
      h('div', { class: 'ed-verdict__text' }, h('div', { class: 'ed-verdict__headline', id: 'editor-report-head', text: m.headline }), m.detail === '' ? null : h('div', { class: 'ed-verdict__detail', text: m.detail })));
    const full = button({ kind: 'default', size: 'sm', label: 'Run the full check', act: 'validate-full', title: 'Every check, as test-play runs it', disabled: s.validating, onClick: () => this.ctx.run(this.ctx.api.validate('full'), 'The full check') });
    // every problem shows; past the first three, warnings fold away
    const shown = [...m.findings.filter((f) => f.severity === 'error'), ...m.findings.filter((f) => f.severity === 'warning').slice(0, WARNINGS_SHOWN)];
    const folded = m.findings.filter((f) => f.severity === 'warning').slice(WARNINGS_SHOWN);
    const row = (f: (typeof m.findings)[number]): HTMLElement => {
      const li = h('li', { class: 'ed-finding', 'data-finding': f.key.split(':')[1] },
        tag(f.severity === 'error' ? 'Problem' : 'Warning', f.severity === 'error' ? 'error' : 'warn'),
        h('span', { class: 'ed-finding__msg', text: sentence(f.message) }),
        f.pos === null ? null : button({ kind: 'ghost', size: 'sm', icon: 'locate', title: 'Go there', act: 'jump-finding', onClick: () => this.ctx.api.jumpTo({ code: f.key, severity: f.severity, message: f.message, pos: f.pos }) }));
      return li;
    };
    const findings = m.findings.length === 0 ? null : h('div', { class: 'ed-stack ed-stack--tight' }, h('ul', { class: 'ed-findings' }, ...shown.map(row)),
      folded.length === 0 ? null : h('details', { class: 'ed-details' }, h('summary', { class: 'ed-details__summary' }, icon('chevronRight', 14), `${folded.length} more ${folded.length === 1 ? 'warning' : 'warnings'}`), h('ul', { class: 'ed-findings' }, ...folded.map(row))));
    const fair = m.fairness === null ? null : this.fairness(m.fairness, s);
    // only about this map as it is now: a test game of another map, or of this one before later edits, says nothing about it
    const tp = s.testPlay.logicHash === null || s.testPlay.logicHash !== s.logicHash ? null : h('p', { class: 'ed-note', id: 'editor-testplay-hash' },
      `Test-played as it is now (identity ${s.testPlay.logicHash.slice(0, 12)})${s.testPlay.matchesSaved === true ? ', the same as the saved map.' : '.'}`);
    const more = h('div', { class: 'ed-checkmore' }, m.skipped === '' ? null : h('p', { class: 'ed-note', text: m.skipped }), full);
    this.checkBody.replaceChildren(head, findings ?? '', fair ?? '', more, tp ?? '');
  }

  private fairness(f: NonNullable<ReturnType<typeof checkModel>['fairness']>, s: EditorState): HTMLElement {
    const rows = f.rows;
    const table = h('table', { class: 'ed-table', 'aria-label': 'Fairness per start' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Start' }), ...rows.map((r) => h('th', { scope: 'col', title: r.rule, text: r.label })))),
      h('tbody', {},
        ...s.players.map((p, i) => h('tr', { 'data-start-row': p.index },
          h('th', { scope: 'row' }, h('span', { class: 'ed-badge', style: `--c: var(--ed-3d-player-${p.index})`, text: String(p.index) })),
          ...rows.map((r) => h('td', { text: distance(r.values[i] ?? null) })))),
        h('tr', { class: 'ed-table__spread' }, h('th', { scope: 'row', text: 'Spread' }),
          ...rows.map((r) => h('td', {}, r.spread === null ? '' : r.tone === 'none' ? `${Math.round(r.spread)} %` : tag(`${Math.round(r.spread)} %`, tagTone(r.tone)))))));
    return h('div', { class: 'ed-fair' }, h('h3', { class: 'ed-eyebrow', text: 'Fairness' }), h('p', { class: `ed-fair__head ed-fair__head--${f.tone}`, text: f.headline }), table,
      h('p', { class: 'ed-note', text: 'Path lengths in world units, measured with the game\'s own pathfinder.' }));
  }

  private renderStarts(s: EditorState): void {
    if (s.players.length === 0) { this.startsBody.replaceChildren(h('p', { class: 'ed-empty', text: 'No starts yet. Add them with Players and supplies.' })); return; }
    this.startsBody.replaceChildren(h('ul', { class: 'ed-list' }, ...s.players.map((p) => {
      const b = h('button', { type: 'button', class: 'ed-listrow', 'data-act': 'jump-start', 'data-index': p.index, title: `Go to start ${p.index}` },
        h('span', { class: 'ed-badge', style: `--c: var(--ed-3d-player-${p.index})`, text: String(p.index) }),
        h('span', { class: 'ed-listrow__main', text: `Start ${p.index}` }),
        p.team === null ? null : tag(`Team ${p.team}`, 'muted'),
        h('span', { class: 'ed-listrow__meta', text: `${Math.round(p.start[0]).toLocaleString('en-US')}, ${Math.round(p.start[1]).toLocaleString('en-US')}` }),
        icon('locate', 16));
      b.addEventListener('click', () => this.ctx.api.jumpTo({ kind: 'start', index: p.index }));
      return h('li', {}, b);
    })));
  }

  private renderMap(s: EditorState): void {
    const text = (key: 'title' | 'author' | 'description', label: string, value: string, multi = false): HTMLElement => {
      const id = `ed-prop-${key}`;
      const input = multi ? h('textarea', { class: 'ed-input ed-input--area', id, rows: 3, 'data-prop': key }) : h('input', { type: 'text', class: 'ed-input', id, 'data-prop': key, value });
      if (multi) (input as HTMLTextAreaElement).value = value;
      input.addEventListener('change', () => {
        const v = (input as HTMLInputElement).value.trim();
        if (key === 'title' && v === '') { (input as HTMLInputElement).value = this.ctx.state().title; this.ctx.toast('A map needs a name.', 'error'); return; }
        const r = this.ctx.api.command({ op: 'meta.set', args: { [key]: v } });
        if (!r.ok) this.ctx.toast(r.message, 'error');
      });
      return h('div', { class: 'ed-field' }, h('label', { class: 'ed-field__label', for: id, text: label }), input);
    };
    const time = segmented({ name: 'timeOfDay', label: 'Time of day', value: s.timeOfDay, options: TIMES.map((t) => ({ value: t.value as string, label: t.label })), compact: true, attr: 'data-act', onChange: (v) => {
      const r = this.ctx.api.command({ op: 'meta.set', args: { timeOfDay: v as 'morning' } });
      if (!r.ok) this.ctx.toast(r.message, 'error');
    } });
    this.timeSeg = time;
    const season = segmented({ name: 'season', label: 'Season', value: s.season, options: SEASONS_2050.map((o) => ({ ...o })), compact: true, attr: 'data-act', onChange: (v) => {
      const r = this.ctx.api.command({ op: 'meta.set', args: { season: v } });
      if (!r.ok) this.ctx.toast(r.message, 'error');
    } });
    this.seasonSeg = season;
    const sizeNow = SIZES.find((x) => x.cells === s.cells[0] && x.cells === s.cells[1]);
    const resize = button({ kind: 'default', size: 'sm', label: sizeNow === undefined ? `${s.cells[0]} × ${s.cells[1]} cells` : sizeLabel(sizeNow.id), icon: 'chevronDown', iconEnd: true, act: 'resize-menu', attrs: { 'aria-haspopup': 'menu' }, onClick: (e) => {
      showMenu(e.currentTarget as HTMLElement, SIZES.map((z) => ({
        label: `${z.label}: ${z.extent.toLocaleString('en-US')} × ${z.extent.toLocaleString('en-US')}`, act: 'resize', checked: sizeNow?.id === z.id,
        onSelect: () => { const r = this.ctx.api.command({ op: 'map.resize', args: { cellsX: z.cells, cellsY: z.cells } }); if (!r.ok) this.ctx.toast(r.message, 'error'); },
      })), { label: 'Map size' });
    } });
    const facts = h('dl', { class: 'ed-facts' },
      h('dt', { text: 'Identity' }), h('dd', {}, h('code', { class: 'ed-mono', title: s.logicHash ?? '', text: s.logicHash === null ? 'computing…' : s.logicHash.slice(0, 12) })),
      h('dt', { text: 'Map id' }), h('dd', {}, h('code', { class: 'ed-mono', text: s.mapId })),
      h('dt', { text: 'Made by' }), h('dd', { text: s.generated ? 'the generator, then edited' : 'hand' }),
      h('dt', { text: 'Stored in' }), h('dd', { text: s.persisted ? s.storeLabel : `${s.storeLabel} (not saved yet)` }));
    this.mapBody.replaceChildren(
      text('title', 'Name', s.title), text('author', 'Author', s.author), text('description', 'Description', s.description, true),
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Time of day' }), time.el),
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Season' }), season.el, h('p', { class: 'ed-hint', text: 'Only how the map looks: the ground, trees, water and light. Test play shows all of it.' })),
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Size' }), resize, h('p', { class: 'ed-hint', text: 'Resizing keeps the middle of the map. Undo brings the old size back.' })),
      facts,
      h('div', { class: 'ed-actions' }, button({ kind: 'default', size: 'sm', label: 'Regenerate AI data', icon: 'ai', act: 'regen-ai', title: 'Rebuild the AI paths and areas from the lanes; hand-made ones are kept', onClick: () => {
        const r = this.ctx.api.command({ op: 'ai.regenerate', args: {} });
        if (!r.ok) this.ctx.toast(r.message, 'error');
      } })));
  }
}
