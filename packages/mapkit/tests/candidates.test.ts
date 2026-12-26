// `npm run map -- candidates` (task M3a): the slate, the labels solar.io replies with, the ranking, and one real candidate written to disk.
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildCandidate, candidateLabel, candidateSettings, parseSlate, penaltyOf, rankSlot, spreadOf } from '../cli/candidates';
import type { CandidateSummary, Slate } from '../cli/candidates';
import type { LayoutSignature } from '../src';

const slateText = readFileSync(new URL('../../../content/maps/core/slate.json', import.meta.url), 'utf8');
const slate = parseSlate(slateText);

const sig = (over: Partial<LayoutSignature> = {}): LayoutSignature => ({ players: 2, ringCv: 0.05, gapCv: 0.1, hub: 1, river: 0, edge: 0.2, skew: 0, walls: 0, ...over });
const flat = { min: 10, max: 10 };
const cand = (n: number, over: Partial<CandidateSummary> = {}): CandidateSummary => ({
  label: candidateLabel('2pSa', n), slot: '2pSa', n, seed: 1100 + n, logicHash: 'h', generatorVersion: '1.6.0', passed: true, attempt: 1, attempts: 1, errors: [], warnings: [], layout: 'star', symmetry: 'auto',
  features: [], signature: sig(), fairness: { enemyDistance: flat, supplyNear: flat, contested: flat, baseArea: flat }, penalty: 0, ms: 1, ...over,
});

describe('the slate (MAP-Q5)', () => {
  it('has the 12 slots: 4 x 2p (S,S,M,M), 4 x 4p (M,M,L,L), 2 x 6p (L,XL), 2 x 8p (XL,XL)', () => {
    expect(slate.slots.map((s) => `${s.players}${s.size}`)).toEqual(['2S', '2S', '2M', '2M', '4M', '4M', '4L', '4L', '6L', '6XL', '8XL', '8XL']);
    expect(slate.perSlot).toBe(20);
    expect(slate.palette).toBe('u2050');
  });
  it('gives every slot its own id and its own seed range', () => {
    expect(new Set(slate.slots.map((s) => s.id)).size).toBe(12);
    const bases = slate.slots.map((s) => s.seedBase).sort((a, b) => a - b);
    for (let i = 1; i < bases.length; i++) expect((bases[i] as number) - (bases[i - 1] as number)).toBeGreaterThanOrEqual(100);
  });
  it('gives every slot a feature from the plan: river, plateau, lakes, coast or urban ruins', () => {
    for (const s of slate.slots) expect(s.feature).toMatch(/river|plateau|lakes|coast|urban/);
  });
  it('refuses a duplicate slot id and a slot whose settings disagree on the player count', () => {
    const dup: Slate = { ...slate, slots: [slate.slots[0]!, slate.slots[0]!] };
    expect(() => parseSlate(JSON.stringify(dup))).toThrow(/twice/);
    const bad: Slate = { ...slate, slots: [{ ...slate.slots[0]!, settings: { players: 3 } }] };
    expect(() => parseSlate(JSON.stringify(bad))).toThrow(/2 players but its settings say 3/);
    expect(() => parseSlate('{"schema":"nope"}')).toThrow(/not a slate/);
  });
});

describe('labels and seeds', () => {
  it('writes the label as slot, dash, two digits', () => {
    expect(candidateLabel('2pSa', 7)).toBe('2pSa-07');
    expect(candidateLabel('8pXLb', 20)).toBe('8pXLb-20');
    expect(candidateLabel('6pL', 21)).toBe('6pL-21');
  });
  it('takes the seed from the slot base and the number, so --offset never repeats a candidate', () => {
    const slot = slate.slots[0]!;
    expect(candidateSettings(slate, slot, 7)).toMatchObject({ seed: 1107, players: 2, size: 'S', water: 'river', biome: 'u2050.temperate' });
    expect(candidateSettings(slate, slot, 27).seed).toBe(1127);
  });
});

describe('ranking', () => {
  it('scores a hard error 100, a failed generation 100, a warning 3 and each unevenness up to 10', () => {
    expect(penaltyOf(cand(1))).toBe(0);
    expect(penaltyOf(cand(1, { warnings: [{ code: 'a', message: 'x' }, { code: 'b', message: 'y' }] }))).toBe(6);
    expect(penaltyOf(cand(1, { errors: [{ code: 'e', message: 'x' }], passed: false }))).toBe(200);
    expect(penaltyOf(cand(1, { fairness: { enemyDistance: { min: 5, max: 10 }, supplyNear: flat, contested: flat, baseArea: flat } }))).toBe(5);
    expect(spreadOf({ min: 3, max: 4 })).toBe(0.25);
    expect(spreadOf({ min: 0, max: 0 })).toBe(0);
  });
  it('puts the candidate with the fewest findings first and a failed one last', () => {
    const r = rankSlot([cand(1, { penalty: 100, passed: false }), cand(2, { penalty: 6 }), cand(3, { penalty: 0 })]);
    expect(r.map((c) => c.label)).toEqual(['2pSa-03', '2pSa-02', '2pSa-01']);
    expect(r.map((c) => c.rank)).toEqual([1, 2, 3]);
  });
  it('lets a clearly different layout jump an equally clean copy of the first pick', () => {
    const star = sig();
    const other = sig({ ringCv: 0.5, gapCv: 0.9, hub: 0.3, river: 2, edge: 0.05, skew: 0.2, walls: 0.1 });
    // 1 and 2 are the same picture and equally clean, 3 is a different picture with one warning
    const r = rankSlot([cand(1, { signature: star }), cand(2, { signature: star }), cand(3, { signature: other, penalty: 3, warnings: [{ code: 'w', message: 'm' }] })]);
    expect(r.map((c) => c.label)).toEqual(['2pSa-01', '2pSa-03', '2pSa-02']);
    expect(r[1]!.distinct).toBe(1);
    expect(r[2]!.distinct).toBe(0);
  });
});

describe('one real candidate', () => {
  const out = mkdtempSync(join(tmpdir(), 'cands-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('writes the source folder, a PNG preview and a report, and is the same map when made again', async () => {
    const slot = slate.slots[0]!;
    const a = await buildCandidate(slate, slot, 3, out);
    const dir = join(out, '2pSa', '2pSa-03');
    for (const f of ['map.json', 'height.png', 'paint.png', 'passability.png', 'preview.png', 'report.json']) expect(existsSync(join(dir, f)), f).toBe(true);
    expect([...readFileSync(join(dir, 'preview.png')).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as { summary: CandidateSummary; settings: { seed: number } };
    expect(report.settings.seed).toBe(1103);
    expect(report.summary.label).toBe('2pSa-03');
    expect(a).toMatchObject({ label: '2pSa-03', slot: '2pSa', seed: 1103, generatorVersion: '1.12.0' });
    expect(a.signature.players).toBe(2);
    expect(a.fairness.enemyDistance.max).toBeGreaterThan(0);
    const b = await buildCandidate(slate, slot, 3, out);
    expect(b.logicHash).toBe(a.logicHash);
  }, 60_000);
});
