// The `.wnd` reader on synthetic files (no EA data): the grammar of GameWindowManagerScript.cpp, including the way EA's parent stack builds the tree.
import { describe, expect, it } from 'vitest';
import { flattenWnd, parseWnd, WndParseError } from '../../src';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const NINE = (image: string, c = '10 20 30 255'): string =>
  Array.from({ length: 9 }, (_, i) => `IMAGE: ${i === 0 ? image : 'NoImage'}, COLOR: ${c}, BORDERCOLOR: 1 2 3 4`).join(',\n');

/** One window. `tail` is what follows the fields: `END`, or `CHILD` + children + `ENDALLCHILDREN` + `END`. */
function win(name: string, type: string, rect: [number, number, number, number], tail: string, extra = ''): string {
  return `WINDOW
  WINDOWTYPE = ${type};
  SCREENRECT = UPPERLEFT: ${rect[0]} ${rect[1]},
               BOTTOMRIGHT: ${rect[2]} ${rect[3]},
               CREATIONRESOLUTION: 800 600;
  NAME = "T.wnd:${name}";
  STATUS = ENABLED+IMAGE;
  STYLE = ${type}+MOUSETRACK;
  SYSTEMCALLBACK = "Sys";
  INPUTCALLBACK = "[None]";
  TOOLTIPCALLBACK = "[None]";
  DRAWCALLBACK = "W3DNoDraw";
  FONT = NAME: "Arial", SIZE: 12, BOLD: 1;
  HEADERTEMPLATE = "[NONE]";
  TOOLTIPDELAY = -1;
  TEXT = "GUI:Hello";
  TEXTCOLOR = ENABLED:  1 2 3 4, ENABLEDBORDER:  5 6 7 8,
              DISABLED: 9 10 11 12, DISABLEDBORDER: 13 14 15 16,
              HILITE:   17 18 19 20, HILITEBORDER:   21 22 23 24;
  ENABLEDDRAWDATA = ${NINE('Img' + name)};
  DISABLEDDRAWDATA = ${NINE('NoImage')};
  HILITEDRAWDATA = ${NINE('NoImage')};
${extra}  ${tail}
`;
}

const HEAD = `FILE_VERSION = 2;
STARTLAYOUTBLOCK
  LAYOUTINIT = Init;
  LAYOUTUPDATE = [None];
  LAYOUTSHUTDOWN = Shut;
ENDLAYOUTBLOCK
`;

