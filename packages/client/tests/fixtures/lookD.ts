// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: fixtures for WP-D's client tests. Add-only:
// nobody else edits this file. Synthetic: hand-written layouts that use the importer's role names at made-up rectangles (no Zero Hour data), a resolver with a small image table,
// and a synthetic atlas page whose pixels encode their own coordinates.
import type { UiDrawDataV0, UiDrawStatesV0, UiGadgetV0, UiLayoutV0, UiRgbaV0, UiSchemesV0, UiWindowV0 } from '@threat-command/packs';
import type { ImageRef, PixelImage } from '../../src/ui/atlas';
import type { CameoBook } from '../../src/ui/cameoBook';
import { uiLayout, uiSchemes, uiFonts } from '../../../packs/tests/lookSamples';

/** A small control-bar layout (root panel, a command button with draw data, a radar, a slider, a list) at 800 x 600 (phase 0's sample). */
export const syntheticControlBar = uiLayout;
export const syntheticSchemes = uiSchemes;
export const syntheticFonts = uiFonts;

// ---- window builders ----

export const slots = (images: (string | null)[] = [], color: UiRgbaV0 | null = null, border: UiRgbaV0 | null = null): UiDrawDataV0[] =>
  Array.from({ length: 9 }, (_, i) => ({ image: images[i] ?? null, color: i === 0 ? color : null, border: i === 0 ? border : null }));
export const draws = (enabled: (string | null)[] = [], hilite: (string | null)[] = [], disabled: (string | null)[] = []): UiDrawStatesV0 => ({ enabled: slots(enabled), hilite: slots(hilite), disabled: slots(disabled) });

export interface WinOpts { parent?: number | null; status?: string[]; label?: string | null; draw?: UiDrawStatesV0; data?: UiWindowV0['data']; font?: UiWindowV0['font']; tooltip?: string | null }
export function win(name: string, role: string | null, gadget: UiGadgetV0, rect: [number, number, number, number], o: WinOpts = {}): UiWindowV0 {
  return {
    name, parent: o.parent ?? null, role, gadget, mouseTrack: gadget !== 'user' && gadget !== 'text', status: o.status ?? ['enabled'], rect, label: o.label ?? null, tooltip: o.tooltip ?? null,
    tooltipDelayMs: null, font: o.font ?? { face: 'Arial', size: 10, bold: false },
    textColors: { enabled: { color: [255, 255, 255, 255], border: [0, 0, 0, 255] }, disabled: { color: [128, 128, 128, 255], border: [0, 0, 0, 255] }, hilite: { color: [200, 255, 0, 255], border: [0, 0, 0, 255] } },
    draw: o.draw ?? draws(), data: o.data ?? null, headerTemplate: null,
  };
}

/** A control bar with every role P12 checks and the full command, queue and upgrade series, at made-up rectangles inside the bottom 190 pixels. */
export function fullControlBar(): UiLayoutV0 {
  const w: UiWindowV0[] = [win('CB.wnd:Parent', 'controlBar', 'user', [0, 410, 800, 190], { status: ['enabled', 'seeThru'] })];
  w.push(win('CB.wnd:Back', 'backgroundMarker', 'user', [4, 596, 4, 4], { parent: 0, status: ['enabled', 'noInput'] }));
  w.push(win('CB.wnd:Commands', 'commandWindow', 'user', [200, 490, 410, 104], { parent: 0, status: ['enabled', 'seeThru'] }));
  for (let i = 0; i < 14; i++) {
    const col = Math.floor(i / 2);
    const row = i % 2;
    w.push(win(`CB.wnd:Cmd${String(i + 1).padStart(2, '0')}`, `commandButton[${i}]`, 'button', [210 + col * 56, 494 + row * 50, 50, 44], { parent: 2, status: ['enabled', 'image', 'onMouseDown'] }));
  }
  w.push(win('CB.wnd:Radar', 'radar', 'user', [8, 444, 166, 150], { parent: 0 }));
  w.push(win('CB.wnd:Money', 'money', 'text', [360, 438, 80, 18], { parent: 0, label: 'GUI:$$$' }));
  w.push(win('CB.wnd:Power', 'power', 'user', [260, 472, 280, 6], { parent: 0 }));
  w.push(win('CB.wnd:Exp', 'generalPoints', 'user', [770, 504, 12, 86], { parent: 0 }));
  w.push(win('CB.wnd:General', 'generalButton', 'button', [736, 433, 56, 40], { parent: 0, status: ['enabled', 'image'] }));
  const hud = w.length;
  w.push(win('CB.wnd:RightHud', 'rightHud', 'user', [620, 484, 140, 108], { parent: 0 }));
  const queueWin = w.length;
  w.push(win('CB.wnd:Queue', 'productionQueue', 'user', [620, 484, 140, 108], { parent: hud, status: ['enabled', 'seeThru'] }));
  for (let i = 0; i < 9; i++) w.push(win(`CB.wnd:Queue${String(i + 1).padStart(2, '0')}`, `queueButton[${i}]`, 'button', [622 + (i % 3) * 46, 486 + Math.floor(i / 3) * 35, 44, 33], { parent: queueWin, status: ['enabled', 'image'] }));
  const sel = w.length;
  w.push(win('CB.wnd:Selected', 'portrait', 'user', [620, 484, 140, 108], { parent: hud }));
  w.push(win('CB.wnd:Cameo', 'cameoWindow', 'user', [622, 486, 90, 68], { parent: sel }));
  for (let i = 0; i < 5; i++) w.push(win(`CB.wnd:Upgrade${i + 1}`, `upgradeCameo[${i}]`, 'user', [716, 486 + i * 20, 44, 18], { parent: sel, status: ['enabled', 'image'] }));
  w.push(win('CB.wnd:Options', 'optionsButton', 'button', [190, 496, 30, 22], { parent: 0, status: ['enabled', 'image'] }));
  return { schema: 'gen.ui-layout/0', id: 'controlbar', creationRes: [800, 600], windows: w };
}

