// 2050 generals (docs/plans/2050-generals-build.md sections 2 and 3), schema side: the `{ withoutUpgrade }` prerequisite, a faction's optional `generals` and a purchase set at any
// rank 1 to 5 validate; a bad rank, a repeated rank in one ladder and a repeated general are refused. Built on a copy of the committed 2050 rules (gen.rules/6).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateRulesFile } from '../src/validateRules';

type Doc = Record<string, any>;
const rules = (kind: string): Doc => JSON.parse(readFileSync(new URL(`../../../content/packs/u2050-rules/rules/${kind}.json`, import.meta.url), 'utf8')) as Doc;
const errors = (doc: Doc): string[] => validateRulesFile(doc).errors.map((e) => `${e.path}: ${e.message}`);

const GENERAL = { id: 'sky', label: 'Sky', upgrade: 'u2050.Upgrade_ModeAggressive', purchaseScienceSets: [{ rank: 2, commandSet: 'u2050.Set_PromoteArgentLevel1' }, { rank: 4, commandSet: 'u2050.Set_PromoteArgentLevel2' }] };
const argent = (doc: Doc): Doc => doc.entries.find((e: Doc) => e.id === 'u2050.FactionArgent');

describe('the committed 2050 rules, as they stand', () => {
  it('validate (a baseline for the cases below)', () => {
    expect(errors(rules('factions'))).toEqual([]);
    expect(errors(rules('objects'))).toEqual([]);
  });
});

describe('withoutUpgrade prerequisite', () => {
  const withPrereq = (p: Doc): Doc => {
    const doc = rules('objects');
    doc.entries.find((e: Doc) => e.id === 'u2050.Mason').prerequisites.push(p);
    return doc;
  };

  it('is accepted next to the other prerequisite kinds', () => {
    expect(errors(withPrereq({ withoutUpgrade: 'u2050.Upgrade_ModeAggressive' }))).toEqual([]);
  });

  it('must name an upgrade', () => {
    expect(errors(withPrereq({ withoutUpgrade: '' })).length).toBeGreaterThan(0);
    expect(errors(withPrereq({ withoutUpgrade: 3 })).length).toBeGreaterThan(0);
    expect(errors(withPrereq({ withoutUpgrade: 'u2050.X', extra: 1 })).length).toBeGreaterThan(0);
  });
});

describe('a faction\'s generals and purchase-set ranks', () => {
  const withGenerals = (generals: unknown, sets?: unknown): Doc => {
    const doc = rules('factions');
    argent(doc).generals = generals;
    if (sets !== undefined) argent(doc).purchaseScienceSets = sets;
    return doc;
  };

  it('a faction may carry generals, each with its own ladder at ranks up to 5', () => {
    const second = { ...GENERAL, id: 'wall', upgrade: 'u2050.Upgrade_ModeDefensive', purchaseScienceSets: [{ rank: 3, commandSet: 'a' }, { rank: 5, commandSet: 'b' }] };
    expect(errors(withGenerals([GENERAL, second]))).toEqual([]);
    expect(errors(withGenerals([]))).toEqual([]);
  });

  it('ranks 1 to 5 are valid for the faction\'s own sets (Zero Hour keeps 1, 3 and 5), 0 and 6 are not', () => {
    for (const rank of [1, 2, 3, 4, 5]) expect(errors(withGenerals(undefined, [{ rank, commandSet: 'x' }])), `rank ${rank}`).toEqual([]);
    for (const rank of [0, 6]) expect(errors(withGenerals(undefined, [{ rank, commandSet: 'x' }])).length, `rank ${rank}`).toBeGreaterThan(0);
    expect(errors(withGenerals([{ ...GENERAL, purchaseScienceSets: [{ rank: 6, commandSet: 'x' }] }])).join('\n')).toContain('generals[0].purchaseScienceSets[0].rank');
  });

  it('a ladder holds one set per rank, a faction one general per id and per upgrade', () => {
    const twice = [{ rank: 4, commandSet: 'a' }, { rank: 4, commandSet: 'b' }];
    expect(errors(withGenerals([{ ...GENERAL, purchaseScienceSets: twice }])).join('\n')).toContain('generals[0].purchaseScienceSets[1].rank: rank 4 appears twice');
    expect(errors(withGenerals([GENERAL, { ...GENERAL, upgrade: 'u2050.Other' }])).join('\n')).toContain('generals[1].id: general sky appears twice');
    expect(errors(withGenerals([GENERAL, { ...GENERAL, id: 'other' }])).join('\n')).toContain('generals[1].upgrade');
  });

  it('a general is complete and closed: no missing or unknown key', () => {
    const { upgrade: _drop, ...noUpgrade } = GENERAL;
    expect(errors(withGenerals([noUpgrade])).length).toBeGreaterThan(0);
    expect(errors(withGenerals([{ ...GENERAL, mode: 'x' }])).length).toBeGreaterThan(0);
    expect(errors(withGenerals('sky')).length).toBeGreaterThan(0);
  });
});
