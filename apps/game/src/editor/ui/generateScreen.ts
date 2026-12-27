// The generate screen (MK-9, docs/plans/maps-2050.md 4.2 and 5.3 "Generate"): a sheet of settings beside the 3D view. Every change regenerates the map into the view (`newMap`,
// through `PreviewRunner`, one generation at a time), the overview and the live check follow, and "Use this map" keeps it as an untitled map; Cancel reopens what was open.
import type { EditorState } from '../api';
import type { UiContext } from './context';
import { button, h, segmented, slider, toggle } from './dom';
import { icon } from './icons';
import { layoutsFor } from '@threat-command/mapkit';
import { seasonOf } from '@threat-command/packs';
import { BIOMES_2050, biome2050Of, SEASONS_2050 } from '../../ui/theme2050/maps';
import { defaultForm, formFrom, generateError, parseSeed, PreviewRunner, randomSeed, settingsOf, sizeFits, symmetryChoices, withPlayers } from './generate';
import type { GenerateForm, SymmetryChoice } from './generate';
import { SIZES } from './library';
import { typeName } from './palette';
import { drawPreview } from './previewCanvas';

const SYM_SHORT: Record<SymmetryChoice, string> = { auto: 'Auto', rotate: 'Turned', 'mirror-x': 'Left-right', 'mirror-y': 'Top-bottom', 'mirror-diag': 'Diagonal', 'mirror-xy': 'Both ways' };

