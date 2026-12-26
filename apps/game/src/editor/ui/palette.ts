// The tool palette (MK-9): every engine tool in one of six sections a map maker thinks in, with a label, an icon, and the option fields it shows. Pure data and lookups, so Node tests
// check that no engine tool is missing and that each tool shows the options it uses.
import type { ToolId, ToolOptions } from '@threat-command/mapkit';
import type { EditorState } from '../api';
import type { IconName } from './icons';

export type SectionId = 'select' | 'terrain' | 'paint' | 'objects' | 'routes' | 'players' | 'ai';

/** A palette entry: a tool, sometimes with a preset (the Supply entry is the place tool with the map's supply template). */
export interface PaletteEntry {
  key: string;
  tool: ToolId;
  label: string;
  icon: IconName;
  /** `supply` / `tech`: the place tool with that role's first template. */
  role?: 'supply' | 'tech';
}

export interface PaletteSection {
  id: SectionId;
  label: string;
  /** The rail's short label. */
  short: string;
  icon: IconName;
  /** Keyboard shortcut (pressed again, it steps through the section's tools). */
  key: string;
  groups: { label: string | null; entries: PaletteEntry[] }[];
}

const e = (tool: ToolId, label: string, icon: IconName, role?: 'supply' | 'tech'): PaletteEntry => ({ key: role === undefined ? tool : `${tool}:${role}`, tool, label, icon, ...(role === undefined ? {} : { role }) });

export const SECTIONS: readonly PaletteSection[] = [
  { id: 'select', label: 'Select', short: 'Select', icon: 'select', key: 'v', groups: [{ label: null, entries: [e('select', 'Select', 'select')] }] },
  {
    id: 'terrain', label: 'Terrain', short: 'Terrain', icon: 'terrain', key: '1', groups: [
      { label: 'Height', entries: [e('raise', 'Raise', 'raise'), e('lower', 'Lower', 'lower'), e('smooth', 'Smooth', 'smooth'), e('flatten', 'Flatten', 'flatten'), e('plateau', 'Plateau', 'plateau'), e('noise', 'Roughen', 'noise'), e('ramp', 'Ramp', 'ramp'), e('eyedropper', 'Pick height', 'eyedropper')] },
      { label: 'Pathing', entries: [e('pass-block', 'Block', 'block'), e('pass-open', 'Open', 'open'), e('pass-clear', 'Clear', 'clear')] },
    ],
  },
  { id: 'paint', label: 'Paint', short: 'Paint', icon: 'paint', key: '2', groups: [{ label: null, entries: [e('paint', 'Brush', 'paint'), e('fill', 'Fill', 'fill'), e('replace', 'Replace', 'replace'), e('autopaint', 'Biome rules', 'autopaint')] }] },
  {
    id: 'objects', label: 'Objects', short: 'Objects', icon: 'objects', key: '3', groups: [
      { label: null, entries: [e('object-place', 'Place', 'place'), e('object-move', 'Move', 'move'), e('object-rotate', 'Rotate', 'rotate'), e('object-duplicate', 'Duplicate', 'duplicate'), e('object-delete', 'Delete', 'delete'), e('object-scatter', 'Scatter', 'scatter'), e('object-erase', 'Erase', 'erase')] },
    ],
  },
  {
    id: 'routes', label: 'Roads and water', short: 'Roads', icon: 'routes', key: '4', groups: [
      { label: 'Roads', entries: [e('road', 'Road', 'road'), e('bridge', 'Bridge', 'bridge')] },
      { label: 'Water', entries: [e('water-polygon', 'Pond', 'pond'), e('water-river', 'River', 'river'), e('water-flood', 'Flood', 'flood')] },
    ],
  },
  {
    id: 'players', label: 'Players and supplies', short: 'Players', icon: 'players', key: '5', groups: [
      { label: 'Starts', entries: [e('start-add', 'Add start', 'startAdd'), e('start-move', 'Move start', 'startMove'), e('start-remove', 'Remove start', 'startRemove'), e('start-team', 'Set team', 'team')] },
      { label: 'Supplies', entries: [e('object-place', 'Supply site', 'supply', 'supply'), e('object-place', 'Tech building', 'tech', 'tech')] },
    ],
  },
  {
    id: 'ai', label: 'AI', short: 'AI', icon: 'ai', key: '6', groups: [
      { label: 'Paths', entries: [e('ai-waypoint-add', 'Add point', 'waypointAdd'), e('ai-waypoint-move', 'Move point', 'waypointMove'), e('ai-waypoint-remove', 'Remove point', 'waypointRemove')] },
      { label: 'Plans', entries: [e('ai-area', 'Area', 'area'), e('ai-lane', 'Lane', 'lane')] },
    ],
  },
];

export const entriesOf = (s: PaletteSection): PaletteEntry[] => s.groups.flatMap((g) => g.entries);
export const sectionById = (id: SectionId): PaletteSection => SECTIONS.find((s) => s.id === id) as PaletteSection;

/** The role of a template in the open map's palette. */
export function roleOfTemplate(state: Pick<EditorState, 'templates'>, template: string): 'supply' | 'tech' | 'prop' | 'other' {
  const t = state.templates;
  return t.supply.includes(template) ? 'supply' : t.tech.includes(template) ? 'tech' : t.props.includes(template) ? 'prop' : 'other';
}

/** Which entry is in use: the tool, and for the place tool, the Supply or Tech entry when the template has that role and the section showing is Players. */
export function activeEntry(state: Pick<EditorState, 'tool' | 'options' | 'templates'>, section: SectionId): PaletteEntry | null {
  const sec = sectionById(section);
  const all = entriesOf(sec).filter((x) => x.tool === state.tool);
  if (all.length <= 1) return all[0] ?? null;
  const role = roleOfTemplate(state, state.options.template);
  return all.find((x) => x.role === role) ?? null;
}

