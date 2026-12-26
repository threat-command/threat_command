// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: The `.wnd` reader, after GameWindowManagerScript.cpp (WinCreateFromScript, parseWindow, parseChildWindows).
//
// Behaviour kept from EA's parser, quirks included:
//   * a token is a run of non-whitespace characters; a field is `NAME = <text up to the next ';'>` and its numbers are read by position (the labels in the text are not checked);
//   * the window tree is whatever EA's parent stack builds: a window with `CHILD` is created, pushed, and its children are the `WINDOW` blocks read until the first `END` or
//     `ENDALLCHILDREN`; the window then reads its own `END` (parseGameWindow keeps reading fields after the child list), so a child that has children does not close its parent's list. Every window is kept: nothing is dropped;
//   * stray `CHILD`, `END` and `ENDALLCHILDREN` tokens between windows are skipped.
// Unlike EA, which eats the data of a field it does not know, an unknown field or flag is an error, so the 80-file test catches drift.
import { decodeLatin1 } from '../binary/text';
import type { WndData, WndDrawEntry, WndFile, WndFont, WndRgba, WndTextColors, WndWindow } from './types';

const STATUS_NAMES = new Set([
  'ACTIVE', 'TOGGLE', 'DRAGABLE', 'ENABLED', 'HIDDEN', 'ABOVE', 'BELOW', 'IMAGE', 'TABSTOP', 'NOINPUT', 'NOFOCUS', 'DESTROYED', 'BORDER', 'SMOOTH_TEXT', 'ONE_LINE', 'NO_FLUSH', 'SEE_THRU',
  'RIGHT_CLICK', 'WRAP_CENTERED', 'CHECK_LIKE', 'HOTKEY_TEXT', 'USE_OVERLAY_STATES', 'NOT_READY', 'FLASHING', 'ALWAYS_COLOR', 'ON_MOUSE_DOWN',
]);
const STYLE_NAMES = new Set([
  'PUSHBUTTON', 'RADIOBUTTON', 'CHECKBOX', 'VERTSLIDER', 'HORZSLIDER', 'SCROLLLISTBOX', 'ENTRYFIELD', 'STATICTEXT', 'PROGRESSBAR', 'USER', 'MOUSETRACK', 'ANIMATED', 'TABSTOP', 'TABCONTROL', 'TABPANE',
  'COMBOBOX',
]);
const DRAW_FIELDS = new Set([
  'ENABLEDDRAWDATA', 'DISABLEDDRAWDATA', 'HILITEDRAWDATA',
  'LISTBOXENABLEDUPBUTTONDRAWDATA', 'LISTBOXENABLEDDOWNBUTTONDRAWDATA', 'LISTBOXENABLEDSLIDERDRAWDATA', 'LISTBOXDISABLEDUPBUTTONDRAWDATA', 'LISTBOXDISABLEDDOWNBUTTONDRAWDATA',
  'LISTBOXDISABLEDSLIDERDRAWDATA', 'LISTBOXHILITEUPBUTTONDRAWDATA', 'LISTBOXHILITEDOWNBUTTONDRAWDATA', 'LISTBOXHILITESLIDERDRAWDATA', 'SLIDERTHUMBENABLEDDRAWDATA',
  'SLIDERTHUMBDISABLEDDRAWDATA', 'SLIDERTHUMBHILITEDRAWDATA', 'COMBOBOXDROPDOWNBUTTONENABLEDDRAWDATA', 'COMBOBOXDROPDOWNBUTTONDISABLEDDRAWDATA', 'COMBOBOXDROPDOWNBUTTONHILITEDRAWDATA',
  'COMBOBOXEDITBOXENABLEDDRAWDATA', 'COMBOBOXEDITBOXDISABLEDDRAWDATA', 'COMBOBOXEDITBOXHILITEDRAWDATA', 'COMBOBOXLISTBOXENABLEDDRAWDATA', 'COMBOBOXLISTBOXDISABLEDDRAWDATA',
  'COMBOBOXLISTBOXHILITEDRAWDATA',
]);
/** `MAX_DRAW_DATA`: every draw-data field holds this many entries. */
const DRAW_ENTRIES = 9;

