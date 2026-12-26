// The skin UI documents (docs/formats/ui.md): the three JSON Schema files are rendered from the validator tables and the
// validators refuse what the format forbids.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UI_SCHEMA_FILES, renderUiSchema, validateUiCameos, validateUiImages, validateUiMultiplayer, validateUiStrings } from '../src/validateUi';

const dir = new URL('../schemas/', import.meta.url);

const images = (): unknown => ({
  schema: 'gen.ui-images/0',
  atlases: ['saui_001'],
  images: [{ name: 'SAPowerPlant', atlas: 'saui_001', rect: [10, 20, 120, 96], rotated: false }],
});
const cameos = (): unknown => ({
  schema: 'gen.ui-cameos/0',
  cameos: [{ kind: 'commands', id: 'zh.Command_X', buttonImage: 'SAPowerPlant', selectPortrait: null, upgradeCameos: [], textLabel: 'CONTROLBAR:X', descriptLabel: null }],
});
const strings = (): unknown => ({ schema: 'gen.strings/0', language: 'English', strings: [{ key: 'controlbar:x', value: 'Power Plant' }] });

describe('UI schema files are rendered from the validator tables', () => {
  it('there are exactly four UI schema files', () => {
    expect(Object.keys(UI_SCHEMA_FILES).sort()).toEqual(['strings.schema.json', 'ui-cameos.schema.json', 'ui-images.schema.json', 'ui-multiplayer.schema.json']);
  });

  for (const file of Object.keys(UI_SCHEMA_FILES)) {
    it(`${file} on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)`, () => {
      const rendered = renderUiSchema(file);
      if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL(file, dir), rendered);
      expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).toEqual(JSON.parse(rendered));
    });
  }

  it('the schema literals are those the documents carry', () => {
    const lit = (f: string): unknown => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).properties.schema.const;
    expect(lit('ui-images.schema.json')).toBe('gen.ui-images/0');
    expect(lit('ui-cameos.schema.json')).toBe('gen.ui-cameos/0');
    expect(lit('strings.schema.json')).toBe('gen.strings/0');
    expect(lit('ui-multiplayer.schema.json')).toBe('gen.ui-multiplayer/0');
  });
});

const multiplayer = (): any => ({
  schema: 'gen.ui-multiplayer/0',
  colors: [{ id: 'ColorGold', rgb: [221, 226, 13], nightRgb: [221, 226, 13], tooltip: 'Color:Gold' }, { id: 'ColorRed', rgb: [255, 0, 0], nightRgb: [255, 0, 0], tooltip: 'Color:Red' }],
  startingMoney: [{ value: 5000, default: false }, { value: 10000, default: true }],
  settings: { startCountdownSeconds: 5, maxBeaconsPerPlayer: 3, useShroud: false, showRandomPlayerTemplate: true, showRandomStartPos: true, showRandomColor: true },
});

describe('validateUiMultiplayer', () => {
  it('accepts a document, rejects a duplicate colour, two defaults and a channel above 255', () => {
    expect(validateUiMultiplayer(multiplayer()).ok).toBe(true);
    const dup = multiplayer();
    dup.colors.push({ ...dup.colors[0] });
    expect(validateUiMultiplayer(dup).errors.map((e) => e.path)).toEqual(['$.colors[2].id']);
    const two = multiplayer();
    two.startingMoney[0].default = true;
    expect(validateUiMultiplayer(two).errors.map((e) => e.path)).toEqual(['$.startingMoney']);
    const hot = multiplayer();
    hot.colors[0].rgb[1] = 256;
    expect(validateUiMultiplayer(hot).ok).toBe(false);
  });
});

describe('UI document validators', () => {
  it('accept well-formed documents', () => {
    expect(validateUiImages(images()).ok).toBe(true);
    expect(validateUiCameos(cameos()).ok).toBe(true);
    expect(validateUiStrings(strings()).ok).toBe(true);
  });

  it('images: an image on an unlisted atlas is refused', () => {
    const d = images() as { images: { atlas: string }[] };
    d.images[0]!.atlas = 'other';
    const r = validateUiImages(d);
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.path)).toContain('$.images[0].atlas');
  });

  it('images: names are unique ignoring case, rectangles have a size, atlas ids are lowercase', () => {
    const dup = images() as { images: unknown[] };
    dup.images.push({ name: 'sapowerplant', atlas: 'saui_001', rect: [0, 0, 5, 5], rotated: false });
    expect(validateUiImages(dup).errors.map((e) => e.message).join()).toContain('duplicate image');
    const flat = images() as { images: { rect: number[] }[] };
    flat.images[0]!.rect = [0, 0, 0, 5];
    expect(validateUiImages(flat).ok).toBe(false);
    const upper = images() as { atlases: string[]; images: { atlas: string }[] };
    upper.atlases = ['SAUI_001'];
    upper.images[0]!.atlas = 'SAUI_001';
    expect(validateUiImages(upper).errors.map((e) => e.message).join()).toContain('lowercase');
  });

  it('cameos: a duplicate (kind, id) and an unknown kind are refused', () => {
    const d = cameos() as { cameos: unknown[] };
    d.cameos.push({ ...(d.cameos[0] as object) });
    expect(validateUiCameos(d).errors.map((e) => e.message).join()).toContain('duplicate cameo');
    const k = cameos() as { cameos: { kind: string }[] };
    k.cameos[0]!.kind = 'weapons';
    expect(validateUiCameos(k).ok).toBe(false);
  });

  it('strings: keys are lowercase and unique', () => {
    const d = strings() as { strings: { key: string; value: string }[] };
    d.strings.push({ key: 'controlbar:x', value: 'again' });
    expect(validateUiStrings(d).errors.map((e) => e.message).join()).toContain('duplicate key');
    d.strings = [{ key: 'ControlBar:X', value: 'v' }];
    expect(validateUiStrings(d).errors.map((e) => e.message).join()).toContain('lowercase');
  });
});
