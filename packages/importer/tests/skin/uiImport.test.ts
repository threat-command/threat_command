// The skin UI step (plan 6.12 step 2): MappedImage parsing, cameo extraction from the leftovers, atlas selection (the localized
// path wins) and the documents it writes. Everything is synthetic; no EA data.
import { decodePng } from '@threat-command/formats';
import type { CsfTable, Vfs, VfsFile } from '@threat-command/formats';
import { buildTga } from '@threat-command/formats/testing';
import type { SkinUnmappedFileV0 } from '@threat-command/packs';
import { validateUiCameos, validateUiImages, validateUiStrings } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { extractCameos, imageNamesOf } from '../../src/skin/ui/cameos';
import { buildUi, findAtlas, mappedImageFiles, readMappedImages } from '../../src/skin/ui/importUi';
import { atlasIdOf, imageEntry, parseMappedImages } from '../../src/skin/ui/mappedImages';
import { CODE_SET_LABELS } from '../../src/skin/ui/codeDrawn';
import { WND_HEAD, wnd } from '../ui/wndText';

const INI = `
; ImagePacker output
MappedImage SAPowerPlant
  Texture = SAUserInterface512_001.tga
  TextureWidth = 512
  TextureHeight = 512
  Coords = Left:10 Top:20 Right:130 Bottom:116
  Status = NONE
End

MappedImage SASideways
  Texture = SAUserInterface512_001.tga
  TextureWidth = 512
  TextureHeight = 512
  Coords = Left:0 Top:0 Right:96 Bottom:120 ; a comment after the value
  Status = ROTATED_90_CLOCKWISE
End

MappedImage NoTexture
  Coords = Left:1 Top:1 Right:2 Bottom:2
End
`;

describe('parseMappedImages', () => {
  const defs = parseMappedImages(INI.replace(/\n/g, '\r\n'));

  it('reads the complete blocks and skips the one with no texture', () => {
    expect(defs.map((d) => d.name)).toEqual(['SAPowerPlant', 'SASideways']);
  });

  it('sizes an image as Right - Left by Bottom - Top (EA Image::parseImageCoords), keeping the texture size', () => {
    expect(imageEntry(defs[0]!)).toEqual({ name: 'SAPowerPlant', atlas: 'sauserinterface512_001', rect: [10, 20, 120, 96], rotated: false });
    expect(defs[0]!.textureWidth).toBe(512);
  });

  it('flags ROTATED_90_CLOCKWISE and ignores trailing comments', () => {
    expect(imageEntry(defs[1]!)).toEqual({ name: 'SASideways', atlas: 'sauserinterface512_001', rect: [0, 0, 96, 120], rotated: true });
  });

  it('atlas ids are the lowercase texture stems', () => {
    expect(atlasIdOf('Art\\Textures\\SAUserInterface512_001.TGA')).toBe('sauserinterface512_001');
  });
});

const leftovers = (): SkinUnmappedFileV0 => ({
  schema: 'gen.skin-unmapped/0',
  entries: [
    {
      kind: 'commands', id: 'zh.Command_ConstructAmericaPowerPlant',
      entries: ['TextLabel CONTROLBAR:ConstructAmericaPowerPlant', 'ButtonImage SAPowerPlant', 'ButtonBorderType BUILD', 'DescriptLabel CONTROLBAR:ToolTipUSABuildPowerPlant'],
    },
    {
      kind: 'objects', id: 'zh.AmericaInfantryRanger',
      entries: ['VoiceSelect RangerVoiceSelect', 'SelectPortrait SARanger_L', 'ButtonImage SARanger', 'UpgradeCameo1 Upgrade_AmericaAdvancedTraining', 'UpgradeCameo3 Upgrade_AmericaChemicalSuits', 'Shadow SHADOW_VOLUME',
        { block: 'Draw W3DModelDraw ModuleTag_01', entries: ['ButtonImage NestedMustStay'] }],
    },
    { kind: 'objects', id: 'zh.OnlySounds', entries: ['ButtonImage NONE'] },
    { kind: 'upgrades', id: 'zh.Upgrade_AmericaRadar', entries: ['ButtonImage SAPowerPlant', 'Description X'] },
    { kind: 'weapons', id: 'zh.RangerGun', entries: ['TextLabel NotACommand', 'ButtonImage NotAnObject'] },
  ],
});

