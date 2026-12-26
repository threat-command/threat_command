// Milestone 6b decision M6b-D4: an overlay that targets `^3` is read by a gen.rules/4 ruleset (the 3 to 4 step moved no path an overlay can name), `^2` is still a mismatch, and
// a `^3 || ^4` range matches both without help. GLA milestone decision G-D1: the same for the 4 to 5 step, so `^4` is read by gen.rules/5 and `^3` reads forward through both.
import { describe, expect, it } from 'vitest';
import type { RulesDocs } from '../src';
import { RULES_SCHEMA_V4, RULES_SCHEMA_V5, applyOverlays, readsForward, targetsMatch } from '../src';
import { entryOf, overlay, overlayDocs } from './overlayDocs';

const set = (kind: string, entry: string, path: string, value: unknown): any => ({ op: 'set', kind, entry, path, value });

/** The v3 overlay fixture lifted to schema 4 (the objects carry no `ai.chinook`, so nothing else changes). */
function v4Docs(): RulesDocs {
  const docs = overlayDocs() as unknown as Record<string, { schema: string }>;
  for (const d of Object.values(docs)) d.schema = RULES_SCHEMA_V4;
  return docs as unknown as RulesDocs;
}

describe('overlays across the 3 to 4 step', () => {
  it('readsForward is true for ^3 (and 3, 2 - 3) on a major-4 ruleset, false otherwise', () => {
    expect(readsForward('^3', 4)).toBe(true);
    expect(readsForward('3', 4)).toBe(true);
    expect(readsForward('2 - 3', 4)).toBe(true);
    expect(readsForward('^2', 4)).toBe(false);
    expect(readsForward('^3', 3)).toBe(false);
    expect(readsForward('^3', 7)).toBe(false);
    expect(readsForward('nonsense', 4)).toBe(false);
  });

  it('a ^3 overlay applies to a gen.rules/4 ruleset', () => {
    const r = applyOverlays(v4Docs(), [overlay('o', [set('objects', 'zh.Tank', 'cost.money', 675)])]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(entryOf(r.rules, 'objects', 'zh.Tank').cost.money).toBe(675);
  });

  it('a ^2 overlay is still refused on a gen.rules/4 ruleset, with targets-mismatch', () => {
    const r = applyOverlays(v4Docs(), [overlay('old', [set('objects', 'zh.Tank', 'cost.money', 675)], { targets: { pack: 'fixture:test', schema: '^2' } })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatchObject({ code: 'targets-mismatch', overlay: 'old', at: 'targets.schema' });
  });

  it('a plain ^3 || ^4 range is no help beyond its newest target without the read-forward step', () => {
    expect(targetsMatch('^3', 5)).not.toBe(true);
    expect(targetsMatch('^3 || ^4', 4)).toBe(true);
    expect(targetsMatch('^3 || ^4', 3)).toBe(true);
    expect(targetsMatch('^3 || ^4', 5)).not.toBe(true);
  });

  it('a ^3 overlay still applies to a gen.rules/3 ruleset', () => {
    const r = applyOverlays(overlayDocs(), [overlay('o', [set('objects', 'zh.Tank', 'cost.money', 675)])]);
    expect(r.ok).toBe(true);
  });
});

/** The v3 overlay fixture lifted to schema 5. */
function v5Docs(): RulesDocs {
  const docs = overlayDocs() as unknown as Record<string, { schema: string }>;
  for (const d of Object.values(docs)) d.schema = RULES_SCHEMA_V5;
  return docs as unknown as RulesDocs;
}

describe('overlays across the 4 to 5 step (GLA milestone, decision G-D1)', () => {
  it('readsForward chains: ^4 and ^3 read forward to a major-5 ruleset, ^2 does not, ^5 needs no help', () => {
    expect(readsForward('^4', 5)).toBe(true);
    expect(readsForward('4', 5)).toBe(true);
    expect(readsForward('^3', 5)).toBe(true);
    expect(readsForward('3 - 4', 5)).toBe(true);
    expect(readsForward('^2', 5)).toBe(false);
    expect(readsForward('^5', 5)).toBe(false);
    expect(readsForward('^4', 4)).toBe(false);
  });

  it('a ^4 and a ^3 overlay both apply to a gen.rules/5 ruleset', () => {
    for (const range of ['^4', '^3']) {
      const r = applyOverlays(v5Docs(), [overlay('o', [set('objects', 'zh.Tank', 'cost.money', 675)], { targets: { pack: 'fixture:test', schema: range } })]);
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect(entryOf(r.rules, 'objects', 'zh.Tank').cost.money).toBe(675);
    }
  });

  it('a ^2 overlay is refused on a gen.rules/5 ruleset, with targets-mismatch', () => {
    const r = applyOverlays(v5Docs(), [overlay('old', [set('objects', 'zh.Tank', 'cost.money', 675)], { targets: { pack: 'fixture:test', schema: '^2' } })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatchObject({ code: 'targets-mismatch', overlay: 'old', at: 'targets.schema' });
  });
});
