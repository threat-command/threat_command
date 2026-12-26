// The skin phase's UI step (plan 6.12 step 2, docs/formats/ui.md): mapped images, cameo atlases, cameo bindings and labels.
//
//   zh-skin/ui/images.json        only the images some cameo draws
//   zh-skin/ui/atlas/<id>.png     the atlases those images sit on (one conversion each; the localized copy wins)
//   zh-skin/ui/cameos.json        taken out of the skin leftovers
//   zh-skin/strings/en.json       the CSF strings the command labels name
//
// Pure with respect to the pack writer: it returns the documents and PNG bytes and the caller writes them.
import { decodeDds, decodeTga, encodePng } from '@threat-command/formats';
import type { CsfTable, Deflate, Vfs } from '@threat-command/formats';
import { validateUiCameos, validateUiImages, validateUiStrings, formatIssues } from '@threat-command/packs';
import type { SkinUnmappedFileV0, UiCameosV0, UiImagesV0, UiImageV0, UiMultiplayerV0, UiStringsV0 } from '@threat-command/packs';
import { extractCameos, imageNamesOf } from './cameos';
import { atlasIdOf, imageEntry, parseMappedImages } from './mappedImages';
import type { MappedImageDef } from './mappedImages';
import { M6_IMAGE_NAMES, buildMultiplayer } from './m6';
import { m6bImageNames, m6bRankLabels } from './m6b';
import { CODE_DRAWN_IMAGES, CODE_SET_LABELS, playerTemplateLabels, specialPowerLabels } from './codeDrawn';
import { readUiSchemes, schemeImages } from './schemes';
import { resolveLabels } from './uiStrings';
import { layoutNeeds } from './wnd';

export const UI_IMAGES_PATH = 'ui/images.json';
export const UI_CAMEOS_PATH = 'ui/cameos.json';
export const UI_STRINGS_PATH = 'strings/en.json';
export const uiAtlasPath = (id: string): string => `ui/atlas/${id}.png`;

const MAPPED_IMAGES_DIR = 'data/ini/mappedimages/';

export interface UiStepResult {
  images: UiImagesV0;
  cameos: UiCameosV0;
  strings: UiStringsV0;
  /** `ui/multiplayer.json` (Milestone 6): colours, starting money and setup flags; null when the install has no Multiplayer.ini. */
  multiplayer: UiMultiplayerV0 | null;
  /** PNG bytes by atlas id. */
  atlasPngs: Map<string, Uint8Array>;
  /** The leftovers without the cameo and label lines. */
  leftovers: SkinUnmappedFileV0;
  totals: {
    uiCameos: number; uiCameoLines: number; uiImages: number; uiImagesUnresolved: number; uiAtlases: number; uiAtlasesMissing: number;
    uiStrings: number; uiStringsMissing: number; uiMappedImageDefs: number; uiMappedImageRedefined: number;
  };
  /** Image names no `MappedImage` defines, atlases that could not be read, labels without a string. */
  problems: { unresolvedImages: string[]; missingAtlases: string[]; missingStrings: string[] };
}

/** Where the game loads a texture from: the localized art directory first, then the plain one (Textures.big / TexturesZH.big). */
export function findAtlas(vfs: Vfs, texture: string, language: string): string | null {
  const file = texture.replace(/^.*[\\/]/, '').toLowerCase();
  // the texture loader tries the .tga and then the .dds of the same name
  const names = /\.dds$/.test(file) ? [file] : [file, file.replace(/\.[^.]*$/, '.dds')];
  for (const candidate of names.flatMap((n) => [`data/${language.toLowerCase()}/art/textures/${n}`, `art/textures/${n}`])) {
    if (vfs.get(candidate)) return candidate;
  }
  return null;
}

const dec = new TextDecoder('latin1');