export class WndParseError extends Error {
  constructor(message: string, readonly offset: number) {
    super(`${message} (at byte ${offset})`);
    this.name = 'WndParseError';
  }
}

const isSpace = (c: number): boolean => c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12;

class Reader {
  pos = 0;
  constructor(readonly text: string) {}

  /** `File::scanString`: the next run of non-whitespace characters, or null at the end. */
  token(): string | null {
    const t = this.text;
    while (this.pos < t.length && isSpace(t.charCodeAt(this.pos))) this.pos++;
    if (this.pos >= t.length) return null;
    const start = this.pos;
    while (this.pos < t.length && !isSpace(t.charCodeAt(this.pos))) this.pos++;
    return t.slice(start, this.pos);
  }

  /** `readUntilSemicolon`: the text up to the next ';', whitespace runs kept as single spaces, leading whitespace dropped. */
  untilSemicolon(): string {
    const t = this.text;
    const end = t.indexOf(';', this.pos);
    if (end < 0) throw new WndParseError('missing ";"', this.pos);
    const raw = t.slice(this.pos, end);
    this.pos = end + 1;
    return raw.replace(/\s+/g, ' ').trim();
  }

  error(message: string): WndParseError {
    return new WndParseError(message, this.pos);
  }
}

const int = (s: string | undefined, r: Reader, what: string): number => {
  const v = s === undefined ? Number.NaN : Number.parseInt(s, 10);
  if (!Number.isFinite(v)) throw r.error(`${what}: "${s ?? ''}" is not a number`);
  return v;
};
const bool = (s: string | undefined, r: Reader, what: string): boolean => int(s, r, what) !== 0;
/** `strtok` with the separators " :,\n\r\t": the value text split into words. */
const words = (value: string): string[] => value.split(/[ :,\t\r\n]+/).filter((w) => w !== '');
const quoted = (value: string): string => {
  const a = value.indexOf('"');
  if (a < 0) return value.trim();
  const b = value.indexOf('"', a + 1);
  return value.slice(a + 1, b < 0 ? undefined : b);
};
const noneOr = (s: string): string | null => (s === '' || /^\[none\]$/i.test(s) ? null : s);

function parseBits(value: string, known: Set<string>, r: Reader, what: string): string[] {
  const out: string[] = [];
  for (const w of value.split(/[ +]+/)) {
    if (w === '') continue;
    const u = w.toUpperCase();
    if (!known.has(u)) throw r.error(`${what}: unknown flag "${w}"`);
    out.push(u);
  }
  return out;
}

function parseRect(value: string, r: Reader): { rect: [number, number, number, number]; res: [number, number] } {
  // UPPERLEFT: x y, BOTTOMRIGHT: x y, CREATIONRESOLUTION: w h
  const w = value.split(/[ ,:=\t\r\n]+/).filter((x) => x !== '');
  if (w.length < 9) throw r.error(`SCREENRECT: "${value}" is short`);
  const n = (i: number): number => int(w[i], r, 'SCREENRECT');
  return { rect: [n(1), n(2), n(4), n(5)], res: [n(7), n(8)] };
}

function parseColor(w: string[], i: number, r: Reader): WndRgba {
  return [int(w[i], r, 'colour'), int(w[i + 1], r, 'colour'), int(w[i + 2], r, 'colour'), int(w[i + 3], r, 'colour')];
}

function parseDrawData(value: string, r: Reader, field: string): WndDrawEntry[] {
  const w = words(value);
  const out: WndDrawEntry[] = [];
  // per entry: IMAGE name COLOR r g b a BORDERCOLOR r g b a  (12 words)
  for (let i = 0; i < DRAW_ENTRIES; i++) {
    const at = i * 12;
    if (w.length < at + 12) throw r.error(`${field}: entry ${i} is missing`);
    const image = w[at + 1] as string;
    out.push({ image: /^noimage$/i.test(image) ? null : image, color: parseColor(w, at + 3, r), border: parseColor(w, at + 8, r) });
  }
  if (w.length !== DRAW_ENTRIES * 12) throw r.error(`${field}: ${w.length} words, expected ${DRAW_ENTRIES * 12}`);
  return out;
}

