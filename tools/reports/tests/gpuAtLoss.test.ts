// The desktop recorder pull's summary reads memory pressure and swap at the loss sample and gives the range over the window separately; a page that reloaded after its loss anchors on the loss.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM that runs on the desktop without a build
import { lossTimeOf, summarize } from '../../../scripts/qa/aeryn-recorder/pull.mjs';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'gen-atloss-test-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

describe('the pull summary at the loss', () => {
  const dir = () => { const d = join(tmp, String(Math.random())); mkdirSync(d, { recursive: true }); return d; };
  const samples = [
    { t: '2026-11-07T02:47:00.000Z', pressure: 4, freePct: 3, swapUsedMb: 77362 }, // minutes before the game: the worst of the window
    { t: '2026-11-07T02:56:30.000Z', pressure: 1, freePct: 92, swapUsedMb: 4400 },
    { t: '2026-11-07T02:56:45.000Z', pressure: 1, freePct: 92, swapUsedMb: 4429, agx: { recoveryCount: 0, inUseMb: 3509 } },
    { t: '2026-11-07T02:57:00.000Z', pressure: 2, freePct: 80, swapUsedMb: 4500 },
  ];

  it('prints the sample at or before the loss as the loss, and the worst of the window labelled as the window', () => {
    const d = dir();
    writeFileSync(join(d, 'samples.jsonl'), `${samples.map((s) => JSON.stringify(s)).join('\n')}\n`);
    writeFileSync(join(d, 'window.json'), JSON.stringify({ at: '2026-11-07T02:56:57.906Z' }));
    const lines = summarize(d).split('\n');
    const atLoss = lines.find((l) => l.startsWith('AT THE LOSS')) ?? '';
    expect(atLoss).toContain('memory pressure level 1');
    expect(atLoss).toContain('free 92%');
    expect(atLoss).toContain('swap used 4429 MB');
    expect(atLoss).toContain('GPU in-use system memory 3509 MB');
    expect(atLoss).toContain('13 s before');
    const range = lines.find((l) => l.startsWith('over the whole pulled window')) ?? '';
    expect(range).toContain('NOT the loss');
    expect(range).toContain('worst 4');
    expect(range).toContain('77362 MB');
  });

  it('without a loss time it prints only the labelled window range', () => {
    const d = dir();
    writeFileSync(join(d, 'samples.jsonl'), `${samples.map((s) => JSON.stringify(s)).join('\n')}\n`);
    const text = summarize(d);
    expect(text).not.toContain('AT THE LOSS');
    expect(text).toContain('over the whole pulled window');
  });
});

describe('the anchor of a page that reloaded after its loss', () => {
  it('is the previous page\'s first loss: its start plus the page time of the ctx lost event', () => {
    const ctx = {
      createdAt: '2026-11-07T02:57:24.518Z',
      previousSession: { flight: { startedAt: '2026-11-07T02:50:45.858Z', verdict: { firstLostAtMs: null }, now: { events: [{ tMs: 372_048, kind: 'ctx', data: { what: 'lost' } }] }, atFirstLoss: null } },
      graphics: { context: { events: [] }, flight: { startedAt: '2026-11-07T02:57:09.316Z', verdict: { firstLostAtMs: null }, now: { events: [] }, atFirstLoss: null } },
    };
    expect(lossTimeOf(ctx).at).toBe('2026-11-07T02:56:57.906Z');
    expect(lossTimeOf(ctx).basis).toContain('previous page');
  });
});
