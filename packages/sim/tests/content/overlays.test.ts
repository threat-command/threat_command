// The adapters between `RulesetInput` and the ruleset files (Milestone 7 WP-A): defaults for partial fixtures, a round trip the compiler cannot tell from the original,
// the pre-compile entry point, and the text helpers.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import { applyOverlays, traceKey } from '@threat-command/packs/sim';
import type { RulesetInput } from '../../src';
import { baseChangedWarnings, compileContent, docsToRulesetInput, formatOverlayIssues, formatTrace, overlayRuleset, rulesetFromFiles, rulesetInputToDocs } from '../../src';
import { baseRuleset } from '../fixtures/baseEngine';
import { miniRuleset } from '../fixtures/mini';
import { skirmishRuleset } from '../fixtures/skirmishEngine';
import { realPacks } from '../../../../tests/realData';

const norm = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x instanceof Map ? Object.fromEntries([...x].sort(([a], [b]) => (a < b ? -1 : 1))) : x)));
/** The compiled content without its hash (which hashes the input, and the input gained the defaults). */
const compiled = (input: RulesetInput): unknown => {
  const { contentHash: _h, ...rest } = compileContent(input);
  void _h;
  return norm(rest);
};
const overlay = (patches: OverlayV1['patches']): OverlayV1 => ({ schema: 'gen.overlay/1', id: 'o', label: 'o', targets: { pack: 'fixture:mini', schema: '^3' }, patches });

