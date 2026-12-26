// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/ui/layouts/<layout>.json` (gen.ui-layout/0): one `.wnd` file as a window list (80 files, 1,667 windows in stock), read by `@threat-command/formats` `wnd`.
//
// Mapping (docs/formats/ui-layout.md): the rectangle becomes x, y, width, height at the file's creation resolution; STATUS and STYLE become camel case flags and an engine gadget name;
// the window's font is the one the engine draws with (a HEADERTEMPLATE of HeaderTemplate.ini replaces FONT, `GameWindowManagerScript.cpp` at END); EA callback names are dropped (provenance,
// not engine data); a window with no name after the colon gets `#<order>` so names stay unique; `role` comes from WND_ROLE_MAP.
import { flattenWnd, parseWnd } from '@threat-command/formats';
import type { Vfs, WndData, WndDrawEntry, WndFile, WndWindow } from '@threat-command/formats';
import type { UiDrawDataV0, UiFontRefV0, UiGadgetDataV0, UiGadgetV0, UiLayoutV0, UiRgbaV0, UiTextColorsV0, UiWindowV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';
import { roleOfWindow } from './wndRoles';

/** The stem of a `.wnd` path in lowercase (`window/menus/mainmenu.wnd` is `mainmenu`). */
export const layoutIdOf = (path: string): string => (path.split('/').pop() ?? path).replace(/\.wnd$/i, '').toLowerCase();

const GADGET_OF_TYPE: Readonly<Record<string, UiGadgetV0>> = {
  USER: 'user', PUSHBUTTON: 'button', CHECKBOX: 'checkbox', RADIOBUTTON: 'radio', COMBOBOX: 'combo', SCROLLLISTBOX: 'list', HORZSLIDER: 'slider', VERTSLIDER: 'slider',
  ENTRYFIELD: 'entry', STATICTEXT: 'text', PROGRESSBAR: 'progress',
};

export interface HeaderTemplate { name: string; face: string; size: number; bold: boolean }

/** Every `.wnd` file of the install, parsed. Cached per VFS: the builders of layouts, fonts, schemes and strings all read the same set. */
export interface ParsedLayouts { files: Map<string, WndFile>; templates: Map<string, HeaderTemplate> }
const cache = new WeakMap<Vfs, Promise<ParsedLayouts>>();

/** HeaderTemplate.ini: `HeaderTemplate Name / Font = "Arial" / Point = 12 / Bold = Yes / End`. */
export function parseHeaderTemplates(text: string): HeaderTemplate[] {
  const out: HeaderTemplate[] = [];
  let cur: HeaderTemplate | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (line === '') continue;
    const head = /^HeaderTemplate\s+(\S+)/i.exec(line);
    if (head !== null) { cur = { name: head[1] as string, face: '', size: 0, bold: false }; continue; }
    if (cur === null) continue;
    if (/^End$/i.test(line)) { out.push(cur); cur = null; continue; }
    const kv = /^(\w+)\s*=\s*(.+)$/.exec(line);
    if (kv === null) continue;
    const v = (kv[2] as string).trim().replace(/^"|"$/g, '');
    const key = (kv[1] as string).toLowerCase();
    if (key === 'font') cur.face = v;
    else if (key === 'point') cur.size = Number.parseInt(v, 10);
    else if (key === 'bold') cur.bold = /^(yes|1|true)$/i.test(v);
  }
  return out;
}

export function readLayouts(vfs: Vfs, language: string): Promise<ParsedLayouts> {
  let p = cache.get(vfs);
  if (p === undefined) {
    p = (async () => {
      const files = new Map<string, WndFile>();
      for (const f of vfs.list('window/')) {
        if (!f.key.endsWith('.wnd')) continue;
        const id = layoutIdOf(f.key);
        if (files.has(id)) throw new Error(`two .wnd files share the layout id "${id}" (${f.key})`);
        try {
          files.set(id, parseWnd(await vfs.read(f.key)));
        } catch (e) {
          throw new Error(`${f.key}: ${(e as Error).message}`);
        }
      }
      const templates = new Map<string, HeaderTemplate>();
      const path = [`data/${language.toLowerCase()}/headertemplate.ini`, 'data/english/headertemplate.ini'].find((x) => vfs.get(x) !== undefined);
      if (path !== undefined) for (const t of parseHeaderTemplates(new TextDecoder('latin1').decode(await vfs.read(path)))) templates.set(t.name.toLowerCase(), t);
      return { files, templates };
    })();
    cache.set(vfs, p);
  }
  return p;
}

const camel = (flag: string): string => flag.toLowerCase().replace(/_([a-z])/g, (_, c: string) => (c as string).toUpperCase());

const draw = (e: WndDrawEntry): UiDrawDataV0 => ({ image: e.image, color: e.color as UiRgbaV0, border: e.border as UiRgbaV0 });

function gadgetOf(w: WndWindow): UiGadgetV0 {
  if (w.style.length === 1 && w.style[0] === 'MOUSETRACK') return 'track';
  const g = GADGET_OF_TYPE[w.windowType];
  if (g === undefined) throw new Error(`${w.name}: unknown window type ${w.windowType}`);
  return g;
}

