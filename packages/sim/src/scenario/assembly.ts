// The engine parts a scenario world is assembled from (plan 10.2). WP-A owns the kernel and the AI; movement, pathing,
// combat and bodies come from WP-B and WP-C. The runner never imports them: whoever calls it supplies an
// `EngineParts` provider, so the same scenario file runs against the test stand-ins (`fixture:` rulesets) and, at
// integration, against the real components (`zh-rules`).
// persist-file: setup - engine parts and map builders, run while a world is set up

import { fromSimMap } from '../map/fromSimMap';
import type { ScenarioMap, SimComponentSpec } from '@threat-command/packs/sim';
import type { ComponentFactory, ControllerFactory, MapSource, Services, SimContent, TemplateDef, World } from '../contracts';
import { combatDataFromContent, createCombat, withCombatComponents } from '../combat';
import type { ObjectCombatRule, TurretsConfig } from '../combat';
import { createTerrain } from '../map/terrain';
import { flat } from '../map/synthetic';
import { locomotionFactory } from '../move/locomotion';
import { physicsFactory } from '../move/physics';
import { glaParts, m5Parts, m6Parts, m6bParts } from '../parts';
import { hackersContainFactories } from '../contain/hackers';
import { hackPowerFactories } from '../hack';
import { partsM3b } from '../parts/m3b';
import { partsU2050 } from '../parts/u2050';
import { createPathfinder } from '../path/queue';

export interface EngineParts {
  /** Component factories beyond the built-in AI (bodies, physics, weapons ...). */
  factories: readonly ComponentFactory[];
  /** Subsystem implementations (combat, terrain, pathfinder ...). The partition is built by the world. */
  services: Partial<Services>;
  /** Called once with the finished world (late binding for services that need it). */
  bind?(world: World): void;
  /** Content the world is built from when it differs from the compiled content (the real parts add components to templates). */
  content?: SimContent;
  /** Milestone 6: builds the controller of a computer player (`players[].ai` of a scenario, the skirmish setup's AI slots). Absent = no AI available. */
  controllers?: ControllerFactory;
  /**
   * Milestone 7: the content transform these parts apply (`content` above is `prepare(compiled content)`). A world with live content
   * (`SimConfig.live`) re-runs it on every entry an `overlay.apply` recompiles, so the parts' added components follow the overlay.
   * Absent = the identity (stand-in parts add nothing).
   */
  prepare?(content: SimContent): SimContent;
}

export type EnginePartsProvider = (map: MapSource, content: SimContent) => EngineParts;

/** Builds the map of a scenario. The default supports `flat`; richer recipes need WP-B's builders (`MapBuilder`). */
export type MapBuilder = (map: ScenarioMap) => MapSource;

export const defaultMapBuilder: MapBuilder = (map) => {
  if ('synthetic' in map && map.synthetic.kind === 'flat') {
    const r = map.synthetic;
    return flat(r.cells[0], r.cells[1], r.height);
  }
  // WP-B builders (docs/formats/sim-map.md): every other recipe, and whole map files
  if ('synthetic' in map) return fromSimMap({ schema: 'gen.sim-map/0', id: `scenario.${map.synthetic.kind}`, recipe: map.synthetic });
  if ('stockMap' in map) throw new Error(`the scenario needs the stock map ${map.stockMap}; build it with stockMapBuilder over maps loaded from the game's maps pack`);
  if ('ref' in map) throw new Error(`the scenario needs the map ${map.ref} (logicHash ${map.logicHash}); build it with refMapBuilder over maps from a map library`);
  return fromSimMap(map.simMap);
};

/**
 * The builder for scenarios that may name stock maps: `stockMap` ids come from `maps` (loaded by the caller with
 * `fromMapPack`; the sim reads no files), every other map from `defaultMapBuilder`. A missing id is an error that names it.
 */
export function stockMapBuilder(maps: ReadonlyMap<string, MapSource>): MapBuilder {
  return (map) => {
    if (!('stockMap' in map)) return defaultMapBuilder(map);
    const found = maps.get(map.stockMap);
    if (found === undefined) throw new Error(`stock map ${map.stockMap} was not loaded`);
    return found;
  };
}

/** A map a library supplies for a `{ ref, logicHash }` scenario map: the map, and the logicHash the library computed over its decoded content (the sim cannot hash a map file; the map tools can). */
export interface LibraryMap { source: MapSource; logicHash: string }

/**
 * The builder for scenarios that name a map by `{ ref, logicHash }` (gen.scenario/6): the map comes from `maps` by id, and is refused, naming both hashes, when the hash the library
 * computed is not the one the scenario recorded. Every other map form goes to `base` (default `defaultMapBuilder`).
 */
export function refMapBuilder(maps: ReadonlyMap<string, LibraryMap>, base: MapBuilder = defaultMapBuilder): MapBuilder {
  return (map) => {
    if (!('ref' in map)) return base(map);
    const found = maps.get(map.ref);
    if (found === undefined) throw new Error(`map ${map.ref} was not loaded (the scenario needs logicHash ${map.logicHash})`);
    if (found.logicHash !== map.logicHash) {
      throw new Error(`map ${map.ref} has logicHash ${found.logicHash}, but the scenario was recorded on logicHash ${map.logicHash}: a replay is never played on a different map`);
    }
    return found.source;
  };
}

