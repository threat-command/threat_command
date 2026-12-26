// The look inventory scan on a synthetic install, and its diff (Look milestone phase 0, packages/importer/src/skin/inventory/look.ts).
import { describe, expect, it } from 'vitest';
import { diffLookInventory, renderLookInventory } from '../../src/skin/inventory/look';
import type { LookInventory } from '../../src/skin/inventory/look';

const inv = (over: Partial<LookInventory> = {}): LookInventory => ({
  schema: 'gen.look-inventory/0', generator: 'test', profile: 'stock',
  headline: { particleSystems: 2, fxLists: 1, damageFx: 1, drawModuleTypes: 1, shadowTypes: 1, wndFiles: 1, wndWindows: 3, wndImages: 2, musicTracks: 4 },
  items: [{ section: 'particles', item: 'ParticleSystem templates', count: 2, owner: 'A', carried: 'not carried' }, { section: 'ui', item: '.wnd files', count: 1, owner: 'C', carried: 'partly' }],
  ...over,
});

describe('diffLookInventory', () => {
  it('equal inventories have no differences', () => {
    expect(diffLookInventory(inv(), inv())).toEqual([]);
  });

  it('names a count that moved, an item that appeared, an item that vanished, an owner change and a headline change', () => {
    const fresh = inv({
      headline: { ...inv().headline, particleSystems: 1 },
      items: [{ section: 'particles', item: 'ParticleSystem templates', count: 1, owner: 'A', carried: 'not carried' }, { section: 'ui', item: '.wnd files', count: 1, owner: 'D', carried: 'partly' }, { section: 'fx', item: 'FXList templates', count: 9, owner: 'A', carried: 'not carried' }],
    });
    expect(diffLookInventory(inv(), fresh)).toEqual([
      'particles: ParticleSystem templates: 2 became 1',
      'ui: .wnd files: owner C became D',
      'new item fx: FXList templates = 9',
      'headline particleSystems: 2 became 1',
    ]);
    expect(diffLookInventory(fresh, inv())).toContain('item gone fx: FXList templates (was 9)');
  });
});

describe('renderLookInventory', () => {
  it('writes names and counts only: a table per section with owner and carried, and JSON that round-trips', () => {
    const { markdown, json } = renderLookInventory(inv());
    expect(markdown).toContain('## particles');
    expect(markdown).toContain('| ParticleSystem templates | 2 | A | not carried |');
    expect(markdown).toContain('particle systems 2 · FX lists 1');
    expect(JSON.parse(json)).toEqual(inv());
    expect(json.endsWith('}\n')).toBe(true);
  });
});