function parseTextColor(value: string, r: Reader): WndTextColors {
  const w = words(value);
  // ENABLED: r g b a, ENABLEDBORDER: r g b a, DISABLED: ..., DISABLEDBORDER: ..., HILITE: ..., HILITEBORDER: ...  (5 words each)
  if (w.length !== 30) throw r.error(`TEXTCOLOR: ${w.length} words, expected 30`);
  const c = (k: number): WndRgba => parseColor(w, k * 5 + 1, r);
  return { enabled: c(0), enabledBorder: c(1), disabled: c(2), disabledBorder: c(3), hilite: c(4), hiliteBorder: c(5) };
}

function parseFont(value: string, r: Reader): WndFont {
  const m = /NAME\s*:\s*"([^"]*)"\s*,\s*SIZE\s*:\s*(-?\d+)\s*,\s*BOLD\s*:\s*(-?\d+)/i.exec(value);
  if (m === null) throw r.error(`FONT: cannot read "${value}"`);
  return { face: m[1] as string, size: Number(m[2]), bold: Number(m[3]) !== 0 };
}

/** The value words after the label of each pair: `LENGTH: 200, AUTOSCROLL: 1` gives [200, 1]. */
const valuesOf = (value: string): string[] => words(value).filter((_, i) => i % 2 === 1);

function parseListData(value: string, r: Reader): WndData {
  // LENGTH, AUTOSCROLL, [SCROLLIFATEND], AUTOPURGE, SCROLLBAR, MULTISELECT, COLUMNS, [COLUMNSWIDTH x columns when > 1], FORCESELECT
  const w = words(value);
  let i = 0;
  const next = (): string | undefined => w[i++];
  const pair = (): string | undefined => { next(); return next(); };
  const length = int(pair(), r, 'LISTBOXDATA LENGTH');
  const autoScroll = bool(pair(), r, 'AUTOSCROLL');
  let scrollIfAtEnd = false;
  let label = next();
  if (label !== undefined && /^scrollifatend$/i.test(label)) { scrollIfAtEnd = bool(next(), r, 'SCROLLIFATEND'); label = next(); }
  const autoPurge = bool(next(), r, 'AUTOPURGE');
  const scrollBar = bool(pair(), r, 'SCROLLBAR');
  const multiSelect = bool(pair(), r, 'MULTISELECT');
  const columns = int(pair(), r, 'COLUMNS');
  const columnWidths: number[] = [];
  if (columns > 1) for (let c = 0; c < columns; c++) columnWidths.push(int(pair(), r, 'COLUMNSWIDTH'));
  const forceSelect = bool(pair(), r, 'FORCESELECT');
  return { kind: 'list', length, autoScroll, scrollIfAtEnd, autoPurge, scrollBar, multiSelect, columns, columnWidths, forceSelect };
}

function parseData(field: string, value: string, r: Reader): WndData {
  const v = valuesOf(value);
  switch (field) {
    case 'LISTBOXDATA': return parseListData(value, r);
    case 'COMBOBOXDATA':
      return { kind: 'combo', isEditable: bool(v[0], r, field), maxChars: int(v[1], r, field), maxDisplay: int(v[2], r, field), asciiOnly: bool(v[3], r, field), lettersAndNumbers: bool(v[4], r, field) };
    case 'SLIDERDATA': return { kind: 'slider', min: int(v[0], r, field), max: int(v[1], r, field) };
    case 'RADIOBUTTONDATA': return { kind: 'radio', group: int(v[0], r, field) };
    case 'TEXTENTRYDATA':
      return { kind: 'entry', maxLength: int(v[0], r, field), secret: bool(v[1], r, field), numericalOnly: bool(v[2], r, field), alphaNumericalOnly: bool(v[3], r, field), asciiOnly: bool(v[4], r, field) };
    case 'STATICTEXTDATA': return { kind: 'text', centered: bool(v[0], r, field) };
    default: {
      // TABCONTROLDATA: seven pairs, then PANEDISABLED: n followed by n bare flags
      const w = words(value);
      const n = (i: number): number => int(w[i], r, field);
      const count = n(13);
      const paneDisabled: boolean[] = [];
      for (let k = 0; k < count; k++) paneDisabled.push(n(14 + k) !== 0);
      return { kind: 'tab', orientation: n(1), tabEdge: n(3), tabWidth: n(5), tabHeight: n(7), tabCount: n(9), paneBorder: n(11), paneDisabled };
    }
  }
}