function dataOf(d: WndData | null): UiGadgetDataV0 | null {
  if (d === null) return null;
  switch (d.kind) {
    case 'list': return { kind: 'list', length: d.length, autoScroll: d.autoScroll, scrollIfAtEnd: d.scrollIfAtEnd, autoPurge: d.autoPurge, scrollBar: d.scrollBar, multiSelect: d.multiSelect, forceSelect: d.forceSelect, columns: d.columns, columnWidths: d.columnWidths };
    case 'combo': return { kind: 'combo', editable: d.isEditable, maxChars: d.maxChars, maxDisplay: d.maxDisplay, asciiOnly: d.asciiOnly, lettersAndNumbers: d.lettersAndNumbers };
    case 'slider': return d;
    case 'radio': return d;
    case 'entry': return d;
    case 'text': return d;
    case 'tab': return { kind: 'tab', orientation: String(d.orientation), tabEdge: String(d.tabEdge), paneBorder: d.paneBorder, tabCount: d.tabCount };
  }
}

/** The font the engine draws a window with: its header template when it names one that exists, else its own FONT. */
export function effectiveFont(w: WndWindow, templates: ReadonlyMap<string, HeaderTemplate>): UiFontRefV0 | null {
  const t = w.headerTemplate === null ? undefined : templates.get(w.headerTemplate.toLowerCase());
  if (t !== undefined && t.face !== '') return { face: t.face, size: t.size, bold: t.bold };
  return w.font === null ? null : { face: w.font.face, size: w.font.size, bold: w.font.bold };
}

/** One parsed file as a layout document. Pure: the parse and the header templates are the inputs. */
export function layoutOfFile(id: string, file: WndFile, templates: ReadonlyMap<string, HeaderTemplate>): UiLayoutV0 {
  const flat = flattenWnd(file);
  const creationRes = flat[0]?.creationRes ?? [800, 600];
  const windows: UiWindowV0[] = flat.map((w) => {
    if (w.creationRes[0] !== creationRes[0] || w.creationRes[1] !== creationRes[1]) throw new Error(`${id}: ${w.name} has a different creation resolution`);
    const name = /:$/.test(w.name) || w.name === '' ? `${w.name}#${w.order}` : w.name;
    const tc = w.textColors;
    const textColors: UiTextColorsV0 | null = tc === null ? null : {
      enabled: { color: tc.enabled as UiRgbaV0, border: tc.enabledBorder as UiRgbaV0 },
      disabled: { color: tc.disabled as UiRgbaV0, border: tc.disabledBorder as UiRgbaV0 },
      hilite: { color: tc.hilite as UiRgbaV0, border: tc.hiliteBorder as UiRgbaV0 },
    };
    return {
      name, parent: w.parent, role: roleOfWindow(w.name), gadget: gadgetOf(w), mouseTrack: w.style.includes('MOUSETRACK'), status: w.status.map(camel),
      rect: [w.rect[0], w.rect[1], w.rect[2] - w.rect[0], w.rect[3] - w.rect[1]],
      label: w.text, tooltip: w.tooltipText, tooltipDelayMs: w.tooltipDelay === null || w.tooltipDelay < 0 ? null : w.tooltipDelay,
      font: effectiveFont(w, templates), textColors,
      draw: { enabled: w.draw.enabled.map(draw), disabled: w.draw.disabled.map(draw), hilite: w.draw.hilite.map(draw) },
      data: dataOf(w.data), headerTemplate: w.headerTemplate,
    };
  });
  return { schema: 'gen.ui-layout/0', id, creationRes: [creationRes[0], creationRes[1]], windows };
}

/** The layout ids the install has (lowercase `.wnd` file stems), sorted. */
export async function listUiLayouts(ctx: SkinBuildContext): Promise<string[]> {
  return [...(await readLayouts(ctx.data.vfs, ctx.data.language)).files.keys()].sort();
}

/** One layout, or null when the install has none by that id. */
export async function buildUiLayout(ctx: SkinBuildContext, id: string): Promise<UiLayoutV0 | null> {
  const { files, templates } = await readLayouts(ctx.data.vfs, ctx.data.language);
  const file = files.get(id.toLowerCase());
  return file === undefined ? null : layoutOfFile(id.toLowerCase(), file, templates);
}

/** What the layouts draw and say: the image names (`NoImage` excluded, first spelling kept) and the text labels, for the image keep-set and the strings. */
export async function layoutNeeds(vfs: Vfs, language: string): Promise<{ images: string[]; labels: string[]; /** The install has `.wnd` layouts: the original UI is being imported, so the images and strings its code draws and sets are wanted too. */ fromLayouts: boolean }> {
  const { files } = await readLayouts(vfs, language);
  const images = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const file of files.values()) {
    for (const w of flattenWnd(file)) {
      for (const list of [w.draw.enabled, w.draw.disabled, w.draw.hilite, ...Object.values(w.partDraw)]) {
        for (const e of list) if (e.image !== null && !images.has(e.image.toLowerCase())) images.set(e.image.toLowerCase(), e.image);
      }
      for (const l of [w.text, w.tooltipText]) if (l !== null && !labels.has(l.toLowerCase())) labels.set(l.toLowerCase(), l);
    }
  }
  return { images: [...images.values()].sort(), labels: [...labels.values()].sort(), fromLayouts: files.size > 0 };
}
