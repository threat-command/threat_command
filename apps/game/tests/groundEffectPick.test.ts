// Burning ground is an object, and the page took every live object for clickable: a box round a squad took "30 x Kiln burning ground" with it, and a click on a block under fire picked the fire.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';
import { boxSelect, pickObject } from '../src/input/selection';
import type { Pickable } from '../src/input/selection';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const entries = JSON.parse(readFileSync(`${root}/content/packs/u2050-rules/rules/objects.json`, 'utf8')).entries as { id: string; kinds: string[] }[];
const kindsOf = (id: string): string[] => entries.find((e) => e.id === id)!.kinds;

/** `App.pickables` over objects all standing on one spot, seen straight down. */
function pickablesOf(templates: [id: number, template: string, owner: number][]): Pickable[] {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const app = Object.assign(Object.create(App.prototype) as object, {
    gs: { transform: () => identity, width: 200, height: 200 },
    units: { worldPoint: () => ({ x: 0, y: 0, z: 0 }), baseOf: () => null, drawnOutline: () => null },
    client: {
      store: { cur: new Map(templates.map(([id, template, owner]) => [id, { id, template, owner, x: 0, y: 0, z: 0, selectable: true }])) },
      catalog: { get: (t: string) => ({ kinds: kindsOf(t), garrisonMax: 0, geometry: {} }) },
    },
  }) as unknown as App;
  return app.pickables();
}

describe('ground effects are not picked', () => {
  it('a box takes the tank and not the fire under it, and a click goes through the fire to the block', () => {
    const items = pickablesOf([[1, 'u2050.Field_KilnBurnField', 1], [2, 'u2050.Field_Slag', 1], [3, 'u2050.Brand', 1], [4, 'u2050.garrison.CivWarehouse', 0]]);
    expect(items.map((i) => i.id)).toEqual([3, 4]);
    expect(boxSelect(items.filter((i) => i.owner === 1), { x0: 0, y0: 0, x1: 200, y1: 200 })).toEqual([3]);
    const underFire = pickablesOf([[1, 'u2050.Field_KilnBurnField', 1], [4, 'u2050.garrison.CivWarehouse', 0]]);
    expect(pickObject(underFire, 100, 100, 30)).toBe(4);
  });
});
