// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/ui/schemes.json` (gen.ui-schemes/0): the 14 control bar schemes of ControlBarScheme.ini and the shell scheme of ShellMenuScheme.ini.
// ControlBarScheme.cpp / ShellMenuScheme.cpp read these as `Key value` lines inside `ControlBarScheme <Name> ... End`; the keys below are the stock ones, and an unknown key is an error.
import type { Vfs } from '@threat-command/formats';
import type { UiRgbaV0, UiSchemeButtonV0, UiSchemeColorRoleV0, UiSchemeImageRoleV0, UiSchemeRectRoleV0, UiSchemeV0, UiSchemesV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';

const IMAGE_KEYS: Readonly<Record<string, UiSchemeImageRoleV0>> = {
  queuebuttonimage: 'queueButton', righthudimage: 'rightHud', genbarbuttonin: 'genBarIn', genbarbuttonon: 'genBarOn', expbarforegroundimage: 'expBarForeground', genarrow: 'genArrow',
  commandmarkerimage: 'commandMarker', powerpurchaseimage: 'powerPurchase', togglebuttonupin: 'toggleUpIn', togglebuttonupon: 'toggleUpOn', togglebuttonuppushed: 'toggleUpPushed',
  togglebuttondownin: 'toggleDownIn', togglebuttondownon: 'toggleDownOn', togglebuttondownpushed: 'toggleDownPushed',
};
const COLOR_KEYS: Readonly<Record<string, UiSchemeColorRoleV0>> = {
  commandbarbordercolor: 'commandBarBorder', buildupclockcolor: 'buildUpClock', buttonborderbuildcolor: 'buttonBorderBuild', buttonborderactioncolor: 'buttonBorderAction',
  buttonborderupgradecolor: 'buttonBorderUpgrade', buttonbordersystemcolor: 'buttonBorderSystem',
};
/** The scheme's own buttons: `<Prefix>ButtonEnable | ButtonHightlited (sic) | ButtonPushed | ButtonDisabled`. */
const BUTTON_PREFIX: Readonly<Record<string, UiSchemeButtonV0>> = {
  options: 'options', idleworker: 'idleWorker', buddy: 'buddy', beacon: 'beacon', general: 'general', uattack: 'uAttack', minmax: 'minMax',
};
const BUTTON_STATE: Readonly<Record<string, 'enabled' | 'highlighted' | 'pushed' | 'disabled'>> = {
  buttonenable: 'enabled', buttonhightlited: 'highlighted', buttonhighlighted: 'highlighted', buttonpushed: 'pushed', buttondisabled: 'disabled',
};
const RECT_PREFIX: Readonly<Record<string, UiSchemeRectRoleV0>> = {
  minmax: 'minMax', general: 'general', uattack: 'uAttack', options: 'options', worker: 'worker', chat: 'chat', beacon: 'beacon', powerbar: 'powerBar', money: 'money',
};

const num = (s: string | undefined, line: string): number => {
  const v = Number.parseInt(s ?? '', 10);
  if (!Number.isFinite(v)) throw new Error(`ControlBarScheme: cannot read a number in "${line}"`);
  return v;
};
/** `X:12 Y:34` (any two labelled numbers) as [12, 34]. */
const pair = (rest: string, line: string): [number, number] => {
  const m = [...rest.matchAll(/[A-Za-z]+:\s*(-?\d+)/g)];
  return [num(m[0]?.[1], line), num(m[1]?.[1], line)];
};
const rgba = (rest: string, line: string): UiRgbaV0 => {
  const g = (k: string): number => num(new RegExp(`${k}:\\s*(-?\\d+)`).exec(rest)?.[1], line);
  return [g('R'), g('G'), g('B'), g('A')];
};

const byId = (a: UiSchemeV0, b: UiSchemeV0): number => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0);

