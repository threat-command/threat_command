// The editor's map generator offered only Temperate while the skirmish setup offers Arid too. The screen offers both, and the editor's palette (the fixture's, with the
// 2050 content's props) can generate either.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { generateMap } from '@threat-command/mapkit';
import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import { withWorldProps } from '../../src/editor/roadTypes';
import { GenerateScreen } from '../../src/editor/ui/generateScreen';
import { defaultForm, settingsOf } from '../../src/editor/ui/generate';
import { installFakeDom, type FakeElement } from '../theme2050/fakeDom';

const doc = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../../../../content/maps/${path}.json`, import.meta.url), 'utf8')) as T;
const palette = withWorldProps(doc<MapPaletteV0>('palettes/fixture'), doc<MapPaletteV0>('palettes/u2050'));

let restore = (): void => undefined;
afterEach(() => restore());

describe('the biome of a map made in the editor', () => {
  it('can be chosen: Temperate or Arid, with the arid one drier', async () => {
    const dom = installFakeDom();
    restore = dom.restore;
    const asked: MapGenSettingsV0[] = [];
    const screen = new GenerateScreen({ state: () => ({ biome: 'generic.temperate', mapId: 'm', revision: 0, generatedFrom: null }), api: { newMap: async (s: MapGenSettingsV0) => void asked.push(s), preview: async () => null } } as never, () => undefined);
    screen.open();
    const root = screen.el as unknown as FakeElement;
    const choices = (): FakeElement[] => root.querySelectorAll('[data-opt="biome"]');
    expect(choices().map((c) => c.textContent)).toEqual(['Temperate', 'Arid']);
    (choices()[1] as FakeElement).fire('click');
    expect(choices().map((c) => c.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    await new Promise((r) => setTimeout(r, 500)); // the preview runner waits for the settings to settle
    expect(asked.at(-1)).toMatchObject({ biome: 'u2050.arid', waterAmount: 12 });
  });

  it('generates with the editor\'s palette, which still starts on its own biome', () => {
    expect(palette.biomes[0]).toBe('generic.temperate');
    const settings = settingsOf(defaultForm(7, 'u2050.arid'));
    const made = generateMap({ settings, palette, biome: doc<MapBiomeV0>('biomes/u2050.arid') });
    expect((made.doc as { meta: { biome: string } }).meta.biome).toBe('u2050.arid');
  }, 60_000);
});
