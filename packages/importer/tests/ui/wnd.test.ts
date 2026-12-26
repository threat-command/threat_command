// The `.wnd` to gen.ui-layout/0 mapping, the role map, the control bar schemes and the fonts, on synthetic text (no EA data).
import { parseWnd } from '@threat-command/formats';
import { validateUiFonts, validateUiLayout, validateUiSchemes } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { cssStackOf, parseLanguageIni } from '../../src/skin/ui/fonts';
import { parseControlBarSchemes, parseShellMenuSchemes, schemeImages } from '../../src/skin/ui/schemes';
import { effectiveFont, layoutIdOf, layoutOfFile, parseHeaderTemplates } from '../../src/skin/ui/wnd';
import { WND_ROLE_MAP, roleOfWindow } from '../../src/skin/ui/wndRoles';
import { WND_HEAD, wnd } from './wndText';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const templates = new Map(parseHeaderTemplates('HeaderTemplate Title\n  Font = "Generals"\n  Point = 20\n  Bold = No\nEnd\nHeaderTemplate Small\n  Font = "Arial"\n  Point = 10\n  Bold = Yes\nEnd\n').map((t) => [t.name.toLowerCase(), t]));

describe('layoutOfFile', () => {
  const file = parseWnd(enc(
    WND_HEAD
    + wnd({ name: 'ControlBar.wnd:ControlBarParent', type: 'USER', rect: [0, 0, 800, 600], tail: `CHILD\n${wnd({ name: 'ControlBar.wnd:ButtonCommand01', type: 'PUSHBUTTON', style: 'PUSHBUTTON+MOUSETRACK', rect: [10, 20, 60, 70], text: 'GUI:Back', tooltip: 'TOOLTIP:Back', tooltipDelay: 300, image: 'BtnImg', header: 'Title' })}${wnd({ name: 'ControlBar.wnd:', type: 'USER', style: 'MOUSETRACK', rect: [1, 2, 3, 4], status: 'ENABLED+HIDDEN+WRAP_CENTERED' })}ENDALLCHILDREN\nEND` })
    + wnd({ name: 'ControlBar.wnd:', type: 'STATICTEXT', rect: [5, 5, 15, 25], extra: '  STATICTEXTDATA = CENTERED: 1;\n' }),
  ));
  const layout = layoutOfFile('controlbar', file, templates);

  it('is a document its own schema accepts, with parents before children and unique names', () => {
    expect(validateUiLayout(layout).ok).toBe(true);
    expect(layout.windows.map((w) => w.parent)).toEqual([null, 0, 0, null]);
    expect(new Set(layout.windows.map((w) => w.name.toLowerCase())).size).toBe(4);
  });

  it('turns the corners into x, y, width, height and carries the creation resolution', () => {
    expect(layout.creationRes).toEqual([800, 600]);
    expect(layout.windows[1]!.rect).toEqual([10, 20, 50, 50]);
  });

  it('names the engine role, the gadget and the mouse-track flag; MOUSETRACK alone is a track window', () => {
    const button = layout.windows[1]!;
    expect(button.role).toBe('commandButton[0]');
    expect(button.gadget).toBe('button');
    expect(button.mouseTrack).toBe(true);
    expect(layout.windows[2]!.gadget).toBe('track');
    expect(layout.windows[0]!.gadget).toBe('user');
    expect(layout.windows[0]!.role).toBe('controlBar');
    expect(layout.windows[3]!.gadget).toBe('text');
    expect(layout.windows[3]!.data).toEqual({ kind: 'text', centered: true });
  });

  it('gives a window with no name after the colon a numbered one, so names stay unique', () => {
    expect(layout.windows[2]!.name).toBe('ControlBar.wnd:#2');
    expect(layout.windows[3]!.name).toBe('ControlBar.wnd:#3');
  });

  it('writes status flags in camel case, strings keys as the file names them, and -1 delay as none', () => {
    expect(layout.windows[2]!.status).toEqual(['enabled', 'hidden', 'wrapCentered']);
    expect(layout.windows[1]!.label).toBe('GUI:Back');
    expect(layout.windows[1]!.tooltip).toBe('TOOLTIP:Back');
    expect(layout.windows[1]!.tooltipDelayMs).toBe(300);
    expect(layout.windows[0]!.tooltipDelayMs).toBeNull();
    expect(layout.windows[0]!.label).toBeNull();
  });

  it('keeps the nine draw slots per state with image names and colours', () => {
    const w = layout.windows[1]!;
    expect(w.draw.enabled).toHaveLength(9);
    expect(w.draw.enabled[0]).toEqual({ image: 'BtnImg', color: [10, 20, 30, 255], border: [1, 2, 3, 4] });
    expect(w.draw.enabled[1]!.image).toBeNull();
    expect(w.textColors!.hilite).toEqual({ color: [17, 18, 19, 20], border: [21, 22, 23, 24] });
  });

  it('draws with the header template\'s font when the window names one, else with its own FONT line', () => {
    expect(layout.windows[1]!.font).toEqual({ face: 'Generals', size: 20, bold: false });
    expect(layout.windows[0]!.font).toEqual({ face: 'Arial', size: 12, bold: true });
    expect(layout.windows[1]!.headerTemplate).toBe('Title');
    const w = file.windows[0]!;
    expect(effectiveFont({ ...w, headerTemplate: 'NoSuchTemplate' }, templates)).toEqual({ face: 'Arial', size: 12, bold: true });
  });
});

describe('layoutIdOf', () => {
  it('is the lower-case file stem', () => {
    expect(layoutIdOf('window/menus/MainMenu.wnd')).toBe('mainmenu');
    expect(layoutIdOf('window/ControlBar.wnd')).toBe('controlbar');
  });
});

