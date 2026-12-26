// Validators for the skin UI documents (docs/formats/ui.md). Described once as tables in mapSchema.ts' vocabulary; the same
// tables render the JSON Schema files (UI_SCHEMA_FILES) and tests/uiSchema.test.ts keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, nstr, obj, oneOf, render, str, tuple } from './mapSchema';
import type { T } from './mapSchema';
import type { UiCameosV0, UiImagesV0, UiMultiplayerV0, UiStringsV0 } from './ui';
import type { ValidationIssue, ValidationResult } from './validate';

export const UI_CAMEO_KINDS = ['objects', 'upgrades', 'commands'] as const;
const nonEmpty: T = { k: 'str', nonEmpty: true };

export const UI_IMAGES_TYPE: T = obj({
  schema: lit('gen.ui-images/0'),
  atlases: arr(nonEmpty),
  images: arr(obj({ name: nonEmpty, atlas: nonEmpty, rect: tuple(int(0), int(0), int(1), int(1)), rotated: bool })),
});

export const UI_CAMEOS_TYPE: T = obj({
  schema: lit('gen.ui-cameos/0'),
  cameos: arr(obj({
    kind: oneOf(...UI_CAMEO_KINDS), id: nonEmpty, buttonImage: nstr, selectPortrait: nstr, upgradeCameos: arr(nonEmpty), textLabel: nstr, descriptLabel: nstr,
  })),
});

const rgb: T = tuple(int(0, 255), int(0, 255), int(0, 255));
export const UI_MULTIPLAYER_TYPE: T = obj({
  schema: lit('gen.ui-multiplayer/0'),
  colors: arr(obj({ id: nonEmpty, rgb, nightRgb: rgb, tooltip: str })),
  startingMoney: arr(obj({ value: int(0), default: bool })),
  settings: obj({
    startCountdownSeconds: int(0), maxBeaconsPerPlayer: int(0), useShroud: bool, showRandomPlayerTemplate: bool, showRandomStartPos: bool, showRandomColor: bool,
  }),
});

export const UI_STRINGS_TYPE: T = obj({
  schema: lit('gen.strings/0'),
  language: nonEmpty,
  strings: arr(obj({ key: nonEmpty, value: str })),
});

/** Schema file name to the type it renders. */
export const UI_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'ui-images.schema.json': { title: 'gen.ui-images/0: mapped images of the skin pack (cameos)', type: UI_IMAGES_TYPE },
  'ui-cameos.schema.json': { title: 'gen.ui-cameos/0: which image each button, object and upgrade draws', type: UI_CAMEOS_TYPE },
  'strings.schema.json': { title: 'gen.strings/0: localized strings of the skin pack', type: UI_STRINGS_TYPE },
  'ui-multiplayer.schema.json': { title: 'gen.ui-multiplayer/0: skirmish colours, starting money and setup settings', type: UI_MULTIPLAYER_TYPE },
};

export function renderUiSchema(file: string): string {
  const entry = UI_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no UI schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

export function validateUiImages(v: unknown): ValidationResult<UiImagesV0> {
  return run<UiImagesV0>(UI_IMAGES_TYPE, v, (d: UiImagesV0, out) => {
    const atlases = new Set<string>();
    d.atlases.forEach((a, i) => {
      if (atlases.has(a)) out.push({ path: `$.atlases[${i}]`, message: `duplicate atlas "${a}"` });
      if (a !== a.toLowerCase()) out.push({ path: `$.atlases[${i}]`, message: 'atlas ids are lowercase' });
      atlases.add(a);
    });
    const names = new Set<string>();
    d.images.forEach((im, i) => {
      if (!atlases.has(im.atlas)) out.push({ path: `$.images[${i}].atlas`, message: `"${im.atlas}" is not listed in atlases` });
      const key = im.name.toLowerCase();
      if (names.has(key)) out.push({ path: `$.images[${i}].name`, message: `duplicate image "${im.name}" (names are case-insensitive)` });
      names.add(key);
    });
  });
}

export function validateUiCameos(v: unknown): ValidationResult<UiCameosV0> {
  return run<UiCameosV0>(UI_CAMEOS_TYPE, v, (d: UiCameosV0, out) => {
    const seen = new Set<string>();
    d.cameos.forEach((c, i) => {
      const key = `${c.kind}:${c.id}`;
      if (seen.has(key)) out.push({ path: `$.cameos[${i}]`, message: `duplicate cameo ${key}` });
      seen.add(key);
    });
  });
}

export function validateUiStrings(v: unknown): ValidationResult<UiStringsV0> {
  return run<UiStringsV0>(UI_STRINGS_TYPE, v, (d: UiStringsV0, out) => {
    const seen = new Set<string>();
    d.strings.forEach((s, i) => {
      if (s.key !== s.key.toLowerCase()) out.push({ path: `$.strings[${i}].key`, message: 'keys are lowercase' });
      if (seen.has(s.key)) out.push({ path: `$.strings[${i}].key`, message: `duplicate key "${s.key}"` });
      seen.add(s.key);
    });
  });
}

export function validateUiMultiplayer(v: unknown): ValidationResult<UiMultiplayerV0> {
  return run<UiMultiplayerV0>(UI_MULTIPLAYER_TYPE, v, (d: UiMultiplayerV0, out) => {
    const ids = new Set<string>();
    d.colors.forEach((c, i) => {
      if (ids.has(c.id)) out.push({ path: `$.colors[${i}].id`, message: `duplicate colour "${c.id}"` });
      ids.add(c.id);
    });
    if (d.startingMoney.filter((m) => m.default).length > 1) out.push({ path: '$.startingMoney', message: 'more than one default choice' });
  });
}