/** The `{ ref, logicHash }` maps a scenario needs (none for any other map form). */
export function mapRefsOf(map: ScenarioMap): { ref: string; logicHash: string }[] {
  return 'ref' in map ? [{ ref: map.ref, logicHash: map.logicHash }] : [];
}

/** The stock map ids a scenario needs (none for a synthetic or embedded map). */
export function stockMapsOf(map: ScenarioMap): string[] {
  return 'stockMap' in map ? [map.stockMap] : [];
}

// ---------------------------------------------------------------------------------------------------------
// The real engine parts (Milestone 4 integration, extended in Milestone 5 phase 0 with `parts/`): WP-C combat, WP-B movement and
// pathfinding behind the contract services, then the M5 fragments. The CLI, the browser worker and the tests all build their worlds through `realParts`, so a scenario has
// the same hash everywhere.

const MOVE_EXCLUDED_KINDS = ['projectile', 'structure'];

/** The `ai.*` component's turret list (already converted to sim units by `compileContent`), if any. */
function turretsOf(components: readonly SimComponentSpec[]): TurretsConfig | undefined {
  for (const c of components) {
    if (!c.type.startsWith('ai.')) continue;
    const turrets = (c.config as { turrets?: unknown } | undefined)?.turrets;
    if (Array.isArray(turrets) && turrets.length > 0) return { turrets: turrets as TurretsConfig['turrets'] };
  }
  return undefined;
}

/**
 * Adds the components the ruleset keeps as object-level fields: combat's `weapons`, `experience` and `turrets`
 * (`withCombatComponents`), and for a unit with a `normal` locomotor set the `physics` it needs plus `locomotion`
 * (which resolves its locomotor through `content.locomotors`). The content hash is unchanged.
 */
export function withEngineComponents(content: SimContent): SimContent {
  const templates: TemplateDef[] = content.templates.map((t) => {
    const rule: ObjectCombatRule = {
      armorSets: t.armorSets ?? [],
      weaponSets: t.weaponSets ?? [],
      experience: t.experience ?? { value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false },
    };
    let components: SimComponentSpec[] = withCombatComponents(rule, t.components, turretsOf(t.components));
    const normal = t.locomotorSets?.find((s) => s.set === 'normal') ?? t.locomotorSets?.[0];
    const movable = normal !== undefined && normal.refs.some((r) => content.locomotors?.has(r) === true)
      && !t.kinds.some((k) => MOVE_EXCLUDED_KINDS.includes(k)) && !components.some((c) => c.type === 'ai.missile')
      && !components.some((c) => c.type === 'locomotion');
    if (movable) {
      if (!components.some((c) => c.type === 'physics')) components = [...components, { type: 'physics', key: 'physics', config: {} }];
      const at = components.findIndex((c) => c.type === 'physics') + 1;
      components = [...components.slice(0, at), { type: 'locomotion', key: 'locomotion', config: {} }, ...components.slice(at)];
    }
    return { ...t, components };
  });
  const byId = new Map(templates.map((t) => [t.id, t] as const));
  return { ...content, templates, template: (id) => byId.get(id) };
}

/**
 * The real engine parts for a map and compiled content: combat (bodies, weapons, turrets, projectiles, death), physics,
 * locomotion, the SAGE pathfinder and the map's terrain. Pass it as `EnginePartsProvider` to `runScenario` or `createSim`
 * (use `parts.content`, which carries the added components).
 */
export const realParts: EnginePartsProvider = (map, content) => {
  const prepared = withEngineComponents(content);
  const combat = createCombat(combatDataFromContent(prepared));
  const terrain = createTerrain(map);
  const pathfinder = createPathfinder({ map, terrain, symmetricFootprints: prepared.gameData.symmetricFootprints });
  const m5 = m5Parts(prepared); // Milestone 5: economy, construction, supply, containers ... (parts/index.ts)
  const m6 = m6Parts(prepared); // Milestone 6: the skirmish AI player, air and weapons, ground modules, stealth
  const m6b = m6bParts(prepared); // Milestone 6b: powers, the map world, unit behaviours (parts/m6b{A,B,C}.ts; stubs until the work packages fill them)
  const m3b = partsM3b(prepared); // Milestone 3b: bridges and trains (parts/m3b.ts)
  const u2050 = partsU2050(prepared); // 2050: power upkeep (parts/u2050.ts)
  // the engine's own components, with no Zero Hour module behind them (hacking from the main building, docs/components/hack-power.md): a Zero Hour pack never names them, so they are inert there
  const engineFactories = [...hackersContainFactories, ...hackPowerFactories];
  const gla = glaParts(prepared); // the GLA milestone: workers, holes, tunnels, disguise, infiltration (parts/gla{A,B,C}.ts; stubs until the work packages fill them)
  return {
    content: prepared,
    prepare: withEngineComponents,
    factories: [...combat.factories, physicsFactory, locomotionFactory, ...m5.factories, ...m6.factories, ...m6b.factories, ...(m3b.factories ?? []), ...(u2050.factories ?? []), ...gla.factories, ...engineFactories],
    services: { terrain, pathfinder, combat: combat.service, ...m5.services, ...m6.services, ...m6b.services, ...gla.services },
    bind(world) {
      combat.service.bind(world);
      pathfinder.attach(world);
      m5.bind(world);
      m6.bind(world);
      m6b.bind(world);
      gla.bind(world);
      u2050.bind?.(world);
    },
    ...(m6.controllers === undefined ? {} : { controllers: m6.controllers }),
  };
};
