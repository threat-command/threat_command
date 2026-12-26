// Milestone 5 WP-D acceptance 2 on the stock install: the skin UI documents (`zh-skin/ui/*`, `zh-skin/strings/en.json`)
// validate, every command button reachable from the USA and China resolves to an image (the count comes from the data), and no
// cameo or label line is counted twice (it left `unmapped.json`). Local only; reads the install READ ONLY.
import { decodePng } from '@threat-command/formats';
import { validateRulesFile, validateSkinUnmapped, validateUiCameos, validateUiImages, validateUiStrings } from '@threat-command/packs';
import type { CommandSetEntryV0, CommandEntryV0, ObjectEntryV0, SkinUnmappedFileV0, UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import type { ImportResult } from '../../src/pipeline/importPacks';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: skin UI (cameos, atlases, labels)', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let result: ImportResult;
  const json = new Map<string, unknown>();
  const png = new Map<string, Uint8Array>();
  const dec = new TextDecoder();

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const data = await openGameData(zh, base, { profile: 'stock' });
    result = await importPacks(data, {
      profile: 'stock', deflate: zlibDeflate, rules: {}, only: 'rules',
      writer: {
        async write(path, bytes) {
          if (path.endsWith('.png')) png.set(path, bytes);
          else if (/^(zh-rules\/rules\/(objects|commands|commandSets)|zh-skin\/(ui\/|strings\/|unmapped))/.test(path)) json.set(path, JSON.parse(dec.decode(bytes)));
        },
      },
    });
  }, 600_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const images = (): UiImagesV0 => json.get('zh-skin/ui/images.json') as UiImagesV0;
  const cameos = (): UiCameosV0 => json.get('zh-skin/ui/cameos.json') as UiCameosV0;
  const strings = (): UiStringsV0 => json.get('zh-skin/strings/en.json') as UiStringsV0;
  const rules = <T>(kind: string): T[] => (json.get(`zh-rules/rules/${kind}.json`) as { entries: T[] }).entries;

  it('GEN-D-U1: the three documents validate, with the counts of the install', () => {
    expect(validateUiImages(images())).toMatchObject({ ok: true });
    expect(validateUiCameos(cameos())).toMatchObject({ ok: true });
    expect(validateUiStrings(strings())).toMatchObject({ ok: true });
    // Look WP-C adds the images (244 more on 27 more atlases) and labels the 80 .wnd layouts and the control bar schemes name (61 of their image names have no MappedImage block in the install).
    // 747 + 2: the skirmish map preview's Cash and TecBuilding markers (codeDrawn.ts, b8acbf7c)
    // Milestone 6b adds the factions' medallion and side images (53 images on 4 more atlases) and the five rank names (5 strings) to the 416 images, 16 atlases and 636 strings of M6
    expect(images().atlases).toHaveLength(60);
    expect(images().images).toHaveLength(749);
    expect(cameos().cameos).toHaveLength(1638);
    // 1030 + 14: the superweapon countdown list's `GUI:<SpecialPower>` labels the CSF carries (look integration, InGameUI.cpp:3647)
    // + 4: the quit menu's Exit and Restart questions (QuitMenu.cpp:516, :547-549)
    expect(strings().strings).toHaveLength(1048);
    expect(result.ui?.totals).toMatchObject({ uiImages: 749, uiImagesUnresolved: 63, uiAtlases: 60, uiAtlasesMissing: 0, uiStringsMissing: 7 });
    expect(validateRulesFile(json.get('zh-rules/rules/objects.json'))).toMatchObject({ ok: true });
  });

  it('GEN-D-U2: an atlas is a 512 x 512 PNG and a rectangle read from the raw INI is where the importer says (SACDozer_L: Left:123 Top:393 Right:243 Bottom:489)', async () => {
    const dozer = images().images.find((i) => i.name === 'SACDozer_L')!;
    expect(dozer).toEqual({ name: 'SACDozer_L', atlas: 'sauserinterface512_001', rect: [123, 393, 120, 96], rotated: false });
    const atlas = await decodePng(png.get('zh-skin/ui/atlas/sauserinterface512_001.png')!);
    expect([atlas.width, atlas.height]).toEqual([512, 512]);
    for (const a of images().atlases) expect(png.has(`zh-skin/ui/atlas/${a}.png`), a).toBe(true);
  });

  it('GEN-D-U3: every command button in a command set of a USA or China object resolves to an image, except the two the INI gives no ButtonImage', () => {
    const objects = rules<ObjectEntryV0>('objects').filter((o) => (o.faction === 'usa' || o.faction === 'china') && o.commandSet !== null);
    const sets = new Map(rules<CommandSetEntryV0>('commandSets').map((s) => [s.id, s]));
    const commands = new Set(rules<CommandEntryV0>('commands').map((c) => c.id));
    const reachable = new Set<string>();
    for (const o of objects) for (const slot of sets.get(o.commandSet as string)!.slots) reachable.add(slot.command);
    expect(reachable.size).toBe(412);
    const known = new Set(images().images.map((i) => i.name.toLowerCase()));
    const cameo = new Map(cameos().cameos.filter((c) => c.kind === 'commands').map((c) => [c.id, c]));
    const unresolved = [...reachable].filter((id) => {
      expect(commands.has(id), id).toBe(true);
      const image = cameo.get(id)?.buttonImage;
      return image === null || image === undefined || !known.has(image.toLowerCase());
    }).sort();
    expect(unresolved).toEqual(['zh.Command_ConstructAmericaInfantryBiohazardTech', 'zh.Command_HiddenConstructAmericaJetAircraftCarrierRaptor']);
  });

  it('GEN-D-U4: no cameo or label line is left in unmapped.json, and nothing else was lost from it', () => {
    const unmapped = json.get('zh-skin/unmapped.json') as SkinUnmappedFileV0;
    expect(validateSkinUnmapped(unmapped)).toMatchObject({ ok: true });
    const taken = /^(ButtonImage|SelectPortrait|UpgradeCameo[1-5]|TextLabel|DescriptLabel)\s/i;
    for (const e of unmapped.entries) {
      if (e.kind !== 'objects' && e.kind !== 'upgrades' && e.kind !== 'commands') continue;
      for (const line of e.entries) {
        if (typeof line !== 'string') continue;
        const allowedHere = e.kind === 'upgrades' ? /^ButtonImage\s/i : e.kind === 'commands' ? /^(ButtonImage|TextLabel|DescriptLabel)\s/i : taken;
        expect(allowedHere.test(line) && !/\sNONE$/i.test(line), `${e.id}: ${line}`).toBe(false);
      }
    }
    expect(result.ui?.totals.uiCameoLines).toBe(4660);
  });
});
