// CompareController: the Compare mode's sources, pair selection, panel DOM and the surface the test hooks drive.
import type { UnitV0, UnitsFileV0 } from '@threat-command/packs';
import type { UnitSource } from '@threat-command/client/data/unitSource';
import type { ViewerScene } from '../render/scene';
import { chooseLoad, displayLabel, indexUnits } from '@threat-command/client/render/variations';
import { clear, h } from '../ui/dom';
import { CompareView, type CompareCamera, type CompareReport, type Side, type SideReport } from './compareView';
import { PAIR_PRESETS, resolveUnit, sizeRule, type PairPreset, type Size } from './compareMath';

interface SourceState { source: UnitSource; file: UnitsFileV0 }

export interface PairRequest { zh: string; ours: string }

const fmt = (n: number): string => (Math.abs(n) >= 100 ? n.toFixed(1) : n.toFixed(3));
const fmtSize = (s: Size | null): string => (s ? `${fmt(s.width)} x ${fmt(s.length)} x ${fmt(s.height)}` : '-');

export class CompareController {
  readonly view: CompareView;
  /** Left column: pair pickers and camera buttons. */
  readonly controls: HTMLElement;
  /** Right column: measured sizes and statistics. */
  readonly info: HTMLElement;
  private sources: Record<Side, SourceState | null> = { zh: null, ours: null };
  private readonly messages: string[] = [];
  private token = 0;
  private shown = false;
  private studioBefore = false;
  private pairName: string | null = null;
  private readonly presetSelect = h('select', { id: 'compare-pair', 'aria-label': 'Pair preset' });
  private readonly zhSelect = h('select', { id: 'compare-zh', 'aria-label': 'Zero Hour unit' });
  private readonly oursSelect = h('select', { id: 'compare-ours', 'aria-label': 'Our unit' });
  private readonly sameSizeBox = h('input', { type: 'checkbox', id: 'compare-same-size', checked: true });
  private readonly msg = h('div', { class: 'compare-msg small', role: 'status' });

