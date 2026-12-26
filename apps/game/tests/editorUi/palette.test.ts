// The editor's tool palette (MK-9): every engine tool has a place, the Supply entry is the place tool with the map's supply template, and each tool shows the options it uses.
import { describe, expect, it } from 'vitest';
import { ALL_TOOLS, defaultToolOptions } from '@threat-command/mapkit';
import type { ToolId } from '@threat-command/mapkit';
import { activeEntry, choose, entriesOf, fieldsFor, nextEntry, SECTIONS, sectionById, sectionOfTool } from '../../src/editor/ui/palette';
import { keysFor } from '../../src/editor/ui/toolsPanel';

const templates = { supply: ['fx.SupplyDock'], tech: [] as string[], props: [] as string[], other: [] as string[] };
const st = (tool: ToolId, template = ''): { tool: ToolId; options: ReturnType<typeof defaultToolOptions>; templates: typeof templates } => ({ tool, options: { ...defaultToolOptions(), template }, templates });

describe('the palette', () => {
  it('lists every engine tool in a section, and only engine tools', () => {
    const listed = new Set(SECTIONS.flatMap((s) => entriesOf(s).map((e) => e.tool)));
    expect(ALL_TOOLS.length).toBeGreaterThan(30);
    for (const t of ALL_TOOLS) expect(listed.has(t), `tool ${t} has no palette entry`).toBe(true);
    for (const t of listed) expect(ALL_TOOLS).toContain(t);
  });

  it('has the six sections of a map maker (terrain, paint, objects, roads and water, players and supplies, AI) plus Select, each with its own key', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual(['select', 'terrain', 'paint', 'objects', 'routes', 'players', 'ai']);
    const keys = SECTIONS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    // none of the session's own keys (camera, brush size, undo)
    for (const k of keys) expect(['w', 'a', 's', 'd', 'q', 'e', '[', ']']).not.toContain(k);
  });

  it('the Supply entry is the place tool with the supply template and a neutral owner; the Tech entry says why it is off when the game has none', () => {
    const supply = entriesOf(sectionById('players')).find((e) => e.role === 'supply');
    const tech = entriesOf(sectionById('players')).find((e) => e.role === 'tech');
    expect(choose(supply!, st('raise'))).toEqual({ tool: 'object-place', options: { template: 'fx.SupplyDock', owner: 'neutral' } });
    expect(choose(tech!, st('raise'))).toEqual({ tool: null, reason: 'This game has no tech buildings yet.' });
    expect(choose(entriesOf(sectionById('objects'))[0]!, st('raise'))).toEqual({ tool: 'object-place', options: {} });
  });

  it('marks the entry in use: the place tool with a supply template is Supply under Players, and Place under Objects', () => {
    expect(activeEntry(st('object-place', 'fx.SupplyDock'), 'players')?.label).toBe('Supply site');
    expect(activeEntry(st('object-place', 'fx.SupplyDock'), 'objects')?.label).toBe('Place');
    expect(activeEntry(st('object-place', 'some.Prop'), 'players')).toBeNull();
    expect(sectionOfTool(st('object-place', 'fx.SupplyDock'))).toBe('players');
    expect(sectionOfTool(st('object-place', 'some.Prop'))).toBe('objects');
    expect(sectionOfTool(st('pass-block'))).toBe('terrain');
    expect(sectionOfTool(st('water-flood'))).toBe('routes');
  });

  it('a section\'s key pressed again steps through its tools and wraps', () => {
    const t = sectionById('terrain');
    const all = entriesOf(t);
    expect(nextEntry(t, null).tool).toBe('raise');
    expect(nextEntry(t, all[0]!).tool).toBe('lower');
    expect(nextEntry(t, all[all.length - 1]!).tool).toBe('raise');
  });

  it('each tool shows the options it uses', () => {
    expect(fieldsFor('raise')).toEqual(['size', 'strength', 'falloff', 'shape']);
    expect(fieldsFor('smooth')).toContain('blend');
    expect(fieldsFor('flatten')[0]).toBe('flattenTo');
    expect(fieldsFor('paint')).toContain('texture');
    expect(fieldsFor('fill')).toEqual(['texture', 'fillBy', 'slopeRange']);
    expect(fieldsFor('object-place')).toEqual(['template', 'owner', 'angle', 'snap']);
    expect(fieldsFor('water-river')).toContain('riverWidth');
    expect(fieldsFor('ai-waypoint-add')).toContain('aiPath');
    expect(fieldsFor('select')).toEqual([]);
    for (const t of ALL_TOOLS) expect(Array.isArray(fieldsFor(t))).toBe(true);
    expect(keysFor('road')).toMatch(/Enter/);
    expect(keysFor('paint')).toMatch(/\[ and \]/);
  });
});
