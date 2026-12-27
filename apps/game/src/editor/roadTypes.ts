// The road and bridge types the Roads tools offer: the world pack's own (`content/packs/u2050-world/roads.json`), the same ones the generator draws and the game's atlas has.
import type { MapPaletteV0, RoadTypesV0 } from '@threat-command/packs';

/** The palette the editor works with: the fixture palette's identity, supply docks and analysis host, with the 2050 content's props (so trees, rocks, houses and cars can be placed and scattered). */
export function withWorldProps(base: MapPaletteV0, world: MapPaletteV0): MapPaletteV0 {
  // the world's biomes come with its props (the arid one); the base's stay first, the editor's default
  return { ...base, props: world.props, biomes: [...new Set([...base.biomes, ...world.biomes])] };
}

/** A map drawn with the world's supply and tech templates (the committed 2050 core maps) is opened under the editor's own, which its check, its palette and its test game know; playing
 *  it swaps them back, as for a generated map. Without this an opened core map "places no supply site" and cannot be test-played. Changes the folder's objects in place. */
export function useEditorTemplates(objects: { template: string }[], editor: MapPaletteV0, world: MapPaletteV0): void {
  const own = new Map([[world.supply.main, editor.supply.main], [world.supply.expansion, editor.supply.expansion]]);
  for (const t of world.tech) { const same = editor.tech.find((x) => x.role === t.role); if (same !== undefined) own.set(t.template, same.template); }
  for (const o of objects) o.template = own.get(o.template) ?? o.template;
}

export function roadTypeIds(types: RoadTypesV0 | undefined): string[] { return types?.roads.map((r) => r.id) ?? []; }

/** What the editor's options start with: the first road type and the first bridge template (empty strings when the pack has none, which the panel says in words). */
export function defaultRoadOptions(types: RoadTypesV0 | undefined): { roadType: string; bridgeTemplate: string } {
  return { roadType: types?.roads[0]?.id ?? '', bridgeTemplate: types?.bridges[0]?.id ?? '' };
}