  constructor(private readonly vs: ViewerScene, private readonly onError: (e: unknown) => void, private readonly setStudio: (on: boolean) => void) {
    this.view = new CompareView(vs);
    this.info = h('aside', { class: 'map-info compare-info', hidden: true });
    const cam = (label: string, kind: CompareCamera): HTMLElement =>
      h('button', { type: 'button', class: 'btn', 'data-compare-cam': kind, on: { click: () => this.view.camera(kind) } }, label);
    const studio = h('input', { type: 'checkbox', checked: true });
    studio.addEventListener('change', () => this.setStudio(studio.checked));
    this.sameSizeBox.addEventListener('change', () => { this.view.setSameSize(this.sameSizeBox.checked); this.render(); });
    this.presetSelect.addEventListener('change', () => {
      const p = PAIR_PRESETS[Number(this.presetSelect.value)];   // 'custom' is NaN: nothing to do
      if (p) void this.pair(p.name).catch(onError);
    });
    const free = (): void => { void this.pair({ zh: this.zhSelect.value, ours: this.oursSelect.value }).catch(onError); };
    this.zhSelect.addEventListener('change', free);
    this.oursSelect.addEventListener('change', free);
    this.controls = h('section', { class: 'compare-controls', hidden: true },
      h('h2', {}, 'Compare'),
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, 'Pair'), this.presetSelect),
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, 'Zero Hour (left)'), this.zhSelect),
      h('label', { class: 'field' }, h('span', { class: 'muted small' }, 'Ours (right)'), this.oursSelect),
      h('label', { class: 'toggle' }, this.sameSizeBox, 'Same size (scale ours to Zero Hour)'),
      h('label', { class: 'toggle' }, studio, 'Studio light'),
      h('div', { class: 'compare-cams' }, cam('Game zoom', 'game'), cam('Close-up', 'closeup')),
      this.msg);
    this.presetSelect.append(h('option', { value: 'custom' }, 'Custom'));
    for (const [i, p] of PAIR_PRESETS.entries()) this.presetSelect.append(h('option', { value: String(i) }, p.name));
  }

  get ready(): boolean { return this.sources.zh !== null && this.sources.ours !== null; }

  setSources(zh: SourceState, ours: SourceState): void {
    this.sources = { zh, ours };
    const fill = (sel: HTMLSelectElement, file: UnitsFileV0): void => {
      clear(sel);
      const byId = indexUnits(file.units);
      const rows = file.units.map((u) => ({ id: u.id, label: displayLabel(u, byId) })).sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
      for (const r of rows) sel.append(h('option', { value: r.id }, `${r.label} (${r.id})`));
    };
    fill(this.zhSelect, zh.file);
    fill(this.oursSelect, ours.file);
  }

  show(on: boolean): void {
    this.controls.hidden = !on;
    this.info.hidden = !on;
    if (on === this.shown) return;
    this.shown = on;
    if (on) {
      this.studioBefore = this.vs.studioLight;
      this.view.enter();
      this.setStudio(true);
    } else {
      this.view.leave();
      this.setStudio(this.studioBefore);
    }
  }

  unitsOf(side: Side): UnitV0[] { return this.sources[side]?.file.units ?? []; }

  // ── pairs ──────────────────────────────────────────────────────────────────

  private findPreset(name: string): PairPreset | undefined {
    const q = name.trim().toLowerCase();
    return PAIR_PRESETS.find((p) => p.name.toLowerCase() === q)
      ?? PAIR_PRESETS.find((p) => p.ours.toLowerCase() === q || p.zh.toLowerCase() === q || p.name.toLowerCase().startsWith(q) || p.ours.toLowerCase().endsWith(`.${q}`));
  }

  /** Shows a preset (by name, either id, or a leading word of its name) or a free pair of unit ids. Missing units are reported, not thrown. */
  async pair(spec: string | PairRequest): Promise<CompareReport> {
    if (!this.ready) throw new Error('Compare needs both the Zero Hour data and a pack to be open');
    const token = ++this.token;
    this.messages.length = 0;
    let zhId: string, oursId: string, zhLabel: string | undefined;
    if (typeof spec === 'string') {
      const p = this.findPreset(spec);
      if (!p) throw new Error(`unknown pair "${spec}" (known: ${PAIR_PRESETS.map((x) => x.name).join(', ')})`);
      this.pairName = p.name;
      zhId = p.zh; oursId = p.ours; zhLabel = p.zhLabel;
      this.presetSelect.value = String(PAIR_PRESETS.indexOf(p));
    } else {
      this.pairName = null;
      this.presetSelect.value = 'custom';
      zhId = spec.zh; oursId = spec.ours;
    }
    const zh = resolveUnit(this.unitsOf('zh'), zhId, zhLabel);
    const ours = resolveUnit(this.unitsOf('ours'), oursId);
    if (zh.via === 'label' && zh.unit) this.messages.push(`${zhId} is not in the Zero Hour list; showing ${zh.unit.id} (matched by label "${zhLabel}").`);
    if (!zh.unit) this.messages.push(`Zero Hour unit ${zhId} was not found in the open Zero Hour data.`);
    if (!ours.unit) this.messages.push(`Unit ${oursId} was not found in the open packs.`);
    this.view.setRule(sizeRule(zh.unit?.category, ours.unit?.category));
    if (zh.unit) this.zhSelect.value = zh.unit.id;
    if (ours.unit) this.oursSelect.value = ours.unit.id;
    const load = async (side: Side, id: string | undefined): Promise<void> => {
      const st = this.sources[side];
      if (!st || !id) { await this.view.setSide(side, null); return; }
      const choice = chooseLoad(id, indexUnits(st.file.units));
      try {
        const unit = await st.source.load(choice.id);
        if (token !== this.token) return;
        await this.view.setSide(side, unit);
      } catch (e) {
        const m = `${side === 'zh' ? 'Zero Hour' : 'Ours'} ${choice.id}: ${e instanceof Error ? e.message : String(e)}`;
        this.view.errors.push(m);
        this.messages.push(`Could not load ${choice.id}: ${e instanceof Error ? e.message : String(e)}`);
        await this.view.setSide(side, null);
      }
    };
    this.view.errors.length = 0;
    this.render();
    await Promise.all([load('zh', zh.unit?.id), load('ours', ours.unit?.id)]);
    if (token !== this.token) return this.report();
    this.view.camera(this.view.currentCamera ?? 'game');
    this.render();
    return this.report();
  }

  report(): CompareReport { return this.view.report(); }

  /** All problems for the hooks: load failures, view errors and "not found" messages. */
  allErrors(): string[] {
    const r = this.report();
    return [...r.errors, ...r.zh.errors, ...r.ours.errors, ...this.messages.filter((m) => /not found|Could not load/.test(m))];
  }

  // ── panel ──────────────────────────────────────────────────────────────────

  private render(): void {
    this.msg.textContent = this.messages.join(' ');
    this.msg.classList.toggle('bad-text', this.messages.length > 0);
    const r = this.report();
    const row = (k: string, v: string | number): HTMLElement => h('div', { class: 'kv' }, h('span', { class: 'muted' }, k), h('span', { class: 'mono' }, String(v)));
    const side = (title: string, s: SideReport, native: boolean): HTMLElement => {
      const st = s.stats;
      return h('div', { class: 'panel', 'data-side': native ? 'zh' : 'ours' },
        h('h3', {}, `${title}: ${s.unitId ?? 'none'}`),
        row('triangles', st ? st.triangles.toLocaleString() : '-'),
        row('vertices', st ? st.vertices.toLocaleString() : '-'),
        row('meshes', st ? st.meshes : '-'),
        row('materials', st ? st.materials : '-'),
        row('textures', st ? st.textures : '-'),
        row('largest texture', st?.largestTexture ? `${st.largestTexture.width} x ${st.largestTexture.height}` : '-'),
        row('size (w x l x h)', fmtSize(s.nativeSize)),
        ...(s.errors.length ? s.errors.map((e) => h('div', { class: 'small bad-text' }, e)) : []));
    };
    clear(this.info);
    this.info.append(
      h('h2', {}, this.pairName ?? 'Custom pair'),
      side('Zero Hour', r.zh, true),
      side('Ours', r.ours, false),
      h('div', { class: 'panel' }, h('h3', {}, 'Scale'),
        row('same size', r.sameSize ? 'on' : 'off'),
        row('rule', r.rule === 'height' ? 'heights (infantry)' : 'largest horizontal extent'),
        row('scale applied to ours', r.scale.toFixed(4)),
        row('ours as shown', fmtSize(r.ours.shownSize)),
        h('div', { class: 'small muted' }, 'Sizes are measured in each model\'s own units (Zero Hour world units; ours are metres). The scale factor is the Zero Hour size over ours, so it is the metres-to-world-units conversion for this pair.')));
  }
}
