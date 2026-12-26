import type { AnimationModeV0, VisualStateV0 } from '@threat-command/packs';
import { conditionChips } from '@threat-command/client/render/stateLogic';
import type { PartSnapshot, UnitView } from '../render/unitView';
import { chip, clear, h } from './dom';

const MODES: readonly AnimationModeV0[] = ['manual', 'loop', 'once', 'pingPong', 'loopBackwards', 'onceBackwards'];
const modelName = (m: string | null): string => (m === null ? 'no model' : m.replace(/^models\//, '').replace(/\.glb$/, ''));

export interface VariationPicker {
  parentId: string;
  parentTitle: string;
  options: { id: string; title: string }[];
  current: string;
  onPick: (id: string) => void;
}

/** Right panel: parts, state picker, animation picker and transport, hide/show readout, diagnostics. */
export class Inspector {
  readonly el: HTMLElement;
  private readonly body = h('div', { class: 'inspector-body' });
  private readonly diagBox = h('details', { class: 'drawer' });
  private selectedPart: string | null = null;
  private scrubbing = false;
  private time: HTMLElement | null = null;
  private slider: HTMLInputElement | null = null;
  private playBtn: HTMLButtonElement | null = null;

  constructor(private readonly view: UnitView) {
    this.el = h('aside', { class: 'inspector' }, this.body, this.diagBox);
    this.render();
  }

  selectPart(key: string | null): void { this.selectedPart = key; this.render(); }

  /** Which build variation is loaded and its siblings; null when the loaded unit has no variations. */
  setVariations(info: VariationPicker | null): void { this.variations = info; this.render(); }
  private variations: VariationPicker | null = null;

  private variationPicker(v: VariationPicker): HTMLElement {
    const buttons = v.options.map((o) => h('button', {
      type: 'button', class: `btn variation${o.id === v.current ? ' active' : ''}`, 'data-id': o.id, title: o.id,
      'aria-pressed': String(o.id === v.current),
      on: { click: () => { if (o.id !== v.current) v.onPick(o.id); } },
    }, o.title));
    return h('div', { class: 'variation-picker', 'aria-label': 'Build variation' },
      h('div', { class: 'muted small' }, `${v.parentTitle}: variation ${v.options.findIndex((o) => o.id === v.current) + 1} of ${v.options.length}`),
      h('div', { class: 'variation-buttons' }, ...buttons));
  }

  /** Cheap per-frame update of the transport readout only. */
  tick(): void {
    const snap = this.currentSnap();
    if (!snap || !this.time || !this.slider) return;
    this.time.textContent = `${snap.seconds.toFixed(2)} / ${snap.duration.toFixed(2)} s`;
    if (!this.scrubbing) this.slider.value = String(snap.seconds);
    if (this.playBtn) this.playBtn.textContent = snap.playing ? 'Pause' : 'Play';
  }

  private currentSnap(): PartSnapshot | undefined {
    return this.view.snapshot().parts.find((p) => p.key === this.selectedPart);
  }

  render(): void {
    clear(this.body);
    this.time = this.slider = this.playBtn = null;
    const snap = this.view.snapshot();
    if (snap.unitId === null) {
      this.body.appendChild(h('div', { class: 'empty muted' }, 'Select a unit from the list.'));
      this.renderDiagnostics();
      return;
    }
    if (this.variations) this.body.appendChild(this.variationPicker(this.variations));
    if (!snap.parts.some((p) => p.key === this.selectedPart)) this.selectedPart = snap.parts[0]?.key ?? null;

    this.body.appendChild(h('h2', {}, snap.unitId));
    this.body.appendChild(this.partsSection(snap.parts));
    const part = snap.parts.find((p) => p.key === this.selectedPart);
    const def = this.view.partDefs.find((d) => d.key === this.selectedPart);
    if (part && def) {
      const state = def.states[part.stateIndex];
      this.body.appendChild(this.statesSection(part, def.states));
      if (state) {
        this.body.appendChild(this.animationSection(part, state));
        this.body.appendChild(this.hideShowSection(part));
      }
    }
    this.renderDiagnostics();
    this.tick();
  }

  private section(title: string, ...children: (Node | null)[]): HTMLElement {
    return h('section', { class: 'panel' }, h('h3', {}, title), ...children);
  }

  private partsSection(parts: PartSnapshot[]): HTMLElement {
    const list = h('div', { class: 'parts' });
    for (const p of parts) {
      list.appendChild(h('button', {
        class: `part ${p.key === this.selectedPart ? 'active' : ''}`, type: 'button', 'data-part': p.key,
        on: { click: () => this.selectPart(p.key) },
      },
      h('span', { class: 'part-key' }, p.key),
      h('span', { class: 'part-meta' }, chip(p.renderer), p.placeholder ? chip('placeholder', 'bad') : null,
        p.attachedTo ? chip(`on ${p.attachedTo.split(':')[1]}`, 'accent') : null)));
    }
    return this.section('Parts', list);
  }

  private statesSection(part: PartSnapshot, states: readonly VisualStateV0[]): HTMLElement {
    const list = h('div', { class: 'states', role: 'listbox', 'aria-label': 'States' });
    states.forEach((s, i) => {
      list.appendChild(h('button', {
        class: `state ${i === part.stateIndex ? 'active' : ''}`, type: 'button', role: 'option', 'data-state': String(i),
        'aria-selected': String(i === part.stateIndex),
        on: { click: () => { void this.view.selectState(part.key, i); } },
      },
      h('span', { class: 'state-idx' }, String(i)),
      h('span', { class: 'state-main' },
        h('span', { class: 'state-model' }, modelName(s.model)),
        h('span', { class: 'chips' }, ...conditionChips(s).map((c) => chip(c)),
          s.hiddenNodes.length ? chip(`${s.hiddenNodes.length} hidden`, 'warn') : null,
          s.animations.length ? chip(`${s.animations.length} anim`) : null))));
    });
    return this.section(`States (${states.length})`, states.length ? list : h('div', { class: 'muted small' }, 'This part has no states.'));
  }

  private animationSection(part: PartSnapshot, state: VisualStateV0): HTMLElement {
    const anims = h('div', { class: 'anims' });
    state.animations.forEach((a, i) => {
      anims.appendChild(h('button', {
        class: `anim ${i === part.animationIndex ? 'active' : ''}`, type: 'button', 'data-anim': String(i),
        on: { click: () => { void this.view.selectAnimation(part.key, i); } },
      }, a.clip, a.idle ? chip('idle') : null, a.asset === null ? chip('unresolved', 'bad') : null));
    });
    if (state.animations.length === 0) anims.appendChild(h('div', { class: 'muted small' }, 'No animation in this state.'));

    const mode = h('select', { 'aria-label': 'Animation mode', on: { change: (e) => {
      const v = (e.target as HTMLSelectElement).value;
      void this.view.setModeOverride(v === '' ? null : (v as AnimationModeV0));
    } } }, h('option', { value: '' }, `data (${state.animationMode})`), ...MODES.map((m) => h('option', { value: m }, m)));
    const speed = h('select', { 'aria-label': 'Speed', on: { change: (e) => this.view.setSpeed(Number((e.target as HTMLSelectElement).value)) } },
      ...[0.25, 0.5, 1, 1.5, 2].map((s) => h('option', { value: String(s), selected: s === 1 }, `${s}x`)));

    this.playBtn = h('button', { type: 'button', class: 'btn', on: { click: () => {
      const s = this.currentSnap();
      if (s?.playing) this.view.pause(part.key); else this.view.play(part.key);
    } } }, 'Pause');
    this.slider = h('input', { type: 'range', min: 0, max: Math.max(part.duration, 0.01), step: 0.01, value: 0, 'aria-label': 'Scrub', disabled: part.animationIndex < 0 });
    this.slider.addEventListener('pointerdown', () => { this.scrubbing = true; });
    this.slider.addEventListener('pointerup', () => { this.scrubbing = false; });
    this.slider.addEventListener('input', () => this.view.seek(part.key, Number(this.slider?.value ?? 0)));
    this.time = h('span', { class: 'time mono' }, '0.00 / 0.00 s');
    const transport = h('div', { class: 'transport' }, this.playBtn, this.slider, this.time,
      h('div', { class: 'row' }, h('label', {}, 'Mode ', mode), h('label', {}, 'Speed ', speed)));
    return this.section('Animation', anims, part.animationIndex >= 0 ? transport : null,
      part.animationIndex >= 0 ? h('div', { class: 'muted small' }, `targets mapped ${part.mappedTargets}, missing `, h('span', { class: part.missingTargets ? 'bad-text' : '', 'data-missing-targets': '' }, String(part.missingTargets))) : null);
  }

  private hideShowSection(part: PartSnapshot): HTMLElement {
    const all = this.view.subObjects(part.key);
    const hidden = new Set(part.hiddenNodes);
    const rows = all.map((n) => h('li', { class: hidden.has(n) ? 'off' : 'on' }, h('span', { class: 'dot' }), n));
    return this.section(`Sub-objects (${all.length - hidden.size} shown, ${hidden.size} hidden)`,
      rows.length ? h('ul', { class: 'subobjects' }, ...rows) : h('div', { class: 'muted small' }, part.placeholder ? 'Placeholder: no model.' : 'No sub-objects.'),
      part.unknownHidden.length ? h('div', { class: 'bad-text small' }, `Not found in model: ${part.unknownHidden.join(', ')}`) : null);
  }

  private renderDiagnostics(): void {
    clear(this.diagBox);
    const diags = this.view.diagnostics;
    const errors = diags.filter((d) => d.severity === 'error').length;
    const warnings = diags.filter((d) => d.severity === 'warning').length;
    this.diagBox.appendChild(h('summary', {}, 'Diagnostics ',
      chip(`${errors} errors`, errors ? 'bad' : ''), chip(`${warnings} warnings`, warnings ? 'warn' : '')));
    const list = h('ul', { class: 'diags' });
    for (const d of diags) {
      list.appendChild(h('li', { class: d.severity }, h('span', { class: 'sev' }, d.severity), h('span', { class: 'code mono' }, d.code),
        d.part ? chip(d.part) : null, h('span', {}, d.message)));
    }
    if (diags.length === 0) list.appendChild(h('li', { class: 'muted' }, 'Nothing to report.'));
    this.diagBox.appendChild(list);
    if (errors > 0) this.diagBox.open = true;
  }
}