describe('parseWnd', () => {
  it('reads a window: rect, flags, callbacks, font, text, text colours and the three nine-entry draw arrays', () => {
    const f = parseWnd(enc(HEAD + win('A', 'PUSHBUTTON', [10, 20, 110, 60], 'END')));
    expect(f.version).toBe(2);
    expect(f.layout).toEqual({ init: 'Init', update: null, shutdown: 'Shut' });
    expect(f.windows).toHaveLength(1);
    const w = f.windows[0]!;
    expect(w.windowType).toBe('PUSHBUTTON');
    expect(w.rect).toEqual([10, 20, 110, 60]);
    expect(w.creationRes).toEqual([800, 600]);
    expect(w.name).toBe('T.wnd:A');
    expect(w.status).toEqual(['ENABLED', 'IMAGE']);
    expect(w.style).toEqual(['PUSHBUTTON', 'MOUSETRACK']);
    expect(w.callbacks).toEqual({ system: 'Sys', input: null, tooltip: null, draw: 'W3DNoDraw' });
    expect(w.font).toEqual({ face: 'Arial', size: 12, bold: true });
    expect(w.headerTemplate).toBeNull();
    expect(w.tooltipDelay).toBe(-1);
    expect(w.text).toBe('GUI:Hello');
    expect(w.textColors).toEqual({
      enabled: [1, 2, 3, 4], enabledBorder: [5, 6, 7, 8], disabled: [9, 10, 11, 12], disabledBorder: [13, 14, 15, 16], hilite: [17, 18, 19, 20], hiliteBorder: [21, 22, 23, 24],
    });
    expect(w.draw.enabled).toHaveLength(9);
    expect(w.draw.enabled[0]).toEqual({ image: 'ImgA', color: [10, 20, 30, 255], border: [1, 2, 3, 4] });
    expect(w.draw.enabled[1]!.image).toBeNull();
    expect(w.draw.disabled).toHaveLength(9);
    expect(w.draw.hilite).toHaveLength(9);
  });

  it('reads the gadget data blocks by position', () => {
    const body = (kind: string, data: string, type: string): string => parseWnd(enc(HEAD + win('G', type, [0, 0, 5, 5], 'END', `  ${kind} = ${data};\n`))).windows[0]!.data as unknown as string;
    expect(body('LISTBOXDATA', 'LENGTH: 200, AUTOSCROLL: 1, SCROLLIFATEND: 1, AUTOPURGE: 0, SCROLLBAR: 1, MULTISELECT: 0, COLUMNS: 1, FORCESELECT: 1', 'SCROLLLISTBOX')).toEqual({
      kind: 'list', length: 200, autoScroll: true, scrollIfAtEnd: true, autoPurge: false, scrollBar: true, multiSelect: false, columns: 1, columnWidths: [], forceSelect: true,
    });
    // SCROLLIFATEND is optional
    expect(body('LISTBOXDATA', 'LENGTH: 9, AUTOSCROLL: 0, AUTOPURGE: 1, SCROLLBAR: 0, MULTISELECT: 1, COLUMNS: 2, COLUMNSWIDTH: 30, COLUMNSWIDTH: 70, FORCESELECT: 0', 'SCROLLLISTBOX')).toEqual({
      kind: 'list', length: 9, autoScroll: false, scrollIfAtEnd: false, autoPurge: true, scrollBar: false, multiSelect: true, columns: 2, columnWidths: [30, 70], forceSelect: false,
    });
    expect(body('COMBOBOXDATA', 'ISEDITABLE: 1, MAXCHARS: 16, MAXDISPLAY: 10, ASCIIONLY: 1, LETTERSANDNUMBERS: 0', 'COMBOBOX')).toEqual({
      kind: 'combo', isEditable: true, maxChars: 16, maxDisplay: 10, asciiOnly: true, lettersAndNumbers: false,
    });
    expect(body('SLIDERDATA', 'MINVALUE: 15, MAXVALUE: 61', 'HORZSLIDER')).toEqual({ kind: 'slider', min: 15, max: 61 });
    expect(body('RADIOBUTTONDATA', 'GROUP: 2', 'RADIOBUTTON')).toEqual({ kind: 'radio', group: 2 });
    expect(body('TEXTENTRYDATA', 'MAXLEN: 64, SECRETTEXT: 0, NUMERICALONLY: 1, ALPHANUMERICALONLY: 0, ASCIIONLY: 1', 'ENTRYFIELD')).toEqual({
      kind: 'entry', maxLength: 64, secret: false, numericalOnly: true, alphaNumericalOnly: false, asciiOnly: true,
    });
    expect(body('STATICTEXTDATA', 'CENTERED: 1', 'STATICTEXT')).toEqual({ kind: 'text', centered: true });
  });

  it('keeps the gadget part draw data (list box buttons, slider thumbs) apart from the three window states', () => {
    const w = parseWnd(enc(HEAD + win('L', 'SCROLLLISTBOX', [0, 0, 5, 5], 'END', `  LISTBOXENABLEDUPBUTTONDRAWDATA = ${NINE('UpBtn')};\n`))).windows[0]!;
    expect(w.partDraw.listboxenabledupbuttondrawdata).toHaveLength(9);
    expect(w.partDraw.listboxenabledupbuttondrawdata![0]!.image).toBe('UpBtn');
  });

  it('builds the tree the way EA\'s parent stack does: a window reads its own END after its child list, so the siblings that follow stay children of the enclosing window', () => {
    // P { C1, M { N1 }, C2 }: parseChildWindows(M) returns at M's ENDALLCHILDREN, parseGameWindow(M) then reads M's own END, and P's list goes on to C2
    // (GameWindowManagerScript.cpp:2144-2259 and 2395-2490; the OptionsMenu.wnd LowResWin / ParticleCapWin sit in WinAdvancedDisplayOptions this way).
    const text = HEAD
      + win('P', 'USER', [0, 0, 100, 100], `CHILD\n${win('C1', 'USER', [1, 1, 2, 2], 'END')}CHILD\n${win('M', 'USER', [3, 3, 9, 9], `CHILD\n${win('N1', 'USER', [4, 4, 5, 5], 'END')}ENDALLCHILDREN\nEND`)}CHILD\n${win('C2', 'USER', [6, 6, 7, 7], 'END')}ENDALLCHILDREN\nEND`)
      + win('Q', 'USER', [0, 0, 1, 1], 'END');
    const f = parseWnd(enc(text));
    const names = flattenWnd(f).map((w) => w.name.replace('T.wnd:', ''));
    expect(names).toEqual(['P', 'C1', 'M', 'N1', 'C2', 'Q']);
    const byName = Object.fromEntries(flattenWnd(f).map((w) => [w.name.replace('T.wnd:', ''), w]));
    expect(byName.P!.parent).toBeNull();
    expect(byName.C1!.parent).toBe(byName.P!.order);
    expect(byName.M!.parent).toBe(byName.P!.order);
    expect(byName.N1!.parent).toBe(byName.M!.order);
    expect(byName.C2!.parent).toBe(byName.P!.order);
    expect(byName.Q!.parent).toBeNull();
    expect(f.windows.map((w) => w.name.replace('T.wnd:', ''))).toEqual(['P', 'Q']);
    // parents are created before their children
    for (const w of flattenWnd(f)) if (w.parent !== null) expect(w.parent).toBeLessThan(w.order);
  });

  it('drops no window: the count of WINDOW blocks equals the count read', () => {
    const blocks = ['A', 'B', 'C', 'D'].map((n) => win(n, 'USER', [0, 0, 1, 1], 'END')).join('CHILD\n');
    const f = parseWnd(enc(HEAD + blocks));
    expect(flattenWnd(f)).toHaveLength(4);
    expect(flattenWnd(f).map((w) => w.order)).toEqual([0, 1, 2, 3]);
  });

  it('refuses what it does not know: an unknown field, an unknown flag, a short draw array, a missing semicolon, a non-.wnd file', () => {
    expect(() => parseWnd(enc(HEAD + win('A', 'USER', [0, 0, 1, 1], 'END', '  BOGUSFIELD = 1;\n')))).toThrow(WndParseError);
    expect(() => parseWnd(enc(HEAD + win('A', 'USER', [0, 0, 1, 1], 'END').replace('ENABLED+IMAGE', 'ENABLED+SPARKLY')))).toThrow(/unknown flag "SPARKLY"/);
    expect(() => parseWnd(enc(HEAD + win('A', 'USER', [0, 0, 1, 1], 'END').replace(/HILITEDRAWDATA = [^;]*;/, 'HILITEDRAWDATA = IMAGE: X, COLOR: 1 2 3 4, BORDERCOLOR: 1 2 3 4;')))).toThrow(/entry 1 is missing/);
    expect(() => parseWnd(enc(HEAD + 'WINDOW\n WINDOWTYPE = USER'))).toThrow(/missing ";"/);
    expect(() => parseWnd(enc('nothing here'))).toThrow(/FILE_VERSION/);
    expect(() => parseWnd(enc(HEAD + win('A', 'USER', [0, 0, 1, 1], 'CHILD\n')))).toThrow(/end of file/);
  });
});
