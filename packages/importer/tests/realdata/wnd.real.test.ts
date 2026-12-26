// The original UI against solar.io's install (Look milestone WP-C, the importer slice): 80 `.wnd` files with 1,667 windows, every role resolves, the images and labels they name, the schemes and
// the fonts. Local only (reads the install READ ONLY).
import { flattenWnd, parseWnd } from '@threat-command/formats';
import { validateUiFonts, validateUiLayout, validateUiSchemes } from '@threat-command/packs';
import { expect, it } from 'vitest';
import { fsDirectory } from '../../src/node';
import { loadText } from '../../src/pipeline/importPacks';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { buildUi } from '../../src/skin/ui/importUi';
import { buildUiFonts } from '../../src/skin/ui/fonts';
import { buildUiSchemes } from '../../src/skin/ui/schemes';
import { buildUiLayout, layoutNeeds, listUiLayouts, readLayouts } from '../../src/skin/ui/wnd';
import { WND_ROLE_MAP } from '../../src/skin/ui/wndRoles';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: the original UI importer', () => {
  it('reads the 80 layouts and 1,667 windows, resolves every role, and takes mainmenu.wnd from PatchWindow.big.bak', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const ctx = { data, session: null, text: await loadText(data.vfs, data.language) };

    // C-3: the stock profile reads the unmodded window archives
    expect(data.vfs.get('window/menus/mainmenu.wnd')?.archive).toBe('PatchWindow.big.bak');

    const ids = await listUiLayouts(ctx);
    expect(ids).toHaveLength(80);
    let windows = 0;
    const names = new Set<string>();
    const rolesSeen = new Set<string>();
    for (const id of ids) {
      const doc = await buildUiLayout(ctx, id);
      expect(doc, id).not.toBeNull();
      const check = validateUiLayout(doc);
      expect(check.ok, `${id}: ${JSON.stringify(check.errors.slice(0, 2))}`).toBe(true);
      windows += doc!.windows.length;
      const roleOfLayout = new Set<string>();
      for (const w of doc!.windows) {
        names.add(w.name.toLowerCase());
        if (w.role !== null) {
          rolesSeen.add(w.name.toLowerCase());
          expect(roleOfLayout.has(w.role), `${id}: two windows are ${w.role}`).toBe(false);
          roleOfLayout.add(w.role);
        }
      }
    }
    expect(windows).toBe(1667);

    // every entry of the role map names a window of the install, and each window with an entry carries its role
    const unresolved = Object.keys(WND_ROLE_MAP).filter((k) => !names.has(k));
    expect(unresolved).toEqual([]);
    expect(rolesSeen.size).toBe(Object.keys(WND_ROLE_MAP).length);

    // C-4: the reader drops no window of the 80 files, whatever the stack does with its parent
    const { files } = await readLayouts(data.vfs, data.language);
    expect([...files.values()].reduce((n, f) => n + flattenWnd(f).length, 0)).toBe(1667);

    // the options menu: the texture-resolution and particle-cap panels sit inside WinAdvancedDisplayOptions (EA's parent stack), as the author drew them
    const options = await buildUiLayout(ctx, 'optionsmenu');
    const byName = (n: string): number => options!.windows.findIndex((w) => w.name.toLowerCase() === `optionsmenu.wnd:${n}`.toLowerCase());
    const advanced = byName('WinAdvancedDisplayOptions');
    expect(advanced).toBeGreaterThan(-1);
    for (const n of ['LowResWin', 'ParticleCapWin']) expect(options!.windows[byName(n)]?.parent, n).toBe(advanced);
    await zh.close();
  });

  it('imports the 217 images, the schemes and the fonts; the images that do not resolve are those no MappedImage defines', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const text = await loadText(data.vfs, data.language);
    const ctx = { data, session: null, text };

    const needs = await layoutNeeds(data.vfs, data.language);
    expect(needs.images).toHaveLength(217);
    const schemes = await buildUiSchemes(ctx);
    expect(validateUiSchemes(schemes).ok).toBe(true);
    // the 14 schemes of ControlBarScheme.ini, the engine's Default scheme and the shell scheme
    expect(schemes.schemes.filter((s) => s.kind === 'controlBar')).toHaveLength(15);
    expect(schemes.schemes.filter((s) => s.kind === 'controlBar' && s.id !== 'Default').map((s) => s.id).sort()).toEqual([
      'America8x6', 'AmericaAirForceGeneral8x6', 'AmericaLaserGeneral8x6', 'AmericaSuperWeaponGeneral8x6', 'China8x6', 'ChinaBossGeneral8x6', 'ChinaInfantryGeneral8x6',
      'ChinaNukeGeneral8x6', 'ChinaTankGeneral8x6', 'GLA8x6', 'GLADemolitionGeneral8x6', 'GLAStealthGeneral8x6', 'GLAToxinGeneral8x6', 'Observer8x6',
    ]);
    expect(schemes.schemes.find((s) => s.id === 'America8x6')).toMatchObject({ side: 'America', creationRes: [800, 600] });
    expect(schemes.schemes.find((s) => s.id === 'America8x6')!.rects.find((r) => r.role === 'money')!.rect).toEqual([360, 438, 79, 19]);

    const fonts = await buildUiFonts(ctx);
    expect(validateUiFonts(fonts).ok).toBe(true);
    expect(fonts.resolutionFontAdjustment).toBe(0.7);
    expect(fonts.unicodeFont).toBe('Arial Unicode MS');
    // every font a window is drawn with has a stack
    const layouts = await Promise.all((await listUiLayouts(ctx)).map((id) => buildUiLayout(ctx, id)));
    const have = new Set(fonts.fonts.map((f) => `${f.face.toLowerCase()}|${f.size}|${f.bold}`));
    for (const l of layouts) for (const w of l!.windows) if (w.font !== null) expect(have.has(`${w.font.face.toLowerCase()}|${w.font.size}|${w.font.bold}`)).toBe(true);

    const ui = await buildUi(data.vfs, data.language, text, { schema: 'gen.skin-unmapped/0', entries: [] } as never);
    expect(ui.problems.missingAtlases).toEqual([]);
    // an image no MappedImage block defines is one EA cannot draw either (gadget defaults, SCBigButton ...): 63 in stock (61 of the layouts and schemes, plus BarButtonGenStarON and OFF of the code-drawn list)
    const { readMappedImages } = await import('../../src/skin/ui/importUi');
    const { defs } = await readMappedImages(data.vfs);
    for (const n of ui.problems.unresolvedImages) expect(defs.has(n.toLowerCase()), n).toBe(false);
    expect(ui.problems.unresolvedImages).toHaveLength(63);
    const resolved = new Set(ui.images.images.map((i) => i.name.toLowerCase()));
    expect(needs.images.filter((n) => resolved.has(n.toLowerCase())).length + needs.images.filter((n) => ui.problems.unresolvedImages.includes(n)).length).toBe(217);
    // labels the CSF table knows are strings now; the rest are literals the windows write as they are
    const keys = new Set(ui.strings.strings.map((s) => s.key));
    expect(needs.labels.filter((l) => keys.has(l.toLowerCase())).length).toBe(349);
    expect(keys.has('gui:skirmish')).toBe(true);
    await zh.close();
  });

  it('the main menu is the Skirmish menu of the plan: Skirmish, Options and Exit buttons exist with roles and labels', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const file = parseWnd(await data.vfs.read('window/menus/mainmenu.wnd'));
    expect(file.layout.init).toBe('W3DMainMenuInit');
    const ctx = { data, session: null, text: await loadText(data.vfs, data.language) };
    const menu = (await buildUiLayout(ctx, 'mainmenu'))!;
    for (const [role, label] of [['menu.skirmish', 'GUI:Skirmish'], ['menu.options', 'GUI:Options'], ['menu.exit', 'GUI:Exit']] as const) {
      const w = menu.windows.find((x) => x.role === role);
      expect(w, role).toBeDefined();
      expect(w!.gadget).toBe('button');
      expect(w!.label?.toLowerCase()).toBe(label.toLowerCase());
    }
    await zh.close();
  });
});
