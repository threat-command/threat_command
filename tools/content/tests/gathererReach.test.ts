// A 2050 gatherer must reach the next dock when its own runs dry: on generated maps of every size and player count the next dock stands up to 1,440 away (measured, six seeds each). Zero Hour's 700
// left three Ferries idle for minutes in a 1v1 on a size L map (report 20261029-171442).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const rules = JSON.parse(readFileSync('content/packs/u2050-rules/rules/objects.json', 'utf8')) as { entries: { id: string; components: { type: string; config?: { supplyWarehouseScanDistance?: number } }[] }[] };

describe('2050 gatherers', () => {
  it('search 2000 units for a dock, every one of them', () => {
    const gatherers = rules.entries.flatMap((e) => e.components.filter((c) => c.config?.supplyWarehouseScanDistance !== undefined).map((c) => c.config?.supplyWarehouseScanDistance));
    expect(gatherers.length).toBeGreaterThanOrEqual(4);
    expect(gatherers.every((d) => d === 2000)).toBe(true);
  });
});