describe('rulesetInputToDocs / docsToRulesetInput', () => {
  it.each([['mini', miniRuleset], ['base', baseRuleset], ['skirmish', skirmishRuleset]] as const)('%s: the round trip compiles to the same content as the original', (_name, make) => {
    const input = make();
    expect(compiled(docsToRulesetInput(rulesetInputToDocs(input), input.roster))).toEqual(compiled(input));
  });

  it('a partial fixture entry gets the gen.rules/3 defaults, so an overlay can address what it omitted (fx.Crusader has no cost)', () => {
    const docs = rulesetInputToDocs(miniRuleset());
    const crusader = (docs.objects?.entries as { id: string; cost: unknown; vision: unknown; energy: unknown; experience: unknown }[]).find((e) => e.id === 'fx.Crusader');
    expect(crusader?.cost).toEqual({ money: 0, buildTimeSec: 0, refund: 0 });
    expect(crusader?.vision).toMatchObject({ range: 150, shroudClearRange: 150, revealToAllRange: 0 });
    const r = applyOverlays(docs, [overlay([{ op: 'set', kind: 'objects', entry: 'fx.Crusader', path: 'cost.money', value: 675 }])]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.trace.get(traceKey('objects', 'fx.Crusader', 'cost.money'))).toMatchObject({ base: 0, result: 675 });
  });

  it('every file is gen.rules/3 and sorted by id (the shape of a pack file), whatever order the input had', () => {
    const input = miniRuleset();
    const shuffled = { ...input, objects: [...input.objects].reverse() };
    const docs = rulesetInputToDocs(shuffled);
    for (const [kind, file] of Object.entries(docs)) {
      expect(file.schema, kind).toBe('gen.rules/3');
      const ids = file.entries.map((e) => (e as { id: string }).id);
      expect(ids, kind).toEqual([...ids].sort());
    }
  });

  it('the input is never mutated', () => {
    const input = miniRuleset();
    const before = JSON.stringify(input);
    applyOverlays(rulesetInputToDocs(input), [overlay([{ op: 'mul', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'range', value: 2 }])]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('a gameData entry without an id gets one; `skirmishAi` is carried only when the input has it', () => {
    const input: RulesetInput = { ...miniRuleset(), gameData: { gravity: -1 } as never };
    const docs = rulesetInputToDocs(input);
    expect((docs.gameData?.entries[0] as { id: string }).id).toBe('gameData');
    expect(docsToRulesetInput(docs).gameData).toMatchObject({ gravity: -1 });
    expect('skirmishAi' in docsToRulesetInput(rulesetInputToDocs(miniRuleset()))).toBe(false);
  });
});

describe('overlayRuleset', () => {
  it('an empty stack is today\'s path: the input itself', () => {
    const input = miniRuleset();
    const r = overlayRuleset(input, []);
    expect(r).toEqual({ ok: true, input, result: null });
    if (r.ok) expect(r.input).toBe(input);
  });

  it('a stack gives the overlaid input, which compiles; the roster is carried', () => {
    const input = { ...miniRuleset(), roster: { exclude: [] } as never };
    const r = overlayRuleset(input, [overlay([{ op: 'set', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'damage.primary', value: 99 }])]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.roster).toBe(input.roster);
    expect(compileContent(r.input).weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(99);
    expect(compileContent(input).weapons?.get('fx.CrusaderGun')?.primaryDamage).toBe(60);
  });

  it('a stack that does not apply is the errors, formatted with the overlay, patch, entry and full path', () => {
    const r = overlayRuleset(miniRuleset(), [overlay([{ op: 'mul', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'damage.nope', value: 2 }])]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(formatOverlayIssues(r.errors)).toBe('error unknown-field in o patch 0 weapons fx.CrusaderGun damage.nope: damage.nope: nope is not a field of weaponDamage');
  });
});

describe('text helpers', () => {
  it('baseChangedWarnings: a madeAgainst hash that is not the content hash is a warning, never an error', () => {
    const o = { ...overlay([]), madeAgainst: { contentHash: 'aaaaaaaa' } };
    expect(baseChangedWarnings([o], 'bbbbbbbb')).toEqual([expect.objectContaining({ severity: 'warning', code: 'base-changed', overlay: 'o', patch: null, at: 'madeAgainst.contentHash' })]);
    expect(baseChangedWarnings([o], 'aaaaaaaa')).toEqual([]);
    expect(baseChangedWarnings([overlay([])], 'bbbbbbbb')).toEqual([]);
  });

  it('formatTrace prints base, each overlay\'s step in stack order and the result, and filters by entry', () => {
    const r = applyOverlays(rulesetInputToDocs(miniRuleset()), [
      overlay([{ op: 'set', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'range', value: 100 }]),
      { ...overlay([{ op: 'mul', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'range', value: 1.5 }, { op: 'set', kind: 'objects', entry: 'fx.Crusader', path: 'cost.money', value: 7 }]), id: 'p' },
    ]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(formatTrace(r.trace)).toEqual([
      'objects fx.Crusader cost.money', '    base    0', '    p#1  set 7   0 -> 7', '    result  7',
      'weapons fx.CrusaderGun range', '    base    150', '    o#0  set 100   150 -> 100', '    p#0  mul 1.5   100 -> 150', '    result  150',
    ]);
    expect(formatTrace(r.trace, 'fx.Crusader')).toEqual(['objects fx.Crusader cost.money', '    base    0', '    p#1  set 7   0 -> 7', '    result  7']);
  });
});

const real = realPacks({ label: 'stock pack through the overlay adapters', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const have = real.have;
describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('the stock pack through the adapters', () => {
  it('the round trip is the identity on the compiled content, and full entries are copied unchanged', () => {
    expect(have).toBe(true);
    const files: Record<string, { entries: unknown[] }> = {};
    for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi']) {
      const f = join(PACKS, 'zh-rules/rules', `${kind}.json`);
      if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
    }
    const input = rulesetFromFiles(files);
    const docs = rulesetInputToDocs(input);
    expect(norm(docs.objects?.entries)).toEqual(norm(files.objects?.entries));
    expect(norm(docs.weapons?.entries)).toEqual(norm(files.weapons?.entries));
    const a = compileContent(docsToRulesetInput(docs));
    const b = compileContent(input);
    expect(a.contentHash).toBe(b.contentHash);
    expect(norm(a.templates.length)).toBe(norm(b.templates.length));

  });
});