export const randomWord = (): number => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export class GenerateScreen {
  readonly el: HTMLElement;
  private form!: GenerateForm;
  private runner: PreviewRunner | null = null;
  private readonly body = h('div', { class: 'ed-sheet__body' });
  private readonly overview = h('canvas', { class: 'ed-overview', 'aria-label': 'Overview of the generated map' });
  private readonly status = h('p', { class: 'ed-gen-status', role: 'status', 'aria-live': 'polite', id: 'editor-generate-status' });
  private readonly accept: HTMLButtonElement;
  private lastKey = '';

  constructor(private readonly ctx: UiContext, private readonly onDone: (kept: boolean) => void) {
    this.accept = button({ kind: 'primary', label: 'Use this map', act: 'generate-accept', onClick: () => void this.finish(true) });
    this.el = h('section', { class: 'ed-sheet', 'aria-label': 'Generate a map', hidden: true },
      h('header', { class: 'ed-sheet__head' }, h('h2', { class: 'ed-panel__title', text: 'Generate a map' }), h('p', { class: 'ed-sheet__sub', text: 'The map is made in the view as you change these. Same seed and settings, same map.' })),
      h('div', { class: 'ed-sheet__preview' }, this.overview, this.status),
      this.body,
      h('footer', { class: 'ed-sheet__foot' }, button({ kind: 'default', label: 'Cancel', act: 'generate-cancel', onClick: () => void this.finish(false) }), this.accept));
  }

  /** Opens the sheet on fresh settings (a new seed), or on the open map's own generator settings with `again`. */
  open(again = false): void {
    const s = this.ctx.state();
    const base = defaultForm(randomSeed(randomWord), s.generatedFrom?.biome ?? s.biome);
    this.form = again ? formFrom(s.generatedFrom, base) : base;
    this.runner?.dispose();
    const runner = new PreviewRunner((settings) => this.ctx.api.newMap(settings));
    runner.onChange(() => { this.renderStatus(); if (runner.state === 'done') this.drawOverview(); });
    this.runner = runner;
    this.build();
    this.request();
  }

  get busy(): boolean { return this.runner?.busy ?? false; }

  private set<K extends keyof GenerateForm>(key: K, value: GenerateForm[K]): void {
    const next = key === 'players' ? withPlayers(this.form, value as number) : { ...this.form, [key]: value };
    // a new biome brings its own default amount of water (the arid one is drier), unless the player set another: as the skirmish setup does
    if (key === 'biome' && this.form.waterAmount === defaultForm(0, this.form.biome).waterAmount) next.waterAmount = defaultForm(0, value as string).waterAmount;
    // a layout family that does not suit the new count or size goes back to Any
    if (next.layout !== undefined && next.layout !== 'auto' && !layoutsFor(next.players, next.size).includes(next.layout)) next.layout = 'auto';
    this.form = next;
    if (key === 'players' || key === 'size' || key === 'wild' || key === 'water' || key === 'biome') this.build();
    this.request();
  }

  private request(): void { this.runner?.request(settingsOf(this.form)); }

  private renderStatus(): void {
    const r = this.runner;
    if (r === null) return;
    this.el.dataset['state'] = r.state;
    this.accept.disabled = r.state === 'failed' || r.shown === null;
    switch (r.state) {
      case 'waiting': case 'generating': this.status.replaceChildren(h('span', { class: 'ed-spinner', 'aria-hidden': 'true' }), 'Generating the map…'); break;
      case 'done': this.status.replaceChildren(icon('ok', 16), `Made in ${(r.lastMs / 1000).toFixed(1)} s from seed ${r.shown?.seed ?? ''}.`); break;
      case 'failed': this.status.replaceChildren(icon('error', 16), generateError(r.error ?? '')); break;
      default: this.status.textContent = '';
    }
  }

  render(s: EditorState): void {
    if (this.el.hidden) return;
    // the overview follows the map in the view (each generation is a new document with a new id)
    if (`${s.mapId}|${s.revision}` !== this.lastKey && this.runner?.state === 'done') this.drawOverview();
  }

  private drawOverview(): void {
    const s = this.ctx.state();
    this.lastKey = `${s.mapId}|${s.revision}`;
    void this.ctx.api.preview('open', 224).then((p) => { if (p !== null) drawPreview(this.overview, p); });
  }

  private build(): void {
    const f = this.form;
    const sizeCards = h('div', { class: 'ed-sizes', role: 'radiogroup', 'aria-label': 'Size' }, ...SIZES.map((z) => {
      const b = h('button', { type: 'button', role: 'radio', class: 'ed-size', 'aria-checked': String(f.size === z.id), 'data-opt': 'size', 'data-value': z.id,
        disabled: !sizeFits(z.id, f.players), title: sizeFits(z.id, f.players) ? undefined : `Too small for ${f.players} players` },
        h('span', { class: 'ed-size__box', style: `--k:${(z.extent / 4800).toFixed(3)}` }), h('span', { class: 'ed-size__name', text: z.label }), h('span', { class: 'ed-size__extent', text: z.extent.toLocaleString('en-US') }));
      b.addEventListener('click', () => { this.set('size', z.id); for (const x of sizeCards.children) x.setAttribute('aria-checked', String((x as HTMLElement).dataset['value'] === z.id)); });
      return b;
    }));
    const players = segmented({ name: 'players', label: 'Players', value: f.players, options: [2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) })), onChange: (v) => this.set('players', v) });
    const sym = segmented({ name: 'symmetry', label: 'Layout', value: symmetryChoices(f.players).some((c) => c.id === f.symmetry) ? f.symmetry : 'auto', grid: true,
      options: symmetryChoices(f.players).map((c) => ({ value: c.id, label: SYM_SHORT[c.id], title: c.label })), onChange: (v) => { this.set('symmetry', v); sym.set(v); } });
    const biome = segmented({ name: 'biome', label: 'Biome', value: biome2050Of(f.biome), options: BIOMES_2050.map((id) => ({ value: id, label: sentenceCase(typeName(id)) })), onChange: (v) => this.set('biome', v) });
    const season = segmented({ name: 'season', label: 'Season', value: seasonOf(f.season), options: SEASONS_2050.map((o) => ({ ...o })), onChange: (v) => { this.set('season', v); season.set(v); } });
    const suited = layoutsFor(f.players, f.size);
    const layoutNow = f.layout !== undefined && suited.includes(f.layout as never) ? f.layout : 'auto';
    const FAMILY: Record<string, string> = { auto: 'Any', star: 'Star', ring: 'Ring road', fronts: 'Fronts', valley: 'Valley', corridors: 'Corridors', scatter: 'Scattered' };
    const family = segmented({ name: 'layout', label: 'Layout', value: layoutNow, grid: true, options: ['auto', ...suited].map((l) => ({ value: l, label: FAMILY[l] as string })), onChange: (v) => { this.set('layout', v as GenerateForm['layout']); family.set(v); } });
    const wild = toggle({ key: 'wild', label: 'Wild mode', on: f.wild, onChange: (v) => this.set('wild', v), hint: 'No symmetry: starts and resources are placed freely. The check still measures fairness, but it is not built in.' });
    const seg = <K extends 'resources' | 'water' | 'roads' | 'tech'>(key: K, label: string, opts: { value: GenerateForm[K]; label: string }[]): HTMLElement => {
      const c = segmented({ name: key, label, value: f[key], options: opts, onChange: (v) => { this.set(key, v); c.set(v); } });
      return labelled(label, c.el);
    };
    const num = (key: 'density' | 'waterAmount' | 'relief' | 'cliffs', label: string, hint?: string): HTMLElement =>
      slider({ key, label, min: 0, max: 100, step: 5, value: f[key], onInput: (v) => this.set(key, v), ...(hint === undefined ? {} : { hint }) }).el;
    const seedInput = h('input', { type: 'text', class: 'ed-input ed-input--mono', inputmode: 'numeric', value: String(f.seed), 'aria-label': 'Seed', 'data-opt': 'seed' });
    const applySeed = (): void => { const v = parseSeed(seedInput.value); if (v === null) { seedInput.setAttribute('aria-invalid', 'true'); return; } seedInput.removeAttribute('aria-invalid'); if (v !== this.form.seed) this.set('seed', v); };
    seedInput.addEventListener('change', applySeed);
    seedInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') applySeed(); });
    const reroll = button({ kind: 'default', icon: 'dice', label: 'Randomise', act: 'seed-random', title: 'A new seed', onClick: () => { const v = randomSeed(randomWord); seedInput.value = String(v); seedInput.removeAttribute('aria-invalid'); this.set('seed', v); } });
    const stepper = (key: 'plateaus' | 'expansions' | 'lanes', label: string, values: number[]): HTMLElement => {
      const c = segmented({ name: key, label, value: f[key], compact: true, options: values.map((v) => ({ value: v, label: String(v) })), onChange: (v) => { this.set(key, v); c.set(v); } });
      return labelled(label, c.el);
    };
    const more = h('details', { class: 'ed-details' }, h('summary', { class: 'ed-details__summary' }, icon('chevronRight', 14), 'More settings'),
      h('div', { class: 'ed-stack' }, num('relief', 'Relief', 'How hilly the ground is.'), num('cliffs', 'Cliffs', 'How often ridges between lanes become cliffs.'),
        stepper('plateaus', 'Plateau levels', [0, 1, 2, 3]), stepper('expansions', 'Expansions per player', [0, 1, 2, 3, 4]), stepper('lanes', 'Lanes between neighbours', [2, 3]),
        seg('tech', 'Tech buildings', [{ value: 'none', label: 'None' }, { value: 'some', label: 'Some' }, { value: 'many', label: 'Many' }])));
    this.body.replaceChildren(
      labelled('Players', players.el),
      labelled('Size', sizeCards),
      labelled('Layout', family.el),
      labelled('Biome', biome.el),
      labelled('Season', season.el),
      h('div', { class: 'ed-group' }, h('h3', { class: 'ed-eyebrow', text: 'Symmetry' }), f.wild ? h('p', { class: 'ed-note', text: 'Wild mode is on: the map has no symmetry.' }) : labelled('Mirroring', sym.el), wild.el),
      seg('resources', 'Resources', [{ value: 'low', label: 'Low' }, { value: 'standard', label: 'Standard' }, { value: 'high', label: 'High' }]),
      seg('water', 'Water', [{ value: 'none', label: 'None' }, { value: 'lakes', label: 'Lakes' }, { value: 'river', label: 'River' }, { value: 'mixed', label: 'River and lakes' }, { value: 'coast', label: 'Coast' }]),
      f.water === 'none' ? '' : num('waterAmount', 'Amount of water'),
      seg('roads', 'Roads', [{ value: 'none', label: 'None' }, { value: 'some', label: 'Some' }, { value: 'many', label: 'Many' }]),
      num('density', 'Props', 'How much scenery: trees, rocks and ruins.'),
      h('div', { class: 'ed-field' }, h('label', { class: 'ed-field__label', text: 'Seed' }), h('div', { class: 'ed-inline' }, seedInput, reroll), h('p', { class: 'ed-hint', text: 'The same seed and settings always make the same map.' })),
      more);
  }

  /** Ends the screen: keep the generated map, or open again what was open before. */
  async finish(keep: boolean): Promise<void> {
    const r = this.runner;
    if (keep && r !== null) {
      await r.flush();
      if (r.state === 'failed' || r.shown === null) { this.ctx.toast(generateError(r.error ?? 'no map was made'), 'error'); return; }
      this.ctx.setUi({ openedFrom: `gen:${JSON.stringify(r.shown)}` });
    }
    r?.dispose();
    this.runner = null;
    this.onDone(keep);
  }
}

const sentenceCase = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

function labelled(label: string, control: Node): HTMLElement {
  return h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: label }), control);
}