describe('extractCameos', () => {
  const r = extractCameos(leftovers());

  it('moves the cameo and label lines into cameos, namespacing upgrade cameos like the entry', () => {
    const ranger = r.cameos.find((c) => c.id === 'zh.AmericaInfantryRanger')!;
    expect(ranger).toEqual({
      kind: 'objects', id: 'zh.AmericaInfantryRanger', buttonImage: 'SARanger', selectPortrait: 'SARanger_L',
      upgradeCameos: ['zh.Upgrade_AmericaAdvancedTraining', 'zh.Upgrade_AmericaChemicalSuits'], textLabel: null, descriptLabel: null,
    });
    const cmd = r.cameos.find((c) => c.kind === 'commands')!;
    expect([cmd.buttonImage, cmd.textLabel, cmd.descriptLabel]).toEqual(['SAPowerPlant', 'CONTROLBAR:ConstructAmericaPowerPlant', 'CONTROLBAR:ToolTipUSABuildPowerPlant']);
    expect(r.moved).toBe(3 + 4 + 1 + 1);
  });

  it('leaves everything else: other lines, nested blocks, other kinds, and drops an entry with nothing left', () => {
    const byId = new Map(r.leftovers.entries.map((e) => [e.id, e.entries]));
    expect(byId.get('zh.Command_ConstructAmericaPowerPlant')).toEqual(['ButtonBorderType BUILD']);
    expect(byId.get('zh.AmericaInfantryRanger')).toEqual(['VoiceSelect RangerVoiceSelect', 'Shadow SHADOW_VOLUME', { block: 'Draw W3DModelDraw ModuleTag_01', entries: ['ButtonImage NestedMustStay'] }]);
    expect(byId.has('zh.OnlySounds')).toBe(false);
    expect(byId.get('zh.RangerGun')).toEqual(['TextLabel NotACommand', 'ButtonImage NotAnObject']);
    expect(byId.get('zh.Upgrade_AmericaRadar')).toEqual(['Description X']);
  });

  it('does not modify its input, and its cameos name the images in first-seen order', () => {
    const input = leftovers();
    extractCameos(input);
    expect(input).toEqual(leftovers());
    expect(imageNamesOf(r.cameos)).toEqual(['SAPowerPlant', 'SARanger', 'SARanger_L']);
  });
});

// ── buildUi over a synthetic install ───────────────────────────────────────────────────────────────────────────────────

/** A 2 x 2 32-bit TGA, top-left origin, every pixel the same BGRA. */
const tga = (b: number, g: number, r: number): Uint8Array => buildTga({ width: 2, height: 2, type: 2, bpp: 32, descriptor: 0x28, pixels: [b, g, r, 255, b, g, r, 255, b, g, r, 255, b, g, r, 255] });

function fakeVfs(files: Record<string, Uint8Array | string>): Vfs {
  const enc = new TextEncoder();
  const bytes = (k: string): Uint8Array => { const v = files[k]!; return typeof v === 'string' ? enc.encode(v) : v; };
  const file = (key: string): VfsFile => ({ key, archive: 'test.big', size: bytes(key).length });
  return {
    archives: ['test.big'],
    get: (p) => (p in files ? file(p) : undefined),
    read: async (p) => bytes(p),
    list: (prefix) => Object.keys(files).filter((k) => k.startsWith(prefix)).sort().map(file),
    shadowedBy: () => [],
  };
}
const csf = (m: Record<string, string>): CsfTable => ({ language: 0, size: Object.keys(m).length, get: (l) => m[l.toLowerCase()] });