/**
 * The MappedImage INI files in EA's load order: `ImageCollection::load(512)` (GameClient.cpp:280, Image.cpp:250-256) reads `MappedImages\TextureSize_512` (with its
 * subdirectories) and then `MappedImages\HandCreated`, both with INI_LOAD_OVERWRITE, so a hand-created block replaces a size-variant one of the same name. No other
 * directory is read. This decides the control bar art: `InGameUIAmericaBase` is SACommandBar.tga (the whole bar with its frames) in HandCreated and
 * COB2_Background.tga (the backdrop alone) in TextureSize_512.
 */
export function mappedImageFiles(keys: readonly string[]): string[] {
  const sized = `${MAPPED_IMAGES_DIR}texturesize_512/`;
  const hand = `${MAPPED_IMAGES_DIR}handcreated/`;
  const ini = keys.filter((k) => k.endsWith('.ini'));
  return [...ini.filter((k) => k.startsWith(sized)), ...ini.filter((k) => k.startsWith(hand))];
}

/** Reads every MappedImage INI of the install in EA's load order (`mappedImageFiles`; a later definition replaces an earlier one). */
export async function readMappedImages(vfs: Vfs): Promise<{ defs: Map<string, MappedImageDef>; earlier: Map<string, MappedImageDef[]>; total: number; redefined: number }> {
  const defs = new Map<string, MappedImageDef>();
  /** The definitions a later one replaced, oldest first: a replacement whose texture the install lacks falls back to them. */
  const earlier = new Map<string, MappedImageDef[]>();
  let total = 0;
  let redefined = 0;
  for (const key of mappedImageFiles(vfs.list(MAPPED_IMAGES_DIR).map((f) => f.key))) {
    for (const def of parseMappedImages(dec.decode(await vfs.read(key)))) {
      total++;
      const key = def.name.toLowerCase();
      const before = defs.get(key);
      if (before !== undefined) { redefined++; earlier.set(key, [...(earlier.get(key) ?? []), before]); }
      defs.set(key, def);
    }
  }
  return { defs, earlier, total, redefined };
}

/**
 * Runs the UI step. `text` is the CSF table (null when the install has none: labels then stay unresolved). `deflate` is zlib
 * for PNG encoding.
 */