/** The section a tool belongs in, for a tool set from elsewhere (a keyboard shortcut, the session): the first section that lists it. */
export function sectionOfTool(state: Pick<EditorState, 'tool' | 'options' | 'templates'>): SectionId {
  if (state.tool === 'object-place') {
    const role = roleOfTemplate(state, state.options.template);
    return role === 'supply' || role === 'tech' ? 'players' : 'objects';
  }
  return SECTIONS.find((s) => entriesOf(s).some((x) => x.tool === state.tool))?.id ?? 'select';
}

/** What choosing an entry does: the tool, and the option changes its preset makes (null when the entry cannot be used on this map, with the reason). */
export function choose(entry: PaletteEntry, state: Pick<EditorState, 'templates'>): { tool: ToolId; options: Partial<ToolOptions> } | { tool: null; reason: string } {
  if (entry.role === undefined) return { tool: entry.tool, options: {} };
  const list = entry.role === 'supply' ? state.templates.supply : state.templates.tech;
  const first = list[0];
  if (first === undefined) return { tool: null, reason: entry.role === 'supply' ? 'This game has no supply template.' : 'This game has no tech buildings yet.' };
  return { tool: entry.tool, options: { template: first, owner: 'neutral' } };
}

/** The entry after the one in use, for a section's shortcut pressed again. */
export function nextEntry(section: PaletteSection, current: PaletteEntry | null): PaletteEntry {
  const list = entriesOf(section);
  const i = current === null ? -1 : list.findIndex((x) => x.key === current.key);
  return list[(i + 1) % list.length] as PaletteEntry;
}

/** The option fields the tool panel shows for a tool, in order. */
export type FieldId =
  | 'size' | 'width' | 'strength' | 'blend' | 'falloff' | 'shape' | 'flattenTo' | 'level'
  | 'texture' | 'fillBy' | 'slopeRange' | 'replaceInBrush' | 'biomeRules'
  | 'template' | 'owner' | 'angle' | 'snap' | 'scatter'
  | 'roadType' | 'bridgeTemplate' | 'waterHeight' | 'riverWidth'
  | 'team' | 'aiPath' | 'areaName';

const FIELDS: Record<ToolId, FieldId[]> = {
  select: [],
  raise: ['size', 'strength', 'falloff', 'shape'], lower: ['size', 'strength', 'falloff', 'shape'], noise: ['size', 'strength', 'falloff', 'shape'],
  smooth: ['size', 'blend', 'falloff', 'shape'], flatten: ['flattenTo', 'size', 'blend', 'falloff', 'shape'], plateau: ['level', 'size', 'blend', 'falloff', 'shape'],
  ramp: ['width'], eyedropper: [],
  paint: ['texture', 'size', 'shape'], fill: ['texture', 'fillBy', 'slopeRange'], replace: ['texture', 'replaceInBrush', 'size'], autopaint: ['biomeRules', 'size'],
  'pass-block': ['size', 'shape'], 'pass-open': ['size', 'shape'], 'pass-clear': ['size', 'shape'],
  'object-place': ['template', 'owner', 'angle', 'snap'], 'object-move': ['snap'], 'object-rotate': [], 'object-delete': [], 'object-duplicate': [],
  'object-scatter': ['scatter', 'size', 'owner'], 'object-erase': ['size'],
  road: ['roadType', 'snap'], bridge: ['bridgeTemplate', 'snap'],
  'water-polygon': ['waterHeight', 'snap'], 'water-river': ['waterHeight', 'riverWidth', 'snap'], 'water-flood': ['waterHeight'],
  'start-add': ['team', 'snap'], 'start-move': ['snap'], 'start-remove': [], 'start-team': ['team'],
  'ai-waypoint-add': ['aiPath', 'snap'], 'ai-waypoint-move': ['snap'], 'ai-waypoint-remove': [], 'ai-area': ['areaName', 'snap'], 'ai-lane': ['aiPath', 'snap'],
};

export function fieldsFor(tool: ToolId): readonly FieldId[] { return FIELDS[tool] ?? []; }

/** The tools whose stroke is a brush (the decal shows), for the hint line and the `[` `]` keys. */
export const BRUSH_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise', 'paint', 'pass-block', 'pass-open', 'pass-clear', 'object-scatter', 'object-erase', 'autopaint']);

/** Slider ranges. Strength is world units per dab for raise, lower and roughen, and a 0..1 blend toward the target for smooth, flatten and plateau. */
export const RANGES = {
  size: { min: 10, max: 400, step: 5 },
  strength: { min: 0.5, max: 20, step: 0.5 },
  blend: { min: 0.05, max: 1, step: 0.05 },
  level: { min: 5, max: 80, step: 5 },
  flattenTo: { min: 0, max: 159, step: 1 },
  angle: { min: -180, max: 180, step: 15 },
  waterHeight: { min: 0, max: 159, step: 1 },
  riverWidth: { min: 20, max: 300, step: 5 },
  scatterSpacing: { min: 10, max: 200, step: 5 },
  scatterCount: { min: 1, max: 100, step: 1 },
  autoSlope: { min: 1, max: 40, step: 0.5 },
  slope: { min: 0, max: 60, step: 0.5 },
} as const;

export const SNAP_CHOICES: readonly { value: number; label: string }[] = [{ value: 0, label: 'Off' }, { value: 10, label: '10' }, { value: 25, label: '25' }, { value: 50, label: '50' }];

/** A terrain type id's readable name: `generic.terrain.Grass` is "Grass". */
export const typeName = (id: string): string => id.replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2');
/** A template id's readable name: `fx.SupplyDock` is "Supply Dock". */
export const templateName = typeName;