describe('buildUi', () => {
  const vfs = fakeVfs({
    'data/ini/mappedimages/texturesize_512/sauserinterface512.ini': INI + '\nMappedImage SARanger_L\n Texture = SAUserInterface512_002.tga\n Coords = Left:1 Top:1 Right:5 Bottom:5\nEnd\n',
    'data/ini/mappedimages/texturesize_512/zlater.ini': 'MappedImage SAPowerPlant\n Texture = SAUserInterface512_001.tga\n Coords = Left:30 Top:40 Right:60 Bottom:90\nEnd\n',
    'art/textures/sauserinterface512_001.tga': tga(255, 0, 0), // blue
    'data/english/art/textures/sauserinterface512_001.tga': tga(0, 0, 255), // red: the localized copy
    // sauserinterface512_002 is nowhere: the image on it cannot be drawn
  });
  const text = csf({ 'controlbar:constructamericapowerplant': 'Power &Plant', 'controlbar:tooltipusabuildpowerplant': 'Builds power.' });

  it('findAtlas prefers the localized directory', () => {
    expect(findAtlas(vfs, 'SAUserInterface512_001.tga', 'English')).toBe('data/english/art/textures/sauserinterface512_001.tga');
    expect(findAtlas(vfs, 'SAUserInterface512_001.tga', 'German')).toBe('art/textures/sauserinterface512_001.tga');
    expect(findAtlas(vfs, 'nothing.tga', 'English')).toBeNull();
  });

  it('writes only the images the cameos draw, with the last definition winning, and reports what could not be drawn', async () => {
    const r = await buildUi(vfs, 'English', text, leftovers());
    expect(r.images.images).toEqual([{ name: 'SAPowerPlant', atlas: 'sauserinterface512_001', rect: [30, 40, 30, 50], rotated: false }]);
    expect(r.images.atlases).toEqual(['sauserinterface512_001']);
    // the veterancy chevrons (Milestone 6) are always asked for; this world defines none
    expect(r.problems.unresolvedImages.sort()).toEqual(['SARanger', 'SARanger_L', 'SCVeter1', 'SCVeter2', 'SCVeter3']);
    expect(r.problems.missingAtlases).toEqual(['sauserinterface512_002']);
    expect(r.totals).toMatchObject({ uiImages: 1, uiImagesUnresolved: 5, uiAtlases: 1, uiAtlasesMissing: 1, uiMappedImageDefs: 4, uiMappedImageRedefined: 1 });
  });

  it('converts the localized atlas (red), not the plain one (blue)', async () => {
    const r = await buildUi(vfs, 'English', text, leftovers());
    const png = decodePng(r.atlasPngs.get("sauserinterface512_001")!);
    const img = await png;
    expect([img.width, img.height]).toEqual([2, 2]);
    expect([...(img.data as Uint8Array).slice(0, 3)]).toEqual([255, 0, 0]);
  });

  it('resolves labels case-insensitively and reports the missing ones; every document validates', async () => {
    const r = await buildUi(vfs, 'English', text, leftovers());
    expect(r.strings.strings).toEqual([
      { key: 'controlbar:constructamericapowerplant', value: 'Power &Plant' },
      { key: 'controlbar:tooltipusabuildpowerplant', value: 'Builds power.' },
    ]);
    expect(r.problems.missingStrings).toEqual([]);
    expect(validateUiImages(r.images).ok && validateUiCameos(r.cameos).ok && validateUiStrings(r.strings).ok).toBe(true);
    const noText = await buildUi(vfs, 'English', null, leftovers());
    expect(noText.problems.missingStrings).toHaveLength(2);
  });

  it('loads MappedImages\\TextureSize_512 and then MappedImages\\HandCreated over it, as EA does (Image.cpp:250-256): the control bar is the hand-created SACommandBar', async () => {
    // the stock pair: InGameUIAmericaBase is SACommandBar.tga (the whole bar with its frames) in HandCreated and COB2_Background.tga (the backdrop alone) in TextureSize_512;
    // the VFS lists "handcreated" before "texturesize_512", the opposite of EA's order
    const bar = fakeVfs({
      'data/ini/mappedimages/handcreated/handcreatedmappedimages.ini': 'MappedImage InGameUIAmericaBase\n Texture = SACommandBar.tga\n TextureWidth = 1024\n TextureHeight = 256\n Coords = Left:0 Top:64 Right:799 Bottom:255\nEnd\n',
      'data/ini/mappedimages/texturesize_512/handcreatedmappedimages.ini': 'MappedImage InGameUIAmericaBase\n Texture = COB2_Background.tga\n TextureWidth = 1024\n TextureHeight = 256\n Coords = Left:0 Top:123 Right:799 Bottom:255\nEnd\n',
      'data/ini/mappedimages/notloaded/other.ini': 'MappedImage Elsewhere\n Texture = X.tga\n Coords = Left:0 Top:0 Right:1 Bottom:1\nEnd\n',
    });
    expect(mappedImageFiles(bar.list('data/ini/mappedimages/').map((f) => f.key))).toEqual([
      'data/ini/mappedimages/texturesize_512/handcreatedmappedimages.ini', 'data/ini/mappedimages/handcreated/handcreatedmappedimages.ini',
    ]);
    const { defs } = await readMappedImages(bar);
    expect(defs.get('ingameuiamericabase')?.texture).toBe('SACommandBar.tga');
    expect(imageEntry(defs.get('ingameuiamericabase')!).rect).toEqual([0, 64, 799, 191]);
    expect(defs.has('elsewhere')).toBe(false);
  });

  it('asks the CSF for the quit menu\'s Exit and Restart questions, which code puts in its message box (QuitMenu.cpp:516, :547-549)', () => {
    for (const k of ['GUI:QuitPopupTitle', 'GUI:QuitPopupMessage', 'GUI:RestartConfirmationTitle', 'GUI:RestartConfirmation']) expect(CODE_SET_LABELS).toContain(k);
  });

  it('removes the cameo lines from the leftovers it returns', async () => {
    const r = await buildUi(vfs, 'English', text, leftovers());
    expect(JSON.stringify(r.leftovers)).not.toContain('SAPowerPlant');
    expect(JSON.stringify(r.leftovers)).toContain('NestedMustStay');
  });
});

