// The originality check (tools/content/originality.ts, docs/plans/2050-originality.md §6 step 1). Synthetic inputs only: no Zero Hour data is in these tests. The last block runs on a
// local rules import of the install when there is one, and is skipped otherwise.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ZH_RULES, originality, repoInput, report, zhCostsFrom, type OriginalityInput } from '../originality';

const base = (over: Partial<OriginalityInput> = {}): OriginalityInput => ({ objects: [], pairs: {}, zhCost: null, factionDocs: {}, texts: {}, ...over });

describe('originality', () => {
  it('flags a Zero Hour signature component once per object, and not a generic one', () => {
    const f = originality(base({ objects: [
      { id: 'u2050.A', components: [{ type: 'container.overlord' }, { type: 'container.overlord' }, { type: 'stealth' }] },
      { id: 'u2050.B', components: [{ type: 'container.transport' }, { type: 'stealthDetector' }] },
    ] }));
    expect(f).toEqual([{ kind: 'component', where: 'u2050.A', detail: 'container.overlord' }]);
  });

  it('counts a neutral alias as the signature it stands for', () => {
    const f = originality(base({ objects: [{ id: 'u2050.A', components: [{ type: 'container.roofMount' }, { type: 'ai.cargoLifter' }, { type: 'gunshipOrbitDeployment' }, { type: 'container.transport' }] }] }));
    expect(f.map((x) => x.detail)).toEqual(['ai.cargoLifter', 'container.roofMount', 'gunshipOrbitDeployment']);
  });

  it('flags a Zero Hour proper noun inside a token of the shipped rules (the token kind), once per noun and file, and not a neutral name', () => {
    const rulesTexts = {
      'rules/objects.json': '{"type":"container.overlord"} {"type":"slowDeath.battleBus","key":"x"} {"type":"container.roofMount"} {"key":"Leaflet"}',
      'rules/specialPowers.json': '{"power":"daisyCutter"} {"power":"daisyCutter"} {"power":"thermobaricDrop"}',
    };
    const f = originality(base({ rulesTexts }));
    expect(f).toEqual([
      { kind: 'token', where: 'rules/objects.json', detail: 'battlebus ×1' },
      { kind: 'token', where: 'rules/objects.json', detail: 'leaflet ×1' },
      { kind: 'token', where: 'rules/objects.json', detail: 'overlord ×1' },
      { kind: 'token', where: 'rules/specialPowers.json', detail: 'daisy ×2' },
    ]);
    expect(originality(base({ rulesTexts: { 'rules/objects.json': '{"type":"container.roofMount","power":"thermobaricDrop"}' } }))).toEqual([]);
  });

  it('the shipped 2050 rules carry no Zero Hour proper noun in a token', () => {
    expect(originality(repoInput(null)).filter((x) => x.kind === 'token')).toEqual([]);
  });

  it('flags a cost equal to the counterpart\'s, not a different one, and skips the check with no import', () => {
    const objects = [{ id: 'u2050.A', cost: { money: 800 } }, { id: 'u2050.B', cost: { money: 750 } }, { id: 'u2050.C', cost: { money: 0 } }];
    const pairs = { 'u2050.A': 'zh.X', 'u2050.B': 'zh.Y', 'u2050.C': 'zh.Z' };
    const zhCost = (id: string): number | undefined => ({ 'zh.X': 800, 'zh.Y': 800, 'zh.Z': 0 } as Record<string, number>)[id];
    expect(originality(base({ objects, pairs, zhCost }))).toEqual([{ kind: 'cost', where: 'u2050.A', detail: '$800 = zh.X' }]);
    expect(originality(base({ objects, pairs, zhCost: null }))).toEqual([]);
    expect(report([], false)).toContain('cost not checked');
  });

  it('flags every non-empty replaces: entries, generals and the faction', () => {
    const doc = {
      faction: { slug: 'x', replaces: 'Old' },
      units: [{ slug: 'u1', replaces: 'Old Unit' }, { slug: 'u2', replaces: '' }, { slug: 'u3' }],
      generals: [{ slug: 'g', replaces: 'Old General', adds: [{ slug: 'a', replaces: 'Old Add' }] }],
      upgrades: [['Up', 'Here', 'does']],
      powers: [['Pow', 'does']],
    };
    const f = originality(base({ factionDocs: { 'x.json': doc } }));
    expect(f.map((x) => x.detail).sort()).toEqual(['Old', 'Old Add', 'Old General', 'Old Unit']);
    expect(f.every((x) => x.kind === 'replaces')).toBe(true);
  });

  it('matches names as whole words, and the game\'s marks only outside prose', () => {
    const texts = {
      'a.json': '"Replaces Burton", "Zero Hour", "Alexandria", "GLAD", "Taos", "Alexander Ehlers (CC0)"',
      'b.md': 'Compatible with Zero Hour. Not Burton\'s. Grangers.',
    };
    const f = originality(base({ texts }));
    expect(f).toEqual([
      { kind: 'name', where: 'a.json', detail: 'Burton ×1' },
      { kind: 'name', where: 'a.json', detail: 'Zero Hour ×1' },
      { kind: 'name', where: 'b.md', detail: 'Burton ×1' },
    ]);
  });

  it('the Null Directive document has no findings', () => {
    const input = repoInput(null);
    const nd = 'null-directive.json';
    expect(Object.keys(input.factionDocs)).toContain(nd);
    // the Null Directive's rules objects are checked once the faction is built (P1); here, its document and page
    const f = originality({ ...input, objects: input.objects.filter((o) => ['u2050.Mite', 'u2050.Stalker', 'u2050.Core'].includes(o.id)), factionDocs: { [nd]: input.factionDocs[nd] }, texts: Object.fromEntries(Object.entries(input.texts).filter(([k]) => k.includes('null-directive'))) });
    expect(Object.keys(input.texts).filter((k) => k.includes('null-directive')).length).toBe(2);
    expect(f).toEqual([]);
  });
});

describe.skipIf(!existsSync(join(DEFAULT_ZH_RULES, 'zh-rules/rules/objects.json')))('originality on the local stock rules import', () => {
  it('reads Zero Hour costs for the 2050 counterparts', () => {
    const zhCost = zhCostsFrom(DEFAULT_ZH_RULES);
    expect(zhCost).not.toBeNull();
    const input = repoInput(zhCost);
    const priced = Object.values(input.pairs).filter((id) => (zhCost!(id) ?? 0) > 0);
    expect(priced.length).toBeGreaterThan(50);
  });
});
