// Cameo and label lines of the skin leftovers (`zh-skin/unmapped.json`, kinds objects, upgrades and commands):
//
//   objects   ButtonImage, SelectPortrait, UpgradeCameo1..5 (upgrade names)
//   upgrades  ButtonImage
//   commands  ButtonImage, TextLabel, DescriptLabel
//
// They move into `ui/cameos.json` and leave the leftovers, so a line is never counted in two places. Everything else in an
// entry stays; an entry with nothing left is dropped.
import type { SkinUnmappedFileV0, UiCameoKind, UiCameoV0 } from '@threat-command/packs';

type Leftover = SkinUnmappedFileV0['entries'][number];
type Line = Leftover['entries'][number];

const KEY_LINE = /^(ButtonImage|SelectPortrait|UpgradeCameo([1-5])|TextLabel|DescriptLabel)\s+(\S.*)$/i;

const KINDS: Readonly<Record<UiCameoKind, readonly string[]>> = {
  objects: ['buttonimage', 'selectportrait', 'upgradecameo'],
  upgrades: ['buttonimage'],
  commands: ['buttonimage', 'textlabel', 'descriptlabel'],
};

const isCameoKind = (k: string): k is UiCameoKind => k === 'objects' || k === 'upgrades' || k === 'commands';
const NO_VALUE = new Set(['none', 'nosound', '']);

export interface CameoExtraction {
  cameos: UiCameoV0[];
  /** The leftovers without the lines that became cameos. */
  leftovers: SkinUnmappedFileV0;
  /** Lines taken out. */
  moved: number;
}

/** Splits the cameo and label lines out of the leftovers. Pure; the input is not modified. */
export function extractCameos(unmapped: SkinUnmappedFileV0): CameoExtraction {
  const cameos: UiCameoV0[] = [];
  const entries: Leftover[] = [];
  let moved = 0;
  for (const entry of unmapped.entries) {
    if (!isCameoKind(entry.kind)) { entries.push(entry); continue; }
    const allowed = KINDS[entry.kind];
    const cameo: UiCameoV0 = { kind: entry.kind, id: entry.id, buttonImage: null, selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null };
    const upgradeSlots: (string | undefined)[] = [];
    const kept: Line[] = [];
    let took = false;
    for (const line of entry.entries) {
      const m = typeof line === 'string' ? KEY_LINE.exec(line) : null;
      const key = m ? (m[2] !== undefined ? 'upgradecameo' : (m[1] as string).toLowerCase()) : '';
      if (!m || !allowed.includes(key)) { kept.push(line); continue; }
      took = true;
      moved++;
      const value = (m[3] as string).trim();
      if (NO_VALUE.has(value.toLowerCase())) continue;
      if (key === 'buttonimage') cameo.buttonImage = value;
      else if (key === 'selectportrait') cameo.selectPortrait = value;
      else if (key === 'textlabel') cameo.textLabel = value;
      else if (key === 'descriptlabel') cameo.descriptLabel = value;
      else upgradeSlots[Number.parseInt(m[2] as string, 10) - 1] = value;
    }
    // `UpgradeCameoN` names an upgrade (its own button image is drawn on the portrait once owned): a ruleset id in the entry's namespace
    const ns = entry.id.includes('.') ? entry.id.slice(0, entry.id.indexOf('.') + 1) : '';
    cameo.upgradeCameos = upgradeSlots.filter((v): v is string => v !== undefined).map((u) => `${ns}${u}`);
    if (took) cameos.push(cameo);
    if (kept.length > 0) entries.push({ ...entry, entries: kept });
  }
  cameos.sort((a, b) => (a.kind === b.kind ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.kind < b.kind ? -1 : 1));
  return { cameos, leftovers: { ...unmapped, entries }, moved };
}

/** Every image name the cameos draw directly, in first-seen order (upgrade cameos are upgrades, which have cameos of their own). */
export function imageNamesOf(cameos: readonly UiCameoV0[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of cameos) {
    for (const n of [c.buttonImage, c.selectPortrait]) {
      if (n === null || seen.has(n.toLowerCase())) continue;
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out;
}
