// `?pack=<url>` opens a prebuilt pack: units.json and bindings.json at the pack root, read through a
// PackSource. These tests drive the same function with an in-memory pack.
import { describe, expect, it } from 'vitest';
import { MemoryPackSource, stableJson } from '@threat-command/packs';
import { openPackSource } from '@threat-command/client/data/unitSource';
import { buildStubPack, STUB_UNIT_ID } from '../src/dev/stubPack';

const enc = new TextEncoder();

/** The stub skin pack with its catalog written next to it, the layout a unit pack uses. */
function packWithCatalog(): MemoryPackSource {
  const stub = buildStubPack();
  const pack = stub.skin as MemoryPackSource;
  pack.set('units.json', enc.encode(stableJson(stub.units)));
  pack.set('bindings.json', enc.encode(stableJson(stub.bindings)));
  return pack;
}

describe('openPackSource', () => {
  it('lists the units and loads a unit from a pack root', async () => {
    const source = await openPackSource('test', packWithCatalog());
    const units = await source.units();
    expect(units.units.map((u) => u.id)).toContain(STUB_UNIT_ID);
    const loaded = await source.load(STUB_UNIT_ID);
    expect(loaded.visualStates.id).toBe(STUB_UNIT_ID);
    expect(loaded.visualStates.parts.length).toBeGreaterThan(0);
  });

  it('names the missing file when the pack has no catalog', async () => {
    const pack = packWithCatalog();
    const bare = new MemoryPackSource([['bindings.json', await pack.read('bindings.json')]]);
    await expect(openPackSource('bare', bare)).rejects.toThrow(/cannot read units\.json/);
  });

  it('says so when the URL serves an HTML page instead of the catalog', async () => {
    const pack = packWithCatalog();
    pack.set('units.json', enc.encode('<!doctype html><title>index</title>'));
    await expect(openPackSource('html', pack)).rejects.toThrow(/got an HTML page instead of JSON/);
  });

  it('rejects an invalid catalog', async () => {
    const pack = packWithCatalog();
    pack.set('units.json', enc.encode(JSON.stringify({ schema: 'gen.units/0', factions: [], units: [{ id: 'x' }] })));
    await expect(openPackSource('bad', pack)).rejects.toThrow(/invalid units/);
  });
});
