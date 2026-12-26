// A core 2050 map opened in the editor as a copy must keep its supply: the editor's check and test game know the editor palette's templates, and the core maps are drawn with the
// world's (`u2050.SupplyDock`), so a fresh copy said "The map places no supply site" and could not be test-played.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { useEditorTemplates, withWorldProps } from '../../src/editor/roadTypes';

describe('opening a core map in the editor', () => {
  it('names its supply sites with the editor palette\'s template', () => {
    const doc = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../content/maps/core/calder-ford/map.json', import.meta.url)), 'utf8')) as { objects: { template: string }[] };
    const world = loadPalette('u2050');
    const editor = withWorldProps(loadPalette('fixture'), world);
    const others = doc.objects.filter((o) => o.template !== 'u2050.SupplyDock').map((o) => o.template);
    useEditorTemplates(doc.objects, editor, world);
    expect(doc.objects.filter((o) => o.template === 'fx.SupplyDock')).toHaveLength(10);
    expect(doc.objects.filter((o) => o.template !== 'fx.SupplyDock').map((o) => o.template)).toEqual(others);
  });
});
