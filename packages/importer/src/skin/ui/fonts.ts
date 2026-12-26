// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/ui/fonts.json` (gen.ui-fonts/0): every (face, size, bold) a window of the layouts is drawn with, each with a CSS stack (decision L-S3: system faces by name, no font file, never committed).
// A window's font is its header template's when it names one, else its FONT line, so both are listed (the FONT lines alone are 24 variants in stock; the templates add the rest).
// `Language.ini` gives `ResolutionFontAdjustment` and `UnicodeFontName`.
import { flattenWnd } from '@threat-command/formats';
import type { UiFontV0, UiFontsV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';
import { effectiveFont, readLayouts } from './wnd';

/** CSS stacks by lower-case face. A face with no entry gets itself first and the generic family last. */
const STACKS: Readonly<Record<string, string>> = {
  // EA has no "Generals" font file: `FontCharsClass::Create_GDI_Font` (WW3D2 render2dsentence.cpp 1515-1531) swaps the face for Arial and forces the average character width to 0.40 of
  // the cell height (`fontWidth = -font_height * 0.40f`), so the stack is Arial's and a renderer squeezes it (WP-D draws it at 0.907 width). Decision L-S3.
  generals: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  'arial unicode ms': '"Arial Unicode MS", Arial, "Helvetica Neue", Helvetica, sans-serif',
  'times new roman': '"Times New Roman", Times, Georgia, serif',
  'courier new': '"Courier New", Courier, monospace',
  courier: 'Courier, "Courier New", monospace',
  fixedsys: 'Fixedsys, "Courier New", Courier, monospace',
  tahoma: 'Tahoma, Verdana, "Helvetica Neue", sans-serif',
  verdana: 'Verdana, Tahoma, "Helvetica Neue", sans-serif',
};

export function cssStackOf(face: string): string {
  const known = STACKS[face.toLowerCase()];
  if (known !== undefined) return known;
  return /mono|courier|fixed|consolas/i.test(face) ? `"${face}", "Courier New", monospace` : `"${face}", Arial, "Helvetica Neue", sans-serif`;
}

/** `Language.ini`: `UnicodeFontName = "Arial Unicode MS"` and `ResolutionFontAdjustment = 0.7`. */
export function parseLanguageIni(text: string): { resolutionFontAdjustment: number; unicodeFont: string | null } {
  let adjust = 0.7;
  let unicode: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').replace(/;.*$/, '').trim();
    const m = /^(\w+)\s*=\s*(.+)$/.exec(line);
    if (m === null) continue;
    const v = (m[2] as string).trim().replace(/^"|"$/g, '');
    if ((m[1] as string).toLowerCase() === 'resolutionfontadjustment') adjust = Number.parseFloat(v);
    else if ((m[1] as string).toLowerCase() === 'unicodefontname') unicode = v;
  }
  return { resolutionFontAdjustment: Number.isFinite(adjust) ? adjust : 0.7, unicodeFont: unicode };
}

export async function buildUiFonts(ctx: SkinBuildContext): Promise<UiFontsV0> {
  const { vfs, language } = ctx.data;
  const { files, templates } = await readLayouts(vfs, language);
  const seen = new Map<string, UiFontV0>();
  const add = (face: string, size: number, bold: boolean): void => {
    seen.set(`${face.toLowerCase()}|${size}|${bold ? 1 : 0}`, { face, size, bold, css: cssStackOf(face) });
  };
  for (const file of files.values()) {
    for (const w of flattenWnd(file)) {
      if (w.font !== null) add(w.font.face, w.font.size, w.font.bold);
      const f = effectiveFont(w, templates);
      if (f !== null) add(f.face, f.size, f.bold);
    }
  }
  const path = [`data/${language.toLowerCase()}/language.ini`, 'data/english/language.ini'].find((p) => vfs.get(p) !== undefined);
  const lang = path === undefined ? { resolutionFontAdjustment: 0.7, unicodeFont: null } : parseLanguageIni(new TextDecoder('latin1').decode(await vfs.read(path)));
  const fonts = [...seen.values()].sort((a, b) => (a.face.toLowerCase() < b.face.toLowerCase() ? -1 : a.face.toLowerCase() > b.face.toLowerCase() ? 1 : a.size - b.size || Number(a.bold) - Number(b.bold)));
  return { schema: 'gen.ui-fonts/0', fonts, resolutionFontAdjustment: lang.resolutionFontAdjustment, unicodeFont: lang.unicodeFont };
}