const DATA_FIELDS = new Set(['LISTBOXDATA', 'COMBOBOXDATA', 'SLIDERDATA', 'RADIOBUTTONDATA', 'TEXTENTRYDATA', 'STATICTEXTDATA', 'TABCONTROLDATA']);

class Builder {
  order = 0;
  /** EA's window stack: the orders of the windows whose children are being read. */
  stack: number[] = [];
  top: WndWindow[] = [];
  constructor(readonly r: Reader) {}

  /** Called after the `WINDOW` token. */
  window(): void {
    const r = this.r;
    const w: WndWindow = {
      windowType: '', rect: [0, 0, 0, 0], creationRes: [0, 0], name: '', status: [], style: [], callbacks: { system: null, input: null, tooltip: null, draw: null },
      font: null, headerTemplate: null, tooltipDelay: null, text: null, tooltipText: null, textColors: null, draw: { enabled: [], disabled: [], hilite: [] }, partDraw: {},
      data: null, imageOffset: null, order: -1, parent: null, children: [],
    };
    const field = (expect: string): string => {
      const t = r.token();
      if (t !== expect) throw r.error(`expected ${expect}, found ${t ?? 'end of file'}`);
      r.token(); // '='
      return r.untilSemicolon();
    };
    w.windowType = field('WINDOWTYPE').toUpperCase();
    const rect = parseRect(field('SCREENRECT'), r);
    w.rect = rect.rect;
    w.creationRes = rect.res;
    for (;;) {
      const t = r.token();
      if (t === null) throw r.error('unexpected end of file inside a window');
      if (t === 'END') { this.create(w); return; }
      if (t === 'CHILD') {
        this.create(w);
        this.stack.push(w.order);
        this.children();
        this.stack.pop();
        // `parseGameWindow` goes on reading fields after the child list until the window's own END (GameWindowManagerScript.cpp:2395-2490),
        // so that END belongs to this window and the enclosing child list is not closed by it
        this.afterChildren();
        return;
      }
      r.token(); // '='
      const value = r.untilSemicolon();
      if (DRAW_FIELDS.has(t)) {
        const d = parseDrawData(value, r, t);
        if (t === 'ENABLEDDRAWDATA') w.draw.enabled = d;
        else if (t === 'DISABLEDDRAWDATA') w.draw.disabled = d;
        else if (t === 'HILITEDRAWDATA') w.draw.hilite = d;
        else w.partDraw[t.toLowerCase()] = d;
      } else if (DATA_FIELDS.has(t)) {
        w.data = parseData(t, value, r);
      } else {
        this.simple(w, t, value);
      }
    }
  }

  /** What follows a child list: unknown tokens are swallowed with their value (EA reads it until the semicolon) up to the window's END. */
  private afterChildren(): void {
    const r = this.r;
    for (;;) {
      const t = r.token();
      if (t === null) throw r.error('unexpected end of file after a child list');
      if (t === 'END') return;
      r.token(); // '='
      r.untilSemicolon();
    }
  }

