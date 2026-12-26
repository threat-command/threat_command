// Skin UI additions of Milestone 6b (plan section 7, WP-D): what the general's promotion panel and the power bars draw that no cameo names.
//
//   - the faction's general medallion (`MedallionRegular`, `MedallionHilite`, `MedallionSelect`) and its side icon (`SideIconImage`, `GeneralImage`): mapped images like the
//     cameos, found in the factions' skin leftovers, so the UI step adds their names to the images it keeps (`images.json`) and the promotion panel looks them up by name;
//   - the rank names (`RankName INI:RankLevelN` of the `Rank N` blocks of GameData): strings, so the panel can show "Private", "Corporal" ...
// The command buttons of the purchase sets and of the power shortcut set already are cameos (kind `commands`); `radiusCursorRadius` is a ruleset value (M6b-D3), the
// cursor art is not imported (the client draws its own targeting cursors and range ring).
import type { SkinUnmappedFileV0 } from '@threat-command/packs';

/** Mapped image names every M6b client draws regardless of the data (none today: the panel's art comes from the factions' medallion lines). */
export const M6B_UI_IMAGES: readonly string[] = [];

const FACTION_IMAGE_KEY = /^(MedallionRegular|MedallionHilite|MedallionSelect|SideIconImage|GeneralImage)\s+(\S+)\s*$/i;
const RANK_BLOCK = /^Rank\s+\d+$/i;

/** The image names the factions' leftovers give the promotion panel, plus `M6B_UI_IMAGES`; sorted, without duplicates. */
export function m6bImageNames(unmapped: SkinUnmappedFileV0): string[] {
  const names = new Set<string>(M6B_UI_IMAGES);
  for (const e of unmapped.entries) {
    if (e.kind !== 'factions') continue;
    for (const line of e.entries) {
      const m = typeof line === 'string' ? FACTION_IMAGE_KEY.exec(line) : null;
      if (m && m[2]!.toLowerCase() !== 'none') names.add(m[2]!);
    }
  }
  return [...names].sort();
}

/** The `RankName` labels of GameData's `Rank N` blocks, in rank order. */
export function m6bRankLabels(unmapped: SkinUnmappedFileV0): string[] {
  const out: { rank: number; label: string }[] = [];
  for (const e of unmapped.entries) {
    if (e.kind !== 'gameData') continue;
    for (const line of e.entries) {
      if (typeof line === 'string' || !RANK_BLOCK.test(line.block)) continue;
      const label = line.entries.map((x) => (typeof x === 'string' ? /^RankName\s+(\S+)\s*$/i.exec(x)?.[1] : undefined)).find((x) => x !== undefined);
      if (label !== undefined) out.push({ rank: Number.parseInt(line.block.split(/\s+/)[1]!, 10), label });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map((r) => r.label);
}
