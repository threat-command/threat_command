import { it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

it('probe', () => {
  const w = u2050World(5) as any;
  const comet = w.make('u2050.Comet', 1, 300, 1000);
  w.run(60);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [comet.id], power: 'u2050.Ability_CometLineRun', pos: { x: 1000, y: 1000 }, to: { x: 1400, y: 1000 } });
  const ev = w.run(400);
  const types = new Map<string, number>();
  for (const e of ev) types.set(e.type, (types.get(e.type) ?? 0) + 1);
  console.log([...types].join(' '));
  for (const e of ev) if (/etonat|ired|ejected/.test(e.type)) console.log(JSON.stringify(e));
});