  private simple(w: WndWindow, t: string, value: string): void {
    const r = this.r;
    switch (t) {
      case 'NAME': w.name = quoted(value); break;
      case 'STATUS': w.status = parseBits(value, STATUS_NAMES, r, 'STATUS'); break;
      case 'STYLE': w.style = parseBits(value, STYLE_NAMES, r, 'STYLE'); break;
      case 'SYSTEMCALLBACK': w.callbacks.system = noneOr(quoted(value)); break;
      case 'INPUTCALLBACK': w.callbacks.input = noneOr(quoted(value)); break;
      case 'TOOLTIPCALLBACK': w.callbacks.tooltip = noneOr(quoted(value)); break;
      case 'DRAWCALLBACK': w.callbacks.draw = noneOr(quoted(value)); break;
      case 'FONT': w.font = parseFont(value, r); break;
      case 'HEADERTEMPLATE': w.headerTemplate = noneOr(quoted(value)); break;
      case 'TOOLTIPDELAY': w.tooltipDelay = int(words(value)[0], r, t); break;
      case 'TEXT': { const s = quoted(value); w.text = s === '' ? null : s; break; }
      case 'TOOLTIPTEXT': { const s = quoted(value); w.tooltipText = s === '' ? null : s; break; }
      case 'TEXTCOLOR': w.textColors = parseTextColor(value, r); break;
      case 'IMAGEOFFSET': { const a = words(value); w.imageOffset = [int(a[1], r, t), int(a[3], r, t)]; break; }
      default: throw r.error(`unknown field ${t}`);
    }
  }

  /** `parseChildWindows`: after `CHILD`, until the first `END` or `ENDALLCHILDREN`. */
  private children(): void {
    const r = this.r;
    for (;;) {
      const t = r.token();
      if (t === null) throw r.error('unexpected end of file inside a child list');
      if (t === 'END' || t === 'ENDALLCHILDREN') return;
      if (t === 'WINDOW') this.window();
      else if (t !== 'CHILD') throw r.error(`unexpected ${t} in a child list`);
    }
  }

  private create(w: WndWindow): void {
    w.order = this.order++;
    const parentOrder = this.stack.length === 0 ? null : (this.stack[this.stack.length - 1] as number);
    w.parent = parentOrder;
    if (parentOrder === null) this.top.push(w);
    else this.byOrder.get(parentOrder)?.children.push(w);
    this.byOrder.set(w.order, w);
  }

  readonly byOrder = new Map<number, WndWindow>();
}

/** Parses a `.wnd` file (FILE_VERSION 2 or 1; the text is Latin-1). */
export function parseWnd(bytes: Uint8Array): WndFile {
  const r = new Reader(decodeLatin1(bytes));
  if (r.token() !== 'FILE_VERSION') throw r.error('not a .wnd file (no FILE_VERSION)');
  r.token();
  const version = int(r.untilSemicolon(), r, 'FILE_VERSION');
  const layout: WndFile['layout'] = { init: null, update: null, shutdown: null };
  if (version >= 2) {
    if (r.token() !== 'STARTLAYOUTBLOCK') throw r.error('missing STARTLAYOUTBLOCK');
    for (;;) {
      const t = r.token();
      if (t === null) throw r.error('unexpected end of file in the layout block');
      if (t === 'ENDLAYOUTBLOCK') break;
      r.token();
      const value = noneOr(r.untilSemicolon());
      if (t === 'LAYOUTINIT') layout.init = value;
      else if (t === 'LAYOUTUPDATE') layout.update = value;
      else if (t === 'LAYOUTSHUTDOWN') layout.shutdown = value;
      else throw r.error(`unknown layout field ${t}`);
    }
  }
  const b = new Builder(r);
  for (;;) {
    const t = r.token();
    if (t === null) break;
    if (t === 'WINDOW') b.window();
    else if (t !== 'END' && t !== 'CHILD' && t !== 'ENDALLCHILDREN') throw r.error(`unexpected ${t} between windows`);
  }
  return { version, layout, windows: b.top };
}

/** Every window of the file in creation order (parents before children). */
export function flattenWnd(file: WndFile): WndWindow[] {
  const out: WndWindow[] = [];
  const walk = (w: WndWindow): void => { out.push(w); for (const c of w.children) walk(c); };
  for (const w of file.windows) walk(w);
  return out.sort((a, b) => a.order - b.order);
}