const STD = draws(['Btn-L', null, null, null, null, 'Btn-M', 'Btn-R'], ['Btn-HL', 'Btn-PL', null, 'Btn-PM', 'Btn-PR', 'Btn-HM', 'Btn-HR'], ['Btn-DL', null, null, null, null, 'Btn-DM', 'Btn-DR']);

/** A main menu with both panels: the top one and Solo Play's. */
export function mainMenu(): UiLayoutV0 {
  const w: UiWindowV0[] = [win('MM.wnd:Parent', 'menu.main', 'user', [0, 0, 800, 600], { status: ['enabled', 'image'], draw: draws(['Backdrop']) })];
  const button = (name: string, role: string, y: number, parent: number): UiWindowV0 => win(`MM.wnd:${name}`, role, 'button', [540, y, 208, 36], { parent, status: ['enabled', 'image'], label: `GUI:${name}`, draw: STD, font: { face: 'Generals', size: 15, bold: false } });
  w.push(win('MM.wnd:Panel', null, 'user', [532, 108, 224, 244], { parent: 0 }));
  for (const [i, [name, role]] of ([['SinglePlayer', 'menu.single'], ['Multiplayer', 'menu.multiplayer'], ['Replay', 'menu.replayBrowse'], ['Options', 'menu.options'], ['Credits', 'menu.credits'], ['Exit', 'menu.exit']] as const).entries()) w.push(button(name, role, 116 + i * 40, 1));
  const single = w.length;
  w.push(win('MM.wnd:SinglePanel', null, 'user', [532, 108, 224, 284], { parent: 0 }));
  for (const [i, [name, role]] of ([['USA', 'menu.campaign.usa'], ['GLA', 'menu.campaign.gla'], ['China', 'menu.campaign.china'], ['Challenge', 'menu.campaign.challenge'], ['Skirmish', 'menu.skirmish'], ['Custom', 'menu.customMission'], ['Back', 'menu.single.back']] as const).entries()) w.push(button(name, role, 116 + i * 40, single));
  return { schema: 'gen.ui-layout/0', id: 'mainmenu', creationRes: [800, 600], windows: w };
}

// ---- images ----

/** An atlas page of 64 x 32 whose every pixel encodes its coordinates (r = x, g = y), so a crop shows which rectangle it came from. */
export function codedAtlas(width = 64, height = 32): PixelImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4; data[o] = x; data[o + 1] = y; data[o + 2] = 77; data[o + 3] = 255; }
  return { width, height, data };
}

export const IMAGE_TABLE: Readonly<Record<string, ImageRef>> = {
  sacommandcenter: { atlas: 'page0', rect: [10, 4, 12, 8], rotated: false },
  btn: { atlas: 'page0', rect: [0, 0, 4, 4], rotated: false },
  turned: { atlas: 'page0', rect: [40, 2, 6, 3], rotated: true },
};

/** The `CameoBook.image` lookup over `IMAGE_TABLE` (case-insensitive, as the book is). */
export const resolver = { image: (name: string | null | undefined): ImageRef | null => (name == null ? null : IMAGE_TABLE[name.toLowerCase()] ?? null) } as Pick<CameoBook, 'image'>;

/** Schemes for three sides and the engine's Default one, at made-up corners. */
export function schemes(): UiSchemesV0 {
  const s = (id: string, side: string | null, res: [number, number], part: string): UiSchemesV0['schemes'][number] => ({
    id, kind: 'controlBar', side, creationRes: res, images: [{ role: 'rightHud', image: `${part}Logo` }, { role: 'genArrow', image: `${part}Arrow` }],
    colors: [{ role: 'buttonBorderBuild', rgba: [67, 108, 190, 255] }, { role: 'buttonBorderAction', rgba: [1, 175, 2, 255] }, { role: 'buttonBorderUpgrade', rgba: [208, 108, 0, 255] }, { role: 'buttonBorderSystem', rgba: [207, 195, 2, 255] }, { role: 'buildUpClock', rgba: [0, 0, 0, 160] }],
    buttons: [{ button: 'options', enabled: `${part}Options`, highlighted: `${part}OptionsH`, pushed: `${part}OptionsP`, disabled: null }],
    rects: [{ role: 'money', rect: [362, 440, 78, 18] }, { role: 'options', rect: [184, 490, 36, 24] }],
    parts: [{ image: `${part}Top`, position: [0, 400], size: [800, 20], layer: 1 }, { image: `${part}Base`, position: [0, 408], size: [800, 191], layer: 4 }, { image: `${part}Under`, position: [0, 500], size: [800, 99], layer: 5 }, { image: `${part}Glass`, position: [10, 450], size: [60, 60], layer: 0 }],
  });
  return { schema: 'gen.ui-schemes/0', schemes: [s('America8x6', 'America', [800, 600], 'SA'), s('AmericaSmall', 'America', [640, 480], 'SAs'), s('China8x6', 'China', [800, 600], 'SN'), s('GLA8x6', 'GLA', [800, 600], 'SU'), s('Default', 'Default', [800, 600], 'XX')] };
}
