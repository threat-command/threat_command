// The left side of the editor (MK-9): the rail of sections, and the panel with the section's tools and the options of the tool in use (brush size, strength, falloff, texture
// swatches, the object browser...). Options are built once per tool and updated in place, so a slider is never rebuilt under the pointer.
import type { ToolId, ToolOptions } from '@threat-command/mapkit';
import type { EditorState } from '../api';
import type { UiContext } from './context';
import { append, button, h, Sections, segmented, setPressed, slider, toggle } from './dom';
import type { Child } from './dom';
import { icon } from './icons';
import { activeEntry, choose, entriesOf, fieldsFor, RANGES, roleOfTemplate, SECTIONS, sectionById, SNAP_CHOICES, templateName, typeName } from './palette';
import type { FieldId, PaletteEntry, SectionId } from './palette';

type Setter = (s: EditorState) => void;

const DEG = Math.PI / 180;

export class ToolsPanel {
  readonly rail: HTMLElement;
  readonly panel: HTMLElement;
  private readonly railButtons = new Map<SectionId, HTMLButtonElement>();
  private readonly title = h('h2', { class: 'ed-panel__title' });
  private readonly hint = h('p', { class: 'ed-tools__hint', id: 'ed-tool-hint' });
  private readonly selectionBox = h('div', { class: 'ed-selection', id: 'editor-selection-text', 'aria-live': 'polite' });
  private readonly toolsBox = h('div', { class: 'ed-tools__groups' });
  private readonly optionsBox = h('div', { class: 'ed-tools__options', id: 'editor-options' });
  private readonly keysBox = h('p', { class: 'ed-tools__keys' });
  private toolButtons: { entry: PaletteEntry; el: HTMLButtonElement }[] = [];
  private setters: Setter[] = [];
  private readonly sections = new Sections();

  constructor(private readonly ctx: UiContext) {
    this.rail = h('nav', { class: 'ed-rail', 'aria-label': 'Tool sections' });
    for (const s of SECTIONS) {
      const b = button({ kind: 'rail', icon: s.icon, label: s.short, title: `${s.label} (${s.key.toUpperCase()})`, attrs: { 'data-section': s.id }, onClick: () => this.pickSection(s.id) });
      this.railButtons.set(s.id, b);
      this.rail.append(b);
    }
    this.panel = h('section', { class: 'ed-panel ed-tools', 'aria-label': 'Tools' },
      h('header', { class: 'ed-panel__head' }, this.title),
      this.toolsBox, this.hint, this.selectionBox, this.optionsBox, this.keysBox);
  }

  /** Shows a section; its first tool is picked unless the tool in use is already one of its own. */
  pickSection(id: SectionId): void {
    const s = this.ctx.state();
    const sec = sectionById(id);
    this.ctx.setUi({ section: id });
    if (activeEntry(s, id) === null) this.pickEntry(entriesOf(sec)[0] as PaletteEntry);
  }

  pickEntry(entry: PaletteEntry): void {
    const s = this.ctx.state();
    const c = choose(entry, s);
    if (c.tool === null) { this.ctx.toast(c.reason, 'info'); return; }
    for (const [k, v] of Object.entries(c.options)) this.ctx.api.setOption(k as keyof ToolOptions, v as never);
    this.ctx.api.setTool(c.tool);
  }

  render(s: EditorState): void {
    const section = this.ctx.ui.section;
    for (const [id, b] of this.railButtons) setPressed(b, id === section);
    const sec = sectionById(section);
    const active = activeEntry(s, section);
    this.sections.when('tools', `${section}|${s.templates.supply.length}|${s.templates.tech.length}`, () => this.buildTools(section, s));
    for (const t of this.toolButtons) setPressed(t.el, active !== null && t.entry.key === active.key);
    this.title.textContent = active === null || active.label === sec.label ? sec.label : `${sec.label}: ${active.label}`;
    this.hint.textContent = s.hint;
    const sig = `${s.tool}|${s.textures.map((t) => `${t.type}:${t.used > 0}`).join()}|${s.players.length}|${s.templates.supply.join()}|${s.templates.tech.join()}|${s.templates.props.join()}|${s.templates.other.join()}|${s.roadTypes.join()}|${s.options.fillBy}|${s.options.flattenHeight === null}`;
    this.sections.when('options', sig, () => this.buildOptions(s));
    for (const set of this.setters) set(s);
    this.keysBox.textContent = keysFor(s.tool);
    this.sections.when('selection', `${s.selectionText}|${s.selection.length}`, () => this.renderSelection(s));
  }

