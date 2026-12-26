// Validators and JSON Schemas of gen.ui-layout/0, gen.ui-schemes/0 and gen.ui-fonts/0 (uiLayout.ts, docs/formats/ui-layout.md).
// Described once as tables in mapSchema.ts' vocabulary; tests/lookSchemas.test.ts keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, nstr, num, obj, oneOf, render, str, tuple, nullable } from './mapSchema';
import type { T } from './mapSchema';
import type { UiFontsV0, UiLayoutV0, UiSchemesV0 } from './uiLayout';
import { checkSortedUnique } from './validateFx';
import type { ValidationIssue, ValidationResult } from './validate';

export const UI_GADGETS = ['user', 'button', 'checkbox', 'radio', 'combo', 'list', 'slider', 'entry', 'text', 'progress', 'track'] as const;
export const UI_SCHEME_KINDS = ['controlBar', 'shellMenu'] as const;
export const UI_SCHEME_IMAGE_ROLES = [
  'queueButton', 'rightHud', 'genBarIn', 'genBarOn', 'expBarForeground', 'genArrow', 'commandMarker', 'powerPurchase',
  'toggleUpIn', 'toggleUpOn', 'toggleUpPushed', 'toggleDownIn', 'toggleDownOn', 'toggleDownPushed',
] as const;
export const UI_SCHEME_COLOR_ROLES = ['commandBarBorder', 'buildUpClock', 'buttonBorderBuild', 'buttonBorderAction', 'buttonBorderUpgrade', 'buttonBorderSystem'] as const;
export const UI_SCHEME_BUTTONS = ['options', 'idleWorker', 'buddy', 'beacon', 'general', 'uAttack', 'minMax'] as const;
export const UI_SCHEME_RECT_ROLES = ['minMax', 'general', 'uAttack', 'options', 'worker', 'chat', 'beacon', 'powerBar', 'money'] as const;
/** Draw-data entries per state: `ENABLEDDRAWDATA`, `DISABLEDDRAWDATA` and `HILITEDRAWDATA` each hold nine. */
export const UI_DRAW_SLOTS = 9;

const nonEmpty: T = { k: 'str', nonEmpty: true };
const rgba: T = tuple(int(0, 255), int(0, 255), int(0, 255), int(0, 255));
const drawData: T = obj({ image: nstr, color: nullable(rgba), border: nullable(rgba) });
const drawSlots: T = arr(drawData, UI_DRAW_SLOTS, UI_DRAW_SLOTS);
const textColor: T = obj({ color: nullable(rgba), border: nullable(rgba) });
const variant = (...alts: T[]): T => ({ k: 'or', of: alts });

export const UI_LAYOUT_TYPE: T = obj({
  schema: lit('gen.ui-layout/0'),
  id: nonEmpty,
  creationRes: tuple(int(1), int(1)),
  windows: arr(obj({
    name: nonEmpty, parent: nullable(int(0)), role: nstr, gadget: oneOf(...UI_GADGETS), mouseTrack: bool, status: arr(nonEmpty),
    rect: tuple(num, num, num, num),
    label: nstr, tooltip: nstr, tooltipDelayMs: nullable(int(0)),
    font: nullable(obj({ face: nonEmpty, size: num, bold: bool })),
    textColors: nullable(obj({ enabled: textColor, disabled: textColor, hilite: textColor })),
    draw: obj({ enabled: drawSlots, disabled: drawSlots, hilite: drawSlots }),
    data: nullable(variant(
      obj({
        kind: lit('list'), length: int(0), autoScroll: bool, scrollIfAtEnd: bool, autoPurge: bool, scrollBar: bool, multiSelect: bool, forceSelect: bool,
        columns: int(0), columnWidths: arr(int(0)),
      }),
      obj({ kind: lit('combo'), editable: bool, maxChars: int(0), maxDisplay: int(0), asciiOnly: bool, lettersAndNumbers: bool }),
      obj({ kind: lit('slider'), min: num, max: num }),
      obj({ kind: lit('radio'), group: int(0) }),
      obj({ kind: lit('entry'), maxLength: int(0), secret: bool, numericalOnly: bool, alphaNumericalOnly: bool, asciiOnly: bool }),
      obj({ kind: lit('text'), centered: bool }),
      obj({ kind: lit('tab'), orientation: str, tabEdge: str, paneBorder: int(0), tabCount: int(0) }),
    )),
    headerTemplate: nstr,
  })),
});