describe('buildUi: the map preview markers', () => {
  // the skirmish preview draws a "Cash" icon on supplies and a "TecBuilding" icon on tech buildings from code (W3DDrawMapPreview), so a layout-importing build must keep them
  const markers = fakeVfs({
    'data/ini/mappedimages/texturesize_512/scsmshelluserinterface512.ini':
      'MappedImage Cash\n Texture = SCSmShellUserInterface512_001.tga\n TextureWidth = 512\n TextureHeight = 512\n Coords = Left:437 Top:301 Right:467 Bottom:331\nEnd\n'
      + 'MappedImage TecBuilding\n Texture = SCSmShellUserInterface512_001.tga\n TextureWidth = 512\n TextureHeight = 512\n Coords = Left:481 Top:173 Right:511 Bottom:203\nEnd\n'
      + 'MappedImage NotDrawnByAnything\n Texture = SCSmShellUserInterface512_001.tga\n Coords = Left:0 Top:0 Right:4 Bottom:4\nEnd\n',
    'art/textures/scsmshelluserinterface512_001.tga': tga(1, 2, 3),
    'window/menus/skirmishgameoptionsmenu.wnd': WND_HEAD + wnd({ name: 'SkirmishGameOptionsMenu.wnd:Parent', type: 'USER', rect: [0, 0, 800, 600] }),
  });

  it('asks for Cash and TecBuilding when the install has layouts, and for nothing else it does not draw', async () => {
    const r = await buildUi(markers, 'English', null, { schema: 'gen.skin-unmapped/0', entries: [] });
    const byName = new Map(r.images.images.map((i) => [i.name, i.rect]));
    expect(byName.get('Cash')).toEqual([437, 301, 30, 30]);
    expect(byName.get('TecBuilding')).toEqual([481, 173, 30, 30]);
    expect(byName.has('NotDrawnByAnything')).toBe(false);
  });
});