describe('WND_ROLE_MAP', () => {
  it('has lower-case keys, never maps two windows to one role within a file, and names the control bar grid', () => {
    const perFile = new Map<string, Set<string>>();
    for (const [name, role] of Object.entries(WND_ROLE_MAP)) {
      expect(name).toBe(name.toLowerCase());
      const file = name.split(':')[0] as string;
      const roles = perFile.get(file) ?? new Set<string>();
      expect(roles.has(role), `${file} has two windows for ${role}`).toBe(false);
      roles.add(role);
      perFile.set(file, roles);
    }
    for (let i = 0; i < 14; i++) expect(roleOfWindow(`ControlBar.wnd:ButtonCommand${String(i + 1).padStart(2, '0')}`)).toBe(`commandButton[${i}]`);
    for (let i = 0; i < 9; i++) expect(roleOfWindow(`ControlBar.wnd:ButtonQueue0${i + 1}`)).toBe(`queueButton[${i}]`);
    for (let i = 0; i < 5; i++) expect(roleOfWindow(`ControlBar.wnd:UnitUpgrade${i + 1}`)).toBe(`upgradeCameo[${i}]`);
    expect(roleOfWindow('ControlBar.wnd:LeftHUD')).toBe('radar');
    expect(roleOfWindow('SkirmishGameOptionsMenu.wnd:ComboBoxPlayerTemplate3')).toBe('setup.slot.side[3]');
    expect(roleOfWindow('Nothing.wnd:Here')).toBeNull();
  });
});

const SCHEME = `
ControlBarScheme Test8x6
  ScreenCreationRes X:800 Y:600
  Side America
  QueueButtonImage QImg
  CommandBarBorderColor R:0 G:21 B:126 A:255   ;blue
  OptionsButtonEnable OptE
  OptionsButtonHightlited OptH
  OptionsButtonPushed OptP
  OptionsButtonDisabled OptD
  OptionsUL X:184 Y:490
  OptionsLR X:220 Y:514
  ImagePart
    Position X:0 Y:408
    Size X:800 Y:191
    ImageName Base
    Layer 4 ;; comment
  End
End
ControlBarScheme Other8x6
  ScreenCreationRes X:1024 Y:768
  Side GLA
End
`;

describe('the control bar and shell schemes', () => {
  it('reads images, colours, the four button states, corner rectangles and image parts', () => {
    const [a, b] = parseControlBarSchemes(SCHEME);
    expect(a!.id).toBe('Other8x6');
    expect(b!.id).toBe('Test8x6');
    expect(b).toMatchObject({ kind: 'controlBar', side: 'America', creationRes: [800, 600] });
    expect(b!.images).toEqual([{ role: 'queueButton', image: 'QImg' }]);
    expect(b!.colors).toEqual([{ role: 'commandBarBorder', rgba: [0, 21, 126, 255] }]);
    expect(b!.buttons).toEqual([{ button: 'options', enabled: 'OptE', highlighted: 'OptH', pushed: 'OptP', disabled: 'OptD' }]);
    expect(b!.rects).toEqual([{ role: 'options', rect: [184, 490, 36, 24] }]);
    expect(b!.parts).toEqual([{ image: 'Base', position: [0, 408], size: [800, 191], layer: 4 }]);
    expect(validateUiSchemes({ schema: 'gen.ui-schemes/0', schemes: [a, b] }).ok).toBe(true);
    expect(schemeImages({ schema: 'gen.ui-schemes/0', schemes: [b!] }).sort()).toEqual(['Base', 'OptD', 'OptE', 'OptH', 'OptP', 'QImg']);
  });

  it('refuses a key it does not know', () => {
    expect(() => parseControlBarSchemes('ControlBarScheme X\n  Sparkle 1\nEnd\n')).toThrow(/unknown key "Sparkle"/);
  });

  it('reads the (empty) stock shell scheme and one with an image part', () => {
    expect(parseShellMenuSchemes(';; ShellMenuScheme.ini\n\nShellMenuScheme MainMenu\n\n\nEND')).toMatchObject([{ id: 'MainMenu', kind: 'shellMenu', parts: [] }]);
    const s = parseShellMenuSchemes('ShellMenuScheme S\n ImagePart\n  Position X:1 Y:2\n  Size X:3 Y:4\n  ImageName Pic\n End\nEnd\n');
    expect(s[0]!.parts).toEqual([{ image: 'Pic', position: [1, 2], size: [3, 4], layer: 0 }]);
  });
});

describe('fonts', () => {
  it('Language.ini gives the adjustment and the unicode face; a CSS stack is system faces by name', () => {
    expect(parseLanguageIni('Language\n  UnicodeFontName = "Arial Unicode MS"\n  ResolutionFontAdjustment = 0.7 ; text\nEnd')).toEqual({ resolutionFontAdjustment: 0.7, unicodeFont: 'Arial Unicode MS' });
    expect(cssStackOf('Arial')).toContain('sans-serif');
    expect(cssStackOf('Times New Roman')).toContain('serif');
    expect(cssStackOf('Generals')).toBe(cssStackOf('Arial'));
    expect(cssStackOf('Some Face')).toBe('"Some Face", Arial, "Helvetica Neue", sans-serif');
    expect(validateUiFonts({ schema: 'gen.ui-fonts/0', fonts: [{ face: 'Arial', size: 10, bold: false, css: cssStackOf('Arial') }], resolutionFontAdjustment: 0.7, unicodeFont: null }).ok).toBe(true);
  });
});
