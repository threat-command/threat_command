// Moves a map source (`gen.map-src/0` folder) from one game's palette and biome to another's: the terrain types of its texture slots, the supply and tech templates of its objects,
// and the names the map says it is for. A committed core map is written for the engine's fixture (`generic.terrain.*`, `fx.SupplyDock`); played in the Zero Hour game it must name
// terrain types and objects that game has. Slots keep their order (the paint image indexes them), so the map looks as it was painted, in the new game's ground.
import type { MapBiomeV0, MapPaletteV0 } from '@threat-command/packs';

export interface RetargetEnd { palette: MapPaletteV0; biome: MapBiomeV0 }

interface TextureSlot { type: string; tilesAcross: number }

/** Source terrain type -> target slot, by role: ground by position (the last target ground when the source has more), then worn, rock and shore. */
export function terrainMapping(from: MapBiomeV0, to: MapBiomeV0): Map<string, TextureSlot> {
  const out = new Map<string, TextureSlot>();
  const lastGround = to.ground[to.ground.length - 1] as TextureSlot;
  from.ground.forEach((g, i) => out.set(g.type, to.ground[i] ?? lastGround));
  out.set(from.worn.type, to.worn);
  out.set(from.rock.type, to.rock);
  if (from.shore !== undefined) out.set(from.shore.type, to.shore ?? to.ground[1] ?? lastGround);
  return out;
}

/** Source template -> target template: the supply and tech templates, and the props class for class (a class the target lacks keeps its template). */
export function templateMapping(from: RetargetEnd, to: RetargetEnd): Map<string, string> {
  const out = new Map<string, string>();
  out.set(from.palette.supply.main, to.palette.supply.main);
  out.set(from.palette.supply.expansion, to.palette.supply.expansion);
  for (const t of from.palette.tech) {
    const same = to.palette.tech.find((x) => x.role === t.role);
    if (same !== undefined) out.set(t.template, same.template);
  }
  const target = to.palette.props[to.biome.id] ?? [];
  for (const c of from.palette.props[from.biome.id] ?? []) {
    const into = target.find((x) => x.class === c.class);
    if (into === undefined || into.templates.length === 0) continue;
    c.templates.forEach((t, i) => out.set(t, into.templates[i % into.templates.length] as string));
  }
  return out;
}

/** The files of the source with `map.json` rewritten for the target; the images are untouched. */
export function retargetSource(files: Readonly<Record<string, Uint8Array>>, from: RetargetEnd, to: RetargetEnd): Record<string, Uint8Array> {
  const raw = files['map.json'];
  if (raw === undefined) throw new Error('the map source has no map.json');
  const doc = JSON.parse(new TextDecoder().decode(raw)) as {
    meta: { game?: string; biome?: string; requires?: { palette?: string } };
    textures: TextureSlot[]; objects: { template: string }[];
  };
  const terrain = terrainMapping(from.biome, to.biome);
  const templates = templateMapping(from, to);
  doc.textures = doc.textures.map((t) => terrain.get(t.type) ?? t);
  for (const o of doc.objects) o.template = templates.get(o.template) ?? o.template;
  doc.meta.game = to.palette.id;
  doc.meta.biome = to.biome.id;
  doc.meta.requires = { ...(doc.meta.requires ?? {}), palette: to.palette.id };
  return { ...files, 'map.json': new TextEncoder().encode(JSON.stringify(doc)) };
}