  /** What the Select tool (or a pick) has chosen, with Go and Delete. */
  private renderSelection(s: EditorState): void {
    this.selectionBox.hidden = s.selection.length === 0;
    if (s.selection.length === 0) { this.selectionBox.replaceChildren(); return; }
    const first = s.selection[0];
    this.selectionBox.replaceChildren(
      h('div', { class: 'ed-selection__head' }, h('h3', { class: 'ed-eyebrow', text: `Selected (${s.selection.length})` }),
        first === undefined ? null : button({ kind: 'ghost', size: 'sm', icon: 'locate', title: 'Go there', act: 'jump-selection', onClick: () => this.ctx.api.jumpTo(first) }),
        button({ kind: 'ghost', size: 'sm', icon: 'delete', title: 'Delete (Del)', act: 'delete-selection', onClick: () => this.ctx.api.deleteSelection() })),
      h('ul', { class: 'ed-selection__list' }, ...s.selectionText.split('; ').map((t) => h('li', { text: t }))));
  }

  private buildTools(section: SectionId, s: EditorState): void {
    const sec = sectionById(section);
    this.toolButtons = [];
    const groups = sec.groups.map((g) => {
      const grid = h('div', { class: 'ed-toolgrid' });
      for (const entry of g.entries) {
        const usable = choose(entry, s);
        const b = button({
          kind: 'tool', icon: entry.icon, label: entry.label, title: usable.tool === null ? usable.reason : entry.label, disabled: usable.tool === null,
          attrs: { 'data-tool': entry.tool, 'data-role': entry.role }, onClick: () => this.pickEntry(entry),
        });
        this.toolButtons.push({ entry, el: b });
        grid.append(b);
      }
      return h('div', { class: 'ed-toolgroup' }, g.label === null ? null : h('h3', { class: 'ed-eyebrow', text: g.label }), grid);
    });
    this.toolsBox.replaceChildren(...groups);
  }

  private buildOptions(s: EditorState): void {
    this.setters = [];
    const fields = fieldsFor(s.tool);
    const kids: Child[] = [];
    for (const f of fields) kids.push(this.field(f, s));
    this.optionsBox.replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
    this.optionsBox.hidden = fields.length === 0;
  }

  private opt<K extends keyof ToolOptions>(key: K, value: ToolOptions[K]): void { this.ctx.api.setOption(key, value); }

