// The supply and tech markers of the skirmish map preview (EA `MapUtil.cpp` ParseObjectDataChunk, `SkirmishGameOptionsMenu.cpp` positionAdditionalImages, `W3DControlBar.cpp`
// W3DDrawMapPreview). This is how Zero Hour tells a player where a map's supplies are before the game starts: a "Cash" icon on every placed object whose template has
// KindOf SUPPLY_SOURCE_ON_PREVIEW and a "TecBuilding" icon on every TECH_BUILDING. The in-game radar shows nothing of a place nobody has seen, so without the preview a player
// has to search a 2500 x 2000 map with 200-unit sight (Wasteland Warlords: the nearest dock is 560 units from each start).
//
// Pure: the placements and the kind lookup come in, positions come out. The wnd shell paints them.

export interface PreviewPlacement { object: string; position: readonly number[] }
export interface MarkPos { x: number; y: number }
export interface PreviewMarks { supplies: MarkPos[]; tech: MarkPos[] }

/** EA's marker size on the preview, in creation pixels (`SUPPLY_TECH_SIZE`, MapUtil.h). */
export const PREVIEW_MARK_SIZE = 15;

/**
 * The marker positions of a map. EA's chain is waypoint, then tech building, then supply: a template with both kinds counts once, as tech. `kindsOf` answers the kinds of a template
 * id; an unknown template has none (EA: `getThingTemplate()` null), so it is no marker. File order is kept.
 */
export function previewMarks(objects: readonly PreviewPlacement[], kindsOf: (template: string) => readonly string[] | undefined): PreviewMarks {
  const supplies: MarkPos[] = [];
  const tech: MarkPos[] = [];
  for (const o of objects) {
    const kinds = kindsOf(o.object);
    if (kinds === undefined) continue;
    const at = { x: o.position[0] ?? 0, y: o.position[1] ?? 0 };
    if (kinds.includes('techBuilding')) tech.push(at);
    else if (kinds.includes('supplySourceOnPreview')) supplies.push(at);
  }
  return { supplies, tech };
}