export async function buildUi(vfs: Vfs, language: string, text: CsfTable | null, unmapped: SkinUnmappedFileV0, deflate?: Deflate): Promise<UiStepResult> {
  const { cameos: cameoList, leftovers, moved } = extractCameos(unmapped);
  const { defs, earlier, total, redefined } = await readMappedImages(vfs);

  // images the cameos draw
  // plus the images the original layouts and the control bar and shell schemes draw (Look milestone WP-C)
  const needs = await layoutNeeds(vfs, language);
  const wanted = [...new Map([...imageNamesOf(cameoList), ...M6_IMAGE_NAMES, ...m6bImageNames(unmapped), ...needs.images, ...(needs.fromLayouts ? CODE_DRAWN_IMAGES : []), ...schemeImages(await readUiSchemes(vfs))].map((n) => [n.toLowerCase(), n])).values()];
  const unresolvedImages: string[] = [];
  const chosen = new Map<string, MappedImageDef>();
  for (const name of wanted) {
    const def = defs.get(name.toLowerCase());
    if (def === undefined) { unresolvedImages.push(name); continue; }
    // the last definition whose texture the install has (a size-variant INI can name a file the install lacks)
    const usable = [...(earlier.get(name.toLowerCase()) ?? []), def].reverse().find((d) => findAtlas(vfs, d.texture, language) !== null);
    chosen.set(name.toLowerCase(), usable ?? def);
  }

  // atlases they sit on
  const atlasPngs = new Map<string, Uint8Array>();
  const missingAtlases: string[] = [];
  const atlasOf = new Map<string, string>();
  for (const def of chosen.values()) atlasOf.set(atlasIdOf(def.texture), def.texture);
  for (const [id, texture] of [...atlasOf].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const path = findAtlas(vfs, texture, language);
    if (path === null) { missingAtlases.push(id); continue; }
    try {
      const bytes = await vfs.read(path);
      atlasPngs.set(id, encodePng(path.endsWith('.dds') ? decodeDds(bytes) : decodeTga(bytes), deflate ? { deflate } : undefined));
    } catch {
      missingAtlases.push(id);
    }
  }

  // an image whose atlas is unusable is as good as undefined
  const images: UiImageV0[] = [];
  for (const def of chosen.values()) {
    if (!atlasPngs.has(atlasIdOf(def.texture))) { unresolvedImages.push(def.name); continue; }
    images.push(imageEntry(def));
  }
  images.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0));
  const imagesDoc: UiImagesV0 = { schema: 'gen.ui-images/0', atlases: [...atlasPngs.keys()].sort(), images };

  // a cameo names the image as the MappedImage block spells it, so the client's lookup and the document agree
  const canonical = new Map(images.map((i) => [i.name.toLowerCase(), i.name]));
  const fix = (n: string | null): string | null => (n === null ? null : (canonical.get(n.toLowerCase()) ?? n));
  const cameos: UiCameosV0 = {
    schema: 'gen.ui-cameos/0',
    cameos: cameoList.map((c) => ({ ...c, buttonImage: fix(c.buttonImage), selectPortrait: fix(c.selectPortrait), upgradeCameos: c.upgradeCameos })),
  };

  // labels
  const keys = new Map<string, string>();
  const missingStrings: string[] = [];
  for (const c of cameoList) {
    for (const label of [c.textLabel, c.descriptLabel]) {
      if (label === null) continue;
      const key = label.toLowerCase();
      if (keys.has(key)) continue;
      const value = text?.get(label);
      if (value === undefined) missingStrings.push(label);
      else keys.set(key, value);
    }
  }
  // every label the .wnd layouts name (a label the table lacks is a literal the window writes as it is)
  for (const e of resolveLabels([...needs.labels, ...(needs.fromLayouts ? [...CODE_SET_LABELS, ...(await playerTemplateLabels(vfs))] : [])], text).strings) keys.set(e.key, e.value);
  // the names of the superweapon countdown list (`GUI:<special power template>`)
  for (const e of resolveLabels(await specialPowerLabels(vfs), text).strings) keys.set(e.key, e.value);
  // the rank names the promotion panel shows (Milestone 6b)
  for (const label of m6bRankLabels(unmapped)) {
    const value = text?.get(label);
    if (value === undefined) missingStrings.push(label);
    else keys.set(label.toLowerCase(), value);
  }
  // the tooltips of the skirmish colours (Milestone 6)
  const multiplayer = await buildMultiplayer(vfs);
  for (const label of multiplayer?.tooltips ?? []) {
    const value = text?.get(label);
    if (value === undefined) missingStrings.push(label);
    else keys.set(label.toLowerCase(), value);
  }
  const strings: UiStringsV0 = {
    schema: 'gen.strings/0', language: 'English',
    strings: [...keys].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => ({ key, value })),
  };

  for (const [name, check] of [['ui/images.json', validateUiImages(imagesDoc)], ['ui/cameos.json', validateUiCameos(cameos)], ['strings/en.json', validateUiStrings(strings)]] as const) {
    if (!check.ok) throw new Error(`zh-skin/${name} is invalid:\n${formatIssues(check.errors)}`);
  }
  return {
    images: imagesDoc, cameos, strings, multiplayer: multiplayer?.doc ?? null, atlasPngs, leftovers,
    totals: {
      uiCameos: cameos.cameos.length, uiCameoLines: moved, uiImages: images.length, uiImagesUnresolved: unresolvedImages.length, uiAtlases: atlasPngs.size,
      uiAtlasesMissing: missingAtlases.length, uiStrings: strings.strings.length, uiStringsMissing: missingStrings.length,
      uiMappedImageDefs: total, uiMappedImageRedefined: redefined,
    },
    problems: { unresolvedImages, missingAtlases, missingStrings },
  };
}
