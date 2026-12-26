import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { realPacks } from '../../../tests/realData';
import { SimHost } from '../src/sim/simHost';
import type { FromSim } from '../src/sim/protocol';

const real = realPacks({ label: 'stock unit records independence', need: ['zh-rules/rules/objects.json'] });

it.skipIf(real.skip)('stock Zero Hour receives neither faction markings nor per-unit HUD or checkpoint records', () => {
  expect(real.have, real.reason).toBe(true);
  const files = Object.fromEntries(readdirSync(real.path('zh-rules/rules')).filter((f) => f.endsWith('.json'))
    .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(real.path('zh-rules/rules', f), 'utf8'))]));
  const posted: FromSim[] = [];
  const host = new SimHost({ now: () => 0 }, (m) => { posted.push(m); });
  host.handle({ t: 'init', setup: { kind: 'rules', rulesPack: 'zh-rules', files, seed: 42,
    spawns: [{ template: 'zh.AmericaTankCrusader', x: 300, y: 300, yawDeg: 0, owner: 1 }] } });
  host.stepOnce();
  host.handle({ t: 'select', ids: [1] });
  host.handle({ t: 'save', id: 1 });
  expect(posted.filter((p) => p.t === 'error')).toEqual([]);
  const ready = posted.find((p) => p.t === 'ready');
  expect(ready?.catalog.some((t) => t.id === 'zh.AmericaTankCrusader')).toBe(true);
  expect(ready?.catalog.some((t) => t.veteranFaction !== undefined)).toBe(false);
  const unit = posted.filter((p) => p.t === 'ui').at(-1)?.ui.inspect[0];
  expect(unit?.id).toBe(1);
  expect(unit).not.toHaveProperty('kills');
  const doc = JSON.parse(posted.find((p) => p.t === 'save')!.state.checkpoint!);
  expect(doc.host.stats.seen).toContainEqual([1, { owner: 1, cls: 'unit' }]);
  expect(doc.host.stats).not.toHaveProperty('credits');
});