  private field(f: FieldId, s: EditorState): Node | null {
    const o = s.options;
    const add = <T extends { el: HTMLElement }>(c: T, set: Setter): HTMLElement => { this.setters.push(set); return c.el; };
    switch (f) {
      case 'size': { const c = slider({ key: 'size', label: s.tool === 'object-scatter' || s.tool === 'object-erase' || s.tool === 'autopaint' || s.tool === 'replace' ? 'Radius' : 'Brush size', ...RANGES.size, value: o.size, onInput: (v) => this.opt('size', v) }); return add(c, (x) => c.set(x.options.size)); }
      case 'width': { const c = slider({ key: 'size', label: 'Ramp width', min: 20, max: 400, step: 10, value: o.size, scale: 2, onInput: (v) => this.opt('size', v) }); return add(c, (x) => c.set(x.options.size)); }
      case 'strength': { const c = slider({ key: 'strength', label: 'Strength', ...RANGES.strength, value: o.strength, hint: 'Height added per dab at the centre.', onInput: (v) => this.opt('strength', v) }); return add(c, (x) => c.set(x.options.strength)); }
      case 'blend': { const c = slider({ key: 'strength', label: 'Strength', ...RANGES.blend, value: Math.min(1, o.strength), hint: 'How far each dab moves the ground toward the target.', onInput: (v) => this.opt('strength', v) }); return add(c, (x) => c.set(Math.min(1, x.options.strength))); }
      case 'falloff': {
        const c = segmented({ name: 'falloff', label: 'Falloff', value: o.falloff, options: [{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }], onChange: (v) => this.opt('falloff', v) });
        this.setters.push((x) => c.set(x.options.falloff));
        return labelled('Falloff', c.el);
      }
      case 'shape': {
        const c = segmented({ name: 'shape', label: 'Shape', value: o.shape, options: [{ value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }], onChange: (v) => this.opt('shape', v) });
        this.setters.push((x) => c.set(x.options.shape));
        return labelled('Shape', c.el);
      }
      case 'flattenTo': {
        const mode = segmented<'click' | 'set'>({ name: 'flattenMode', label: 'Flatten to', value: o.flattenHeight === null ? 'click' : 'set', options: [{ value: 'click', label: 'Where I click' }, { value: 'set', label: 'A set height' }], onChange: (v) => this.opt('flattenHeight', v === 'click' ? null : Math.round(s.cursor?.height ?? 60)) });
        this.setters.push((x) => mode.set(x.options.flattenHeight === null ? 'click' : 'set'));
        const wrap = h('div', { class: 'ed-stack' }, labelled('Flatten to', mode.el));
        if (o.flattenHeight !== null) {
          const c = slider({ key: 'flattenHeight', label: 'Height', ...RANGES.flattenTo, value: o.flattenHeight, onInput: (v) => this.opt('flattenHeight', v) });
          this.setters.push((x) => c.set(x.options.flattenHeight ?? 0));
          wrap.append(c.el);
        }
        return wrap;
      }
      case 'level': { const c = slider({ key: 'level', label: 'Level step', ...RANGES.level, value: o.level, hint: 'The ground snaps to multiples of this height.', onInput: (v) => this.opt('level', v) }); return add(c, (x) => c.set(x.options.level)); }
      case 'texture': return this.textures(s);
      case 'fillBy': {
        const c = segmented({ name: 'fillBy', label: 'Fill', value: o.fillBy, options: [{ value: 'type', label: 'Same texture' }, { value: 'slope', label: 'Slope range' }], onChange: (v) => this.opt('fillBy', v) });
        this.setters.push((x) => c.set(x.options.fillBy));
        return labelled('Fill what touches the click and has', c.el);
      }
      case 'slopeRange': {
        if (o.fillBy !== 'slope') return null;
        const a = slider({ key: 'slopeMin', label: 'Slope from', ...RANGES.slope, value: o.slopeMin, onInput: (v) => this.opt('slopeMin', v) });
        const b = slider({ key: 'slopeMax', label: 'Slope to', ...RANGES.slope, value: Math.min(RANGES.slope.max, o.slopeMax), onInput: (v) => this.opt('slopeMax', v) });
        this.setters.push((x) => { a.set(x.options.slopeMin); b.set(Math.min(RANGES.slope.max, x.options.slopeMax)); });
        return h('div', { class: 'ed-stack' }, a.el, b.el);
      }
      case 'replaceInBrush': { const c = toggle({ key: 'replaceInBrush', label: 'Only inside the radius', on: o.replaceInBrush, onChange: (v) => this.opt('replaceInBrush', v) }); return add(c, (x) => c.set(x.options.replaceInBrush)); }
      case 'biomeRules': {
        const rock = segmented({ name: 'autoRock', label: 'Rock texture', value: o.autoRock, options: s.textures.map((t) => ({ value: t.index, label: typeName(t.type) })), onChange: (v) => this.opt('autoRock', v), compact: true });
        const slope = slider({ key: 'autoSlope', label: 'Rock above slope', ...RANGES.autoSlope, value: o.autoSlope, onInput: (v) => this.opt('autoSlope', v) });
        const ground = h('div', { class: 'ed-chips' });
        const chips = s.textures.map((t) => {
          const b = h('button', { type: 'button', class: 'ed-chip', 'data-opt': 'autoGround', 'data-value': t.index, text: typeName(t.type) });
          b.addEventListener('click', () => { const cur = this.ctx.state().options.autoGround; this.opt('autoGround', cur.includes(t.index) ? cur.filter((i) => i !== t.index) : [...cur, t.index].sort((p, q) => p - q)); });
          ground.append(b);
          return [t.index, b] as const;
        });
        this.setters.push((x) => { rock.set(x.options.autoRock); slope.set(x.options.autoSlope); for (const [i, b] of chips) setPressed(b, x.options.autoGround.includes(i)); });
        return h('div', { class: 'ed-stack' }, labelled('Ground textures', ground), labelled('Rock texture', rock.el), slope.el);
      }
      case 'template': return this.templates(s);
      case 'owner': {
        const c = segmented({ name: 'owner', label: 'Owner', value: o.owner, compact: true, onChange: (v) => this.opt('owner', v),
          options: [{ value: 'neutral', label: 'Neutral' }, { value: 'civilian', label: 'Civilian' }, ...s.players.map((p) => ({ value: `player${p.index}`, label: String(p.index), title: `Start ${p.index}`, color: `var(--ed-3d-player-${p.index})` }))] });
        this.setters.push((x) => c.set(x.options.owner));
        return labelled('Owner', c.el);
      }
      case 'angle': { const c = slider({ key: 'angle', label: 'Facing', ...RANGES.angle, unit: '°', value: o.angle / DEG, onInput: (v) => this.opt('angle', Math.round(v) * DEG), scale: 1 }); return add(c, (x) => c.set(x.options.angle / DEG)); }
      case 'snap': {
        const c = segmented({ name: 'snap', label: 'Snap to grid', value: o.snap, options: SNAP_CHOICES.map((x) => ({ value: x.value, label: x.label })), onChange: (v) => this.opt('snap', v), compact: true });
        this.setters.push((x) => c.set(x.options.snap));
        return labelled('Snap to grid', c.el);
      }
      case 'scatter': {
        const list = [...s.templates.props, ...s.templates.other];
        if (list.length === 0) return note('This game has no props to scatter yet. They arrive with the 2050 world pack.');
        const chips = h('div', { class: 'ed-chips' });
        const items = list.map((t) => {
          const b = h('button', { type: 'button', class: 'ed-chip', 'data-opt': 'scatterTemplates', 'data-value': t, text: templateName(t) });
          b.addEventListener('click', () => { const cur = this.ctx.state().options.scatterTemplates; this.opt('scatterTemplates', cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]); });
          chips.append(b);
          return [t, b] as const;
        });
        const spacing = slider({ key: 'scatterSpacing', label: 'Spacing', ...RANGES.scatterSpacing, value: o.scatterSpacing, onInput: (v) => this.opt('scatterSpacing', v) });
        const count = slider({ key: 'scatterCount', label: 'Count per click', ...RANGES.scatterCount, value: o.scatterCount, onInput: (v) => this.opt('scatterCount', v) });
        this.setters.push((x) => { for (const [t, b] of items) setPressed(b, x.options.scatterTemplates.includes(t)); spacing.set(x.options.scatterSpacing); count.set(x.options.scatterCount); });
        return h('div', { class: 'ed-stack' }, labelled('Scatter these', chips), spacing.el, count.el);
      }
      case 'roadType': {
        if (s.roadTypes.length === 0) return note('This world pack has no road types yet, so roads cannot be drawn. They arrive with the 2050 world pack.');
        const c = segmented({ name: 'roadType', label: 'Road type', value: o.roadType, options: s.roadTypes.map((r) => ({ value: r, label: typeName(r) })), onChange: (v) => this.opt('roadType', v) });
        this.setters.push((x) => c.set(x.options.roadType));
        return labelled('Road type', c.el);
      }
      case 'bridgeTemplate': return o.bridgeTemplate === '' ? note('This world pack has no bridges yet. They arrive with the 2050 world pack.') : labelled('Bridge', h('span', { class: 'ed-value', text: templateName(o.bridgeTemplate) }));
      case 'waterHeight': { const c = slider({ key: 'waterHeight', label: 'Water level', ...RANGES.waterHeight, value: o.waterHeight, hint: 'Ground below this height is under water.', onInput: (v) => this.opt('waterHeight', v) }); return add(c, (x) => c.set(x.options.waterHeight)); }
      case 'riverWidth': { const c = slider({ key: 'riverWidth', label: 'River width', ...RANGES.riverWidth, value: o.riverWidth, onInput: (v) => this.opt('riverWidth', v) }); return add(c, (x) => c.set(x.options.riverWidth)); }
      case 'team': {
        const c = segmented<number | null>({ name: 'team', label: 'Team', value: o.team, compact: true, onChange: (v) => this.opt('team', v), options: [{ value: null, label: 'None' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }] });
        this.setters.push((x) => c.set(x.options.team));
        return labelled('Team', c.el);
      }
      case 'aiPath': {
        const label = segmented({ name: 'aiLabel', label: 'Path', value: o.aiLabel, options: [{ value: 'center', label: 'Centre' }, { value: 'flank', label: 'Flank' }, { value: 'backdoor', label: 'Back door' }], onChange: (v) => this.opt('aiLabel', v) });
        const target = segmented({ name: 'aiTarget', label: 'For start', value: o.aiTarget, compact: true, onChange: (v) => this.opt('aiTarget', v), options: s.players.map((p) => ({ value: p.index, label: String(p.index), color: `var(--ed-3d-player-${p.index})` })) });
        this.setters.push((x) => { label.set(x.options.aiLabel); target.set(x.options.aiTarget); });
        return h('div', { class: 'ed-stack' }, labelled('Path', label.el), labelled('Attacking start', target.el));
      }
      case 'areaName': {
        const names = ['CombatZone', ...s.players.flatMap((p) => [`InnerPerimeter${p.index}`, `OuterPerimeter${p.index}`])];
        const c = segmented({ name: 'areaName', label: 'Area', value: o.areaName, compact: true, onChange: (v) => this.opt('areaName', v), options: names.map((n) => ({ value: n, label: n.replace(/([a-z])([A-Z0-9])/g, '$1 $2') })) });
        this.setters.push((x) => c.set(x.options.areaName));
        return labelled('Area', c.el);
      }
    }
  }

  /** The paint tools' texture swatches: the map's textures (with how much ground each covers), and the world pack's other types to add. */
  private textures(s: EditorState): HTMLElement {
    const total = s.textures.reduce((a, t) => a + t.used, 0) || 1;
    const grid = h('div', { class: 'ed-swatches', role: 'radiogroup', 'aria-label': 'Texture' });
    const items = s.textures.map((t) => {
      const b = h('button', { type: 'button', class: 'ed-swatch', role: 'radio', 'data-opt': 'texture', 'data-value': t.index, title: `${typeName(t.type)}: ${Math.round((t.used / total) * 100)} % of the map` },
        h('span', { class: 'ed-swatch__img', style: t.swatch === null ? '' : `background-image:url("${t.swatch}")` }),
        h('span', { class: 'ed-swatch__name', text: typeName(t.type) }),
        h('span', { class: 'ed-swatch__use', text: `${Math.round((t.used / total) * 100)} %` }));
      b.addEventListener('click', () => this.opt('texture', t.index));
      grid.append(b);
      return [t.index, b] as const;
    });
    this.setters.push((x) => { for (const [i, b] of items) b.setAttribute('aria-checked', String(x.options.texture === i)); });
    const manage = h('details', { class: 'ed-details' }, h('summary', { class: 'ed-details__summary' }, icon('chevronRight', 14), 'Textures in this map'));
    const rows = s.textures.map((t) => h('div', { class: 'ed-row' },
      h('span', { class: 'ed-row__swatch', style: t.swatch === null ? '' : `background-image:url("${t.swatch}")` }),
      h('span', { class: 'ed-row__main', text: typeName(t.type) }),
      button({ kind: 'ghost', size: 'sm', icon: 'chevronDown', title: 'Move down (paints under the next)', act: 'texture-down', disabled: t.index >= s.textures.length - 1, onClick: () => this.reorder(t.index, 1) }),
      button({ kind: 'ghost', size: 'sm', icon: 'close', title: t.used > 0 ? 'Paint over it first: it is in use' : 'Remove from the map', act: 'texture-remove', disabled: t.used > 0, onClick: () => this.command({ op: 'texture.remove', args: { index: t.index } }) })));
    const extra = s.terrainTypes.filter((id) => !s.textures.some((t) => t.type === id));
    append(manage, [h('div', { class: 'ed-rows' }, ...rows), extra.length === 0 ? null : h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Add from the world pack' }),
      h('div', { class: 'ed-chips' }, ...extra.map((id) => {
        const b = h('button', { type: 'button', class: 'ed-chip', 'data-act': 'texture-add', 'data-type': id }, h('span', { class: 'ed-chip__swatch', style: s.terrainSwatches[id] === undefined ? '' : `background-image:url("${s.terrainSwatches[id]}")` }), typeName(id));
        b.addEventListener('click', () => this.command({ op: 'texture.add', args: { type: id, tilesAcross: 2 } }));
        return b;
      })))]);
    return h('div', { class: 'ed-stack' }, labelled('Texture', grid), manage);
  }

  private reorder(index: number, by: number): void {
    const n = this.ctx.state().textures.length;
    const order = Array.from({ length: n }, (_, i) => i);
    const j = index + by;
    if (j < 0 || j >= n) return;
    [order[index], order[j]] = [order[j] as number, order[index] as number];
    this.command({ op: 'texture.reorder', args: { order } });
  }

  private command(cmd: Parameters<UiContext['api']['command']>[0]): void {
    const r = this.ctx.api.command(cmd);
    if (!r.ok) this.ctx.toast(r.message, 'error');
  }

  /** The object browser: the game's templates by role, the one in use marked. */
  private templates(s: EditorState): HTMLElement {
    const groups: { label: string; role: 'supply' | 'tech' | 'prop' | 'other'; list: string[] }[] = [
      { label: 'Supply', role: 'supply', list: s.templates.supply }, { label: 'Tech buildings', role: 'tech', list: s.templates.tech },
      { label: 'Props', role: 'prop', list: s.templates.props }, { label: 'On this map', role: 'other', list: s.templates.other },
    ];
    const search = h('input', { type: 'search', class: 'ed-input', placeholder: 'Find an object', 'aria-label': 'Find an object', 'data-opt': 'templateSearch' });
    const list = h('div', { class: 'ed-objlist', role: 'listbox', 'aria-label': 'Objects' });
    const rows: { t: string; el: HTMLElement }[] = [];
    for (const g of groups) {
      if (g.list.length === 0) continue;
      list.append(h('div', { class: 'ed-eyebrow', text: g.label }));
      for (const t of g.list) {
        const el = h('button', { type: 'button', class: 'ed-objrow', role: 'option', 'data-opt': 'template', 'data-value': t },
          h('span', { class: `ed-objrow__dot ed-objrow__dot--${g.role}` }), h('span', { class: 'ed-objrow__name', text: templateName(t) }), h('span', { class: 'ed-objrow__id', text: t }));
        el.addEventListener('click', () => this.opt('template', t));
        list.append(el);
        rows.push({ t, el });
      }
    }
    search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); for (const r of rows) r.el.hidden = q !== '' && !r.t.toLowerCase().includes(q) && !templateName(r.t).toLowerCase().includes(q); });
    const missing = s.templates.tech.length === 0 && s.templates.props.length === 0 ? note('Only supply sites can be placed in this game for now: tech buildings and props arrive with the 2050 content.') : null;
    const field = labelled('Object', h('div', { class: 'ed-stack ed-stack--tight' }, search, list));
    const heading = field.firstElementChild as HTMLElement;
    this.setters.push((x) => {
      const t = x.options.template;
      for (const r of rows) r.el.setAttribute('aria-selected', String(t === r.t));
      heading.textContent = t === '' ? 'Object' : `Object: ${templateName(t)} (${roleOfTemplate(x, t)})`;
    });
    return h('div', { class: 'ed-stack' }, field, missing ?? '');
  }
}

function labelled(label: string, control: Node): HTMLElement {
  return h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: label }), control);
}

function note(text: string): HTMLElement { return h('p', { class: 'ed-note', text }); }

/** The keys that matter for a tool, as one line under its options. */
export function keysFor(tool: ToolId): string {
  const brush = ['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise', 'paint', 'pass-block', 'pass-open', 'pass-clear', 'object-scatter', 'object-erase', 'autopaint', 'replace'];
  const poly = ['road', 'water-polygon', 'water-river', 'ai-area', 'ai-lane'];
  if (brush.includes(tool)) return '[ and ] change the size. Ctrl+Z undoes a whole stroke.';
  if (poly.includes(tool)) return 'Enter or double-click finishes. Esc throws the line away.';
  if (tool === 'select') return 'Shift-click adds to the selection. Delete removes it.';
  return 'Esc cancels. Ctrl+Z undoes.';
}
