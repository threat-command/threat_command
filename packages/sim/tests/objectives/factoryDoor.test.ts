// The war factory on the real 2050 rules: units leave by the model's door. The exit point is not typed: it is the model's EXIT01 node (`muzzles.json` `exits`, `npm run content -- exits`) drawn at the
// binding's scale (`unit-bindings.json` `exit` and `scale`), and the build writes it to the factory's exit component. A release puts each unit down at that point, on the door side of the footprint.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';

const REPO = fileURLToPath(new URL('../../../..', import.meta.url));
const FACTORY = 'u2050.obj.WarFactory';
const PERIOD = 60 * 30;

interface Binding { scale: number; offset?: [number, number, number]; exit?: { node: string; at: [number, number, number] } }
const binding = (JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/unit-bindings.json'), 'utf8')) as { bindings: Record<string, Binding> }).bindings[FACTORY]!;

/** The model's own shift (`offset`, model units): the hall is centred on the footprint and the apron and door stand in front of it. */
const offset = binding.offset ?? [0, 0, 0];

describe('the war factory door', () => {
  it('has its exit point from the model\'s EXIT01 at the drawn scale and offset, and the exit component uses it', () => {
    expect(binding.exit?.node).toBe('EXIT01');
    const [mx, , mz] = binding.exit!.at;
    const g = u2050World(3);
    const f = g.make(FACTORY, 1, 1500, 1500);
    const cfg = (f.template.components as { key: string; config?: { unitCreatePoint?: { x: number; y: number } } }[] | undefined)?.find((c) => c.key === 'exit')?.config;
    expect(cfg?.unitCreatePoint?.x).toBeCloseTo((mx + (offset[0] as number)) * binding.scale, 1); // the model's x runs along the heading
    expect(cfg?.unitCreatePoint?.y).toBeCloseTo(-(mz + (offset[2] as number)) * binding.scale, 1); // the model's z is to the right, the sim's y to the left
  });

  it('a released unit appears at the door, on the apron in front of the hall, on the line of the door', () => {
    const g = u2050World(3);
    const f = g.make(FACTORY, 1, 1500, 1500);
    g.run(PERIOD + 1);
    const made = g.world.objects().filter((o: SimObject) => o.producer === f.id);
    expect(made.map((o) => o.template.id.replace('u2050.', '')).sort()).toEqual(['Dart', 'Warden', 'Warden']);
    const [mx, , mz] = binding.exit!.at;
    const door = { x: f.pos.x + (mx + (offset[0] as number)) * binding.scale, y: f.pos.y - (mz + (offset[2] as number)) * binding.scale };
    const front = (f.template.geometry as { majorRadius: number }).majorRadius; // the hall's front edge, from the centre
    // the exit node stands at the front of the open apron, about 25 units beyond the hall's front edge (the apron is ground, not footprint): the unit stands there, on the door's line
    const first = made[0]!;
    expect(first.pos.y).toBeCloseTo(door.y, 0);
    expect(first.pos.x - f.pos.x).toBeGreaterThanOrEqual(front);
    expect(first.pos.x - f.pos.x).toBeLessThan(front + 40);
    // every unit is out on the apron in front of the hall and close to the door
    for (const u of made) {
      expect(u.pos.x - f.pos.x).toBeGreaterThanOrEqual(front);
      expect(Math.hypot(u.pos.x - door.x, u.pos.y - door.y)).toBeLessThan(40);
    }
  });
});