export const UI_SCHEMES_TYPE: T = obj({
  schema: lit('gen.ui-schemes/0'),
  schemes: arr(obj({
    id: nonEmpty, kind: oneOf(...UI_SCHEME_KINDS), side: nstr, creationRes: tuple(int(1), int(1)),
    images: arr(obj({ role: oneOf(...UI_SCHEME_IMAGE_ROLES), image: nonEmpty })),
    colors: arr(obj({ role: oneOf(...UI_SCHEME_COLOR_ROLES), rgba })),
    buttons: arr(obj({ button: oneOf(...UI_SCHEME_BUTTONS), enabled: nstr, highlighted: nstr, pushed: nstr, disabled: nstr })),
    rects: arr(obj({ role: oneOf(...UI_SCHEME_RECT_ROLES), rect: tuple(num, num, num, num) })),
    parts: arr(obj({ image: nonEmpty, position: tuple(num, num), size: tuple(num, num), layer: int(0, 5) })),
  })),
});

export const UI_FONTS_TYPE: T = obj({
  schema: lit('gen.ui-fonts/0'),
  fonts: arr(obj({ face: nonEmpty, size: num, bold: bool, css: nonEmpty })),
  resolutionFontAdjustment: num,
  unicodeFont: nstr,
});

export const UI_LAYOUT_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'ui-layout.schema.json': { title: 'gen.ui-layout/0: one .wnd layout of the skin pack as a window list', type: UI_LAYOUT_TYPE },
  'ui-schemes.schema.json': { title: 'gen.ui-schemes/0: control bar and shell menu schemes of the skin pack', type: UI_SCHEMES_TYPE },
  'ui-fonts.schema.json': { title: 'gen.ui-fonts/0: the fonts the layouts use, with CSS stacks', type: UI_FONTS_TYPE },
};

export function renderUiLayoutSchema(file: string): string {
  const entry = UI_LAYOUT_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no UI layout schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

export function validateUiLayout(v: unknown): ValidationResult<UiLayoutV0> {
  return run<UiLayoutV0>(UI_LAYOUT_TYPE, v, (d: UiLayoutV0, out) => {
    const names = new Set<string>();
    d.windows.forEach((w, i) => {
      const key = w.name.toLowerCase();
      if (names.has(key)) out.push({ path: `$.windows[${i}].name`, message: `duplicate window "${w.name}" (names are case-insensitive)` });
      names.add(key);
      if (w.parent !== null && w.parent >= i) out.push({ path: `$.windows[${i}].parent`, message: `parent ${w.parent} must come before the window (index ${i})` });
      if (w.rect[2] < 0 || w.rect[3] < 0) out.push({ path: `$.windows[${i}].rect`, message: 'width and height must not be negative' });
      if (w.data !== null && !dataFitsGadget(w.gadget, w.data.kind)) out.push({ path: `$.windows[${i}].data`, message: `a "${w.data.kind}" data block does not belong on a "${w.gadget}" window` });
    });
    const roles = new Map<string, number>();
    d.windows.forEach((w, i) => {
      if (w.role === null) return;
      const first = roles.get(w.role);
      if (first !== undefined) out.push({ path: `$.windows[${i}].role`, message: `role "${w.role}" is already window ${first}; a role names one window` });
      else roles.set(w.role, i);
    });
  });
}

/** The data block kinds a gadget may carry (`slider` covers both directions; `progress` and `track` carry none). */
function dataFitsGadget(gadget: UiLayoutV0['windows'][number]['gadget'], kind: NonNullable<UiLayoutV0['windows'][number]['data']>['kind']): boolean {
  switch (kind) {
    case 'list': return gadget === 'list' || gadget === 'combo';
    case 'combo': return gadget === 'combo';
    case 'slider': return gadget === 'slider';
    case 'radio': return gadget === 'radio';
    case 'entry': return gadget === 'entry' || gadget === 'combo';
    case 'text': return gadget === 'text';
    case 'tab': return gadget === 'user';
  }
}

export function validateUiSchemes(v: unknown): ValidationResult<UiSchemesV0> {
  return run<UiSchemesV0>(UI_SCHEMES_TYPE, v, (d: UiSchemesV0, out) => {
    checkSortedUnique('$.schemes', d.schemes.map((s) => s.id), out);
    d.schemes.forEach((s, i) => {
      for (const [what, roles] of [['images', s.images.map((x) => x.role)], ['colors', s.colors.map((x) => x.role)], ['buttons', s.buttons.map((x) => x.button)], ['rects', s.rects.map((x) => x.role)]] as const) {
        const seen = new Set<string>();
        roles.forEach((r, j) => {
          if (seen.has(r)) out.push({ path: `$.schemes[${i}].${what}[${j}]`, message: `duplicate "${r}"` });
          seen.add(r);
        });
      }
    });
  });
}

export function validateUiFonts(v: unknown): ValidationResult<UiFontsV0> {
  return run<UiFontsV0>(UI_FONTS_TYPE, v, (d: UiFontsV0, out) => {
    const seen = new Set<string>();
    d.fonts.forEach((f, i) => {
      const key = `${f.face.toLowerCase()}|${f.size}|${f.bold}`;
      if (seen.has(key)) out.push({ path: `$.fonts[${i}]`, message: `duplicate font ${f.face} ${f.size}${f.bold ? ' bold' : ''}` });
      seen.add(key);
    });
  });
}