/** The `ControlBarScheme` blocks of one ControlBarScheme.ini (later definitions of a name replace earlier ones, as the game's overwrite load does). */
export function parseControlBarSchemes(text: string): UiSchemeV0[] {
  const out = new Map<string, UiSchemeV0>();
  let cur: UiSchemeV0 | null = null;
  let part: { image: string; position: [number, number]; size: [number, number]; layer: number } | null = null;
  const ul = new Map<string, [number, number]>();
  const lr = new Map<string, [number, number]>();
  const finish = (): void => {
    if (cur === null) return;
    for (const [k, role] of Object.entries(RECT_PREFIX)) {
      const a = ul.get(k);
      const b = lr.get(k);
      if (a !== undefined && b !== undefined) cur.rects.push({ role, rect: [a[0], a[1], b[0] - a[0], b[1] - a[1]] });
    }
    out.set(cur.id.toLowerCase(), cur);
    cur = null;
    ul.clear(); lr.clear();
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (line === '') continue;
    const m = /^(\S+)\s*(.*)$/.exec(line);
    if (m === null) continue;
    const key = (m[1] as string).toLowerCase();
    const rest = (m[2] as string).trim();
    if (key === 'controlbarscheme') {
      finish();
      cur = { id: rest, kind: 'controlBar', side: null, creationRes: [800, 600], images: [], colors: [], buttons: [], rects: [], parts: [] };
      continue;
    }
    if (cur === null) continue;
    if (part !== null) {
      if (key === 'position') part.position = pair(rest, line);
      else if (key === 'size') part.size = pair(rest, line);
      else if (key === 'imagename') part.image = rest;
      else if (key === 'layer') part.layer = num(rest, line);
      else if (key === 'end') { cur.parts.push(part); part = null; }
      else throw new Error(`ControlBarScheme ${cur.id}: unknown ImagePart key "${m[1]}"`);
      continue;
    }
    if (key === 'end') { finish(); continue; }
    if (key === 'imagepart') { part = { image: '', position: [0, 0], size: [0, 0], layer: 0 }; continue; }
    if (key === 'screencreationres') { cur.creationRes = pair(rest, line); continue; }
    if (key === 'side') { cur.side = rest; continue; }
    const img = IMAGE_KEYS[key];
    if (img !== undefined) { cur.images.push({ role: img, image: rest }); continue; }
    const col = COLOR_KEYS[key];
    if (col !== undefined) { cur.colors.push({ role: col, rgba: rgba(rest, line) }); continue; }
    const corner = /^(.+?)(ul|lr)$/.exec(key);
    if (corner !== null && RECT_PREFIX[corner[1] as string] !== undefined) {
      (corner[2] === 'ul' ? ul : lr).set(corner[1] as string, pair(rest, line));
      continue;
    }
    const btn = /^(options|idleworker|buddy|beacon|general|uattack|minmax)(button\w+)$/.exec(key);
    const state = btn === null ? undefined : BUTTON_STATE[btn[2] as string];
    if (btn !== null && state !== undefined) {
      const id = BUTTON_PREFIX[btn[1] as string] as UiSchemeButtonV0;
      let b = cur.buttons.find((x) => x.button === id);
      if (b === undefined) { b = { button: id, enabled: null, highlighted: null, pushed: null, disabled: null }; cur.buttons.push(b); }
      b[state] = rest;
      continue;
    }
    throw new Error(`ControlBarScheme ${cur.id}: unknown key "${m[1]}"`);
  }
  finish();
  return [...out.values()].sort(byId);
}

/** ShellMenuScheme.ini: `ShellMenuScheme <Name> ... ImagePart ... End ... End` (stock has one scheme and no parts). */
export function parseShellMenuSchemes(text: string): UiSchemeV0[] {
  const out: UiSchemeV0[] = [];
  let cur: UiSchemeV0 | null = null;
  let part: { image: string; position: [number, number]; size: [number, number]; layer: number } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (line === '') continue;
    const m = /^(\S+)\s*(.*)$/.exec(line);
    if (m === null) continue;
    const key = (m[1] as string).toLowerCase();
    const rest = (m[2] as string).trim();
    if (key === 'shellmenuscheme') { cur = { id: rest, kind: 'shellMenu', side: null, creationRes: [800, 600], images: [], colors: [], buttons: [], rects: [], parts: [] }; continue; }
    if (cur === null) continue;
    if (key === 'imagepart') { part = { image: '', position: [0, 0], size: [0, 0], layer: 0 }; continue; }
    if (key === 'linepart') { part = null; continue; }
    if (part !== null) {
      if (key === 'position') part.position = pair(rest, line);
      else if (key === 'size') part.size = pair(rest, line);
      else if (key === 'imagename') part.image = rest;
      else if (key === 'end') { cur.parts.push({ ...part, layer: cur.parts.length }); part = null; }
      continue;
    }
    if (key === 'end') { out.push(cur); cur = null; }
  }
  return out.sort(byId);
}

export async function readUiSchemes(vfs: Vfs): Promise<UiSchemesV0> {
  const read = async (path: string): Promise<string> => (vfs.get(path) === undefined ? '' : new TextDecoder('latin1').decode(await vfs.read(path)));
  // the game loads Data\INI\Default\X.ini and then Data\INI\X.ini over it
  const bar = new Map<string, UiSchemeV0>();
  for (const p of ['data/ini/default/controlbarscheme.ini', 'data/ini/controlbarscheme.ini']) for (const s of parseControlBarSchemes(await read(p))) bar.set(s.id.toLowerCase(), s);
  const shell = new Map<string, UiSchemeV0>();
  for (const p of ['data/ini/default/shellmenuscheme.ini', 'data/ini/shellmenuscheme.ini']) for (const s of parseShellMenuSchemes(await read(p))) shell.set(s.id.toLowerCase(), s);
  return { schema: 'gen.ui-schemes/0', schemes: [...bar.values(), ...shell.values()].sort(byId) };
}

export const buildUiSchemes = (ctx: SkinBuildContext): Promise<UiSchemesV0> => readUiSchemes(ctx.data.vfs);

/** Image names the schemes draw (for the image keep-set). */
export function schemeImages(doc: UiSchemesV0): string[] {
  const names = new Set<string>();
  for (const s of doc.schemes) {
    for (const i of s.images) names.add(i.image);
    for (const b of s.buttons) for (const n of [b.enabled, b.highlighted, b.pushed, b.disabled]) if (n !== null) names.add(n);
    for (const p of s.parts) if (p.image !== '') names.add(p.image);
  }
  return [...names];
}
