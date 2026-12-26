// gen.scenario/3 in the runner (M7 phase 0, then WP-A). A /3 file with no overlays is the same run as its older form, byte for byte (the schema number is the
// only difference); the two additions (`overlays`, `overlay.apply`) run on a private compile of the ruleset (RunOptions.ruleset).
// The scenarios and their revert pairs are in m7Revert.test.ts and m7Live.test.ts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { OverlayV1, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

const file = fileURLToPath(new URL('../../scenarios/synthetic/determinism.json', import.meta.url));
const v2 = parseScenario(readFileSync(file, 'utf8')).scenario as ScenarioV2;
const content = compileContent(miniRuleset());
const overlay: OverlayV1 = { schema: 'gen.overlay/1', id: 'o', label: 'o', targets: { pack: 'fixture:mini', schema: '^3' }, patches: [] };

describe('gen.scenario/3 runner', () => {
  it('determinism.json is an older document (/0) with recorded hashes', () => {
    expect(v2.schema).toBe('gen.scenario/0');
    expect(v2.hashes?.values.length ?? 0).toBeGreaterThanOrEqual(10);
  });

  it('the same document re-declared as /3 loads and gives the same hashes, final hash and content hash', () => {
    const doc = { ...v2, schema: 'gen.scenario/3' };
    const loaded = parseScenario(JSON.stringify(doc));
    expect(loaded.errors).toEqual([]);
    const a = runScenario(v2, { content, parts: miniParts });
    const b = runScenario(loaded.scenario as ScenarioV2, { content, parts: miniParts });
    expect(a.hashCheck?.ok, a.hashCheck?.detail).toBe(true);
    expect(b.hashCheck?.ok, b.hashCheck?.detail).toBe(true);
    expect(b.hashes).toEqual(a.hashes);
    expect(b.finalHash).toBe(a.finalHash);
    expect(b.contentHash).toBe(a.contentHash);
    expect(b.ok).toBe(true);
  });

  it('an empty overlays list is the base run', () => {
    const loaded = parseScenario(JSON.stringify({ ...v2, schema: 'gen.scenario/3', overlays: [] }));
    expect(loaded.errors).toEqual([]);
    const r = runScenario(loaded.scenario as ScenarioV2, { content, parts: miniParts });
    expect(r.hashCheck?.ok, r.hashCheck?.detail).toBe(true);
  });

  it('a non-empty overlays list runs on a private compile of the ruleset (RunOptions.ruleset is required); an overlay that changes nothing gives the base hashes through the adapters', () => {
    const loaded = parseScenario(JSON.stringify({ ...v2, schema: 'gen.scenario/3', overlays: [overlay] }));
    expect(loaded.errors).toEqual([]);
    expect(() => runScenario(loaded.scenario as ScenarioV2, { content, parts: miniParts })).toThrow(/RunOptions\.ruleset/);
    const r = runScenario(loaded.scenario as ScenarioV2, { content, ruleset: miniRuleset(), parts: miniParts });
    expect(r.hashCheck?.ok, r.hashCheck?.detail).toBe(true); // the docs round trip (defaults filled) compiles to the same content
    expect(r.contentHash).not.toBe(runScenario(v2, { content, parts: miniParts }).contentHash); // the hash covers the input, which gained the defaults
  });

  it('an overlay.apply command runs on a live world: the empty stack changes nothing, and is logged and reported', () => {
    const doc = { ...v2, schema: 'gen.scenario/3', commands: [...v2.commands, { tick: 5, player: v2.players[0]?.id, type: 'overlay.apply', stack: [] }].sort((x, y) => x.tick - y.tick) };
    const loaded = parseScenario(JSON.stringify(doc));
    expect(loaded.errors).toEqual([]);
    const r = runScenario(loaded.scenario as ScenarioV2, { content, ruleset: miniRuleset(), parts: miniParts });
    expect(r.hashCheck?.ok, r.hashCheck?.detail).toBe(true);
    expect(r.liveContent).toEqual([{ tick: 5, stackHash: expect.stringMatching(/^[0-9a-f]{8}$/), liveDiffHash: null }]);
    expect(r.eventCounts.overlayApplied).toBe(1);
  });
});
