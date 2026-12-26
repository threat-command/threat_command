// The 2050 open map and the Base Stealth upgrade (docs/plans/base-shield.md) as content that can be built either way.
// The sources (assignments.json, the faction documents, the archetypes) carry the open-map content; this module takes it out again while the shipped ruleset is still the fog of war,
// so the committed pack, every recorded hash and every test save stay what they were. `OPEN_MAP_SHIPS` is the one switch: true builds the open map into the shipped pack
// (the switch-on step, docs/plans/base-shield.md "Switching the open map on").
// `GEN_OPEN_MAP=1` builds the open variant without changing the switch (QA, scenarios and the dev game: `npm run open-pack`).

import type { ArchetypeLibrary } from './archetypes';

/** The switch. True: the shipped 2050 ruleset is the open map with Base Stealth. False: the fog of war. */
export const OPEN_MAP_SHIPS = true;

/** The upgrade the open map adds (one entry in every faction document and assignment map). */
export const OPEN_MAP_UPGRADES: readonly string[] = ['Base Stealth'];

/** Components the open map adds to existing helper objects (Satellite Scan's eye, Signals Intercept's relay). */
export const OPEN_MAP_COMPONENT_USES: readonly string[] = ['shieldBreaker', 'strikeSight'];

/** Whether a build includes the open map: the explicit argument, else `GEN_OPEN_MAP=1`, else the switch. */
export function openMapBuild(explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  if (typeof process !== 'undefined' && process.env['GEN_OPEN_MAP'] === '1') return true;
  return OPEN_MAP_SHIPS;
}

/** Drops every component reference of the open map from nested `components` arrays, in place. */
function stripComponentUses(node: unknown): void {
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i--) {
      const x = node[i] as unknown;
      if (typeof x === 'object' && x !== null && !Array.isArray(x) && OPEN_MAP_COMPONENT_USES.includes(String((x as { use?: unknown }).use))) node.splice(i, 1);
      else stripComponentUses(x);
    }
  } else if (typeof node === 'object' && node !== null) {
    for (const v of Object.values(node)) stripComponentUses(v);
  }
}

/** The archetype library for a fog-of-war build: no open-map vision mode, no shield breakers. */
export function withoutOpenMapArchetypes(lib: ArchetypeLibrary): ArchetypeLibrary {
  const clone = JSON.parse(JSON.stringify(lib.abilities)) as ArchetypeLibrary['abilities'];
  stripComponentUses(clone);
  const defaults = JSON.parse(JSON.stringify(lib.defaults)) as { gameData?: { vision?: Record<string, unknown> } } & Record<string, unknown>;
  const vision = (defaults as { gameData?: { vision?: Record<string, unknown> } }).gameData?.vision;
  if (vision !== undefined) { delete vision['mode']; delete vision['holeScale']; delete vision['strikeHoleScale']; }
  return { ...lib, abilities: clone, defaults: defaults as unknown as ArchetypeLibrary['defaults'] };
}
