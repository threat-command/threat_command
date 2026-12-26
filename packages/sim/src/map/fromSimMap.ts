// Builds a `MapSource` from a `gen.sim-map/0` file (docs/formats/sim-map.md). Scenarios embed these as data.

import { validateSimMap } from '@threat-command/packs/sim';
import type { SimMapRecipe, SimMapV0 } from '@threat-command/packs/sim';
import type { MapExtras } from './synthetic';
import type { MapArea, MapBridge, MapBridgeTemplate, MapPlacement, MapSource, MapWaypoint } from '../contracts';
import { cliffWall, flat, heightField, pool, ridge } from './synthetic';

const DEG_TO_RAD = Math.PI / 180;

function placementsOf(file: SimMapV0): MapPlacement[] {
  return (file.placements ?? []).map((p) => ({
    template: p.template,
    pos: { x: p.pos[0], y: p.pos[1], z: p.pos[2] },
    yaw: p.yawDeg * DEG_TO_RAD,
    owner: p.owner,
  }));
}

function waypointsOf(file: SimMapV0): MapWaypoint[] {
  return (file.waypoints ?? []).map((w) => ({
    name: w.name,
    pos: { x: w.pos[0], y: w.pos[1], z: w.pos[2] },
    ...(w.labels === undefined ? {} : { labels: [...w.labels] }),
    ...(w.links === undefined ? {} : { links: [...w.links] }),
    ...(w.biDirectional === undefined ? {} : { biDirectional: w.biDirectional }),
  }));
}

function areasOf(file: SimMapV0): MapArea[] {
  return (file.areas ?? []).map((a) => ({ name: a.name, points: a.points.map(([x, y]) => ({ x, y })), water: a.water === true, river: a.river === true }));
}

/** A synthetic bridge is `width` wide about the line between its ends: the model extent is symmetric (minY = -width/2) and the scale 1. */
function bridgesOf(file: SimMapV0): MapBridge[] {
  return (file.bridges ?? []).map((b) => ({
    template: b.template ?? 'synthetic.Bridge',
    from: { x: b.from[0], y: b.from[1] },
    to: { x: b.to[0], y: b.to[1] },
    ...(b.name === undefined ? {} : { name: b.name }),
    scale: 1,
    minY: -b.width / 2,
    maxY: b.width / 2,
  }));
}

function bridgeTemplatesOf(file: SimMapV0): Record<string, MapBridgeTemplate> {
  const out: Record<string, MapBridgeTemplate> = {};
  for (const [id, t] of Object.entries(file.bridgeTemplates ?? {})) out[id] = { towers: { ...t.towers }, scaffold: t.scaffold, scaffoldSupport: t.scaffoldSupport };
  return out;
}

function buildRecipe(recipe: SimMapRecipe, extras: MapExtras): MapSource {
  switch (recipe.kind) {
    case 'flat':
      return flat(recipe.cells[0], recipe.cells[1], recipe.height, extras);
    case 'heightField': {
      const [sx, sy] = recipe.samples;
      return heightField(sx, sy, (i, j) => recipe.heights[j * sx + i] as number, extras);
    }
    case 'ridge':
      return ridge({ ...extras, cells: recipe.cells, base: recipe.base, height: recipe.height, width: recipe.width, from: recipe.from, to: recipe.to });
    case 'cliffWall':
      return cliffWall({ ...extras, cells: recipe.cells, height: recipe.height, x: recipe.x, gapFrom: recipe.gapFrom, gapTo: recipe.gapTo });
    case 'pool':
      return pool({ ...extras, cells: recipe.cells, base: recipe.base, polygon: recipe.polygon, height: recipe.height });
  }
}

/** Validates then builds. Throws with every validation problem when the file is not a valid `gen.sim-map/0`. */
export function fromSimMap(json: unknown): MapSource {
  const result = validateSimMap(json);
  if (!result.ok || result.value === undefined) {
    throw new Error(`invalid gen.sim-map/0: ${result.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  }
  const file = result.value;
  const bridges = bridgesOf(file);
  const bridgeTemplates = bridgeTemplatesOf(file);
  return buildRecipe(file.recipe, {
    id: file.id, placements: placementsOf(file), waypoints: waypointsOf(file), areas: areasOf(file),
    ...(bridges.length === 0 ? {} : { bridges }),
    ...(Object.keys(bridgeTemplates).length === 0 ? {} : { bridgeTemplates }),
  });
}
