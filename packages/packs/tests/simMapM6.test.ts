// gen.sim-map/0 gains optional `areas` and waypoint `labels` / `links` in Milestone 6 (additive: older files stay valid).
import { describe, expect, it } from 'vitest';
import { validateSimMap } from '../src/simMap';

type Doc = Record<string, any>;
const file = (): Doc => ({
  schema: 'gen.sim-map/0', id: 'm', recipe: { kind: 'flat', cells: [20, 20], height: 0 },
  waypoints: [
    { name: 'Center1a', pos: [10, 10, 0], labels: ['Center1'], links: ['Center1b'] },
    { name: 'Center1b', pos: [90, 90, 0], labels: ['Center1'], biDirectional: true },
  ],
  areas: [{ name: 'InnerPerimeter1', points: [[0, 0], [50, 0], [50, 50]] }, { name: 'Lake', points: [[0, 0], [5, 0], [5, 5]], water: true, river: false }],
});
const errors = (d: Doc): string[] => validateSimMap(d).errors.map((e) => e.path);

describe('gen.sim-map/0 with areas and path waypoints', () => {
  it('validates', () => expect(validateSimMap(file())).toMatchObject({ ok: true, errors: [] }));

  it('a file without any of the additions still validates', () => {
    const d = file();
    delete d.areas;
    d.waypoints = [{ name: 'p', pos: [1, 2, 3] }];
    expect(validateSimMap(d).ok).toBe(true);
  });

  it('rejects bad areas', () => {
    const d = file();
    d.areas.push({ name: 'InnerPerimeter1', points: [[0, 0], [1, 1], [2, 2]] });
    d.areas.push({ name: 'Thin', points: [[0, 0], [1, 1]] });
    d.areas.push({ name: '', points: [[0, 0], [1, 1], [2, 2]] });
    d.areas.push({ name: 'Wet', points: [[0, 0], [1, 1], [2, 2]], water: 'yes' });
    expect(errors(d)).toEqual(expect.arrayContaining(['areas[2].name', 'areas[3].points', 'areas[4].name', 'areas[5].water']));
  });

  it('rejects labels that are not strings and a link to a waypoint that does not exist', () => {
    const d = file();
    d.waypoints[0].labels = [3];
    d.waypoints[1].links = ['Nowhere'];
    d.waypoints[1].biDirectional = 'maybe';
    expect(errors(d)).toEqual(expect.arrayContaining(['waypoints[0].labels', 'waypoints[1].links[0]', 'waypoints[1].biDirectional']));
  });
});
