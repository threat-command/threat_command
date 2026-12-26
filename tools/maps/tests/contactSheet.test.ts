// The contact sheet (task M3a): what solar.io sees. Built from synthetic results, so no generator runs here.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CandidatesResult, Ranked, SlateSlot } from '../../../packages/mapkit/cli/candidates';
import { candidateCard, evenness, indexPage, slotPage, slotTitle, verdictOf, writeContactSheet } from '../contact-sheet';

const flat = { min: 10, max: 10 };
const cand = (slot: string, n: number, over: Partial<Ranked> = {}): Ranked => ({
  label: `${slot}-${String(n).padStart(2, '0')}`, slot, n, seed: 1100 + n, logicHash: 'h', generatorVersion: '1.6.0', passed: true, attempt: 1, attempts: 1, errors: [], warnings: [], layout: 'ring', symmetry: 'rotate',
  features: [], signature: { players: 2, ringCv: 0, gapCv: 0, hub: 1, river: 0, edge: 0.2, skew: 0, walls: 0 }, fairness: { enemyDistance: flat, supplyNear: flat, contested: flat, baseArea: flat },
  penalty: 0, ms: 1, rank: n, quality: 1, distinct: 1, ...over,
});
const slotA: SlateSlot = { id: '2pSa', players: 2, size: 'S', feature: 'river with fords', seedBase: 1100, settings: {} };
const slotB: SlateSlot = { id: '8pXLb', players: 8, size: 'XL', feature: 'urban ruins', seedBase: 4200, settings: {} };
const result: CandidatesResult = {
  schema: 'gen.map-candidates/0', generator: { id: 'gen.mapgen/1', version: '1.6.0' }, palette: 'u2050', biome: 'u2050.temperate', slate: 'slate.json',
  slots: [
    { slot: slotA, candidates: [cand('2pSa', 7), cand('2pSa', 2, { rank: 2, warnings: [{ code: 'supply-near', message: 'start 2 has <1 site & more' }] }), cand('2pSa', 9, { rank: 3, passed: false, errors: [{ code: 'unreachable', message: 'no route' }] })] },
    { slot: slotB, candidates: [cand('8pXLb', 1)] },
  ],
};

describe('the contact sheet', () => {
  it('shows each candidate with its label, a big preview and a plain verdict', () => {
    const html = candidateCard(cand('2pSa', 7), 1, 3);
    expect(html).toContain('id="2pSa-07"');
    expect(html).toContain('class="label">2pSa-07<');
    expect(html).toContain('<img src="2pSa/2pSa-07/preview.png"');
    expect(html).toContain('<a href="2pSa/2pSa-07/preview.png">');
    expect(html).toContain('No problems found');
    expect(html).toContain('#1 of 3');
  });
  it('words warnings and failures, and escapes what the checks said', () => {
    const [, warned, failed] = result.slots[0]!.candidates as [Ranked, Ranked, Ranked];
    expect(verdictOf(warned)).toEqual({ kind: 'warn', text: '1 warning' });
    expect(verdictOf(failed)).toEqual({ kind: 'fail', text: 'Failed checks (1)' });
    const html = candidateCard(warned, 2, 3);
    expect(html).toContain('start 2 has &lt;1 site &amp; more');
    expect(html).not.toContain('<1 site');
  });
  it('measures how evenly the bases are served', () => {
    expect(evenness(cand('2pSa', 1))).toBe(100);
    expect(evenness(cand('2pSa', 1, { fairness: { enemyDistance: { min: 5, max: 10 }, supplyNear: flat, contested: flat, baseArea: { min: 0, max: 10 } } }))).toBe(63);
  });
  it('has a heading per slot with its words, and every candidate of the slot on the slot page', () => {
    expect(slotTitle(slotB)).toBe('8-player, extra large map');
    const html = slotPage(result, '2pSa');
    expect(html).toContain('<h1>2pSa: 2-player, small map</h1>');
    expect(html).toContain('river with fords');
    for (const l of ['2pSa-07', '2pSa-02', '2pSa-09']) expect(html).toContain(`id="${l}"`);
    expect(html).not.toContain('id="8pXLb-01"');
    expect(html.match(/<article class="card"/g)?.length).toBe(3);
    expect(() => slotPage(result, 'nope')).toThrow(/no slot nope/);
  });
  it('has an index with a tile and a link per slot, showing the first pick', () => {
    const html = indexPage(result);
    expect(html).toContain('href="2pSa.html"');
    expect(html).toContain('href="8pXLb.html"');
    expect(html).toContain('src="2pSa/2pSa-07/preview.png"');
    expect(html).toContain('2 slots, one map to choose for each');
  });
  const out = mkdtempSync(join(tmpdir(), 'sheet-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  it('writes index.html and one page per slot', () => {
    const w = writeContactSheet(result, out);
    expect(w.index).toBe(join(out, 'index.html'));
    expect(w.slots.map((p) => p.slice(out.length + 1))).toEqual(['2pSa.html', '8pXLb.html']);
    for (const p of [w.index, ...w.slots]) expect(existsSync(p)).toBe(true);
    expect(readFileSync(join(out, '8pXLb.html'), 'utf8')).toContain('8pXLb-01');
  });
});
