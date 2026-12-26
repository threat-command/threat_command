// The editor's live check must judge a generated map the way the generator did: with the symmetry in its lineage. Without it a 6- or 8-player map whose bases sit in two facing
// sides is held to the one-orbit supply bars, the check reports dozens of problems, and the map the player just generated cannot be test-played.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { generateMap } from '@threat-command/mapkit';
import { loadBiome, loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import type { EditorRequest, EditorResponse } from '../src/editor/protocol';
import { defaultForm, settingsOf, withPlayers } from '../src/editor/ui/generate';

const g = globalThis as { self?: unknown };
const before = g.self;
afterAll(() => { g.self = before; });

describe('the editor worker\'s check of a generated map', () => {
  it('finds nothing that stops play on a 6-player map with its bases in two facing sides', async () => {
    let answer: (r: EditorResponse) => void = () => {};
    const scope = { onmessage: null as ((e: { data: EditorRequest }) => void) | null, postMessage: (m: EditorResponse) => answer(m) };
    g.self = scope;
    await import('../src/editor/mapWorker');
    const palette = loadPalette('u2050');
    const settings = settingsOf(withPlayers(defaultForm(554453581, 'u2050.temperate'), 6));
    const folder = generateMap({ settings, palette, biome: loadBiome('u2050.temperate') });
    const got = new Promise<EditorResponse>((done) => { answer = done; });
    scope.onmessage!({ data: { id: 1, kind: 'compile', folder: { doc: folder.doc, height: folder.height, paint: folder.paint, passability: folder.passability }, palette, analyse: 'fast', pack: false } });
    const r = await got;
    if (!r.ok || r.value.kind !== 'compile' || r.value.report === null) throw new Error(`no report: ${JSON.stringify(r).slice(0, 300)}`);
    expect(r.value.report.errors.map((e) => e.message)).toEqual([]);
  }, 180_000);
});

describe('the editor worker\'s full check of a generated map', () => {
  it('does not report the 2050 scenery as unknown: the test game\'s plain ruleset has none of it, and every generated map would be unplayable', async () => {
    let answer: (r: EditorResponse) => void = () => {};
    const scope = { onmessage: null as ((e: { data: EditorRequest }) => void) | null, postMessage: (m: EditorResponse) => answer(m) };
    g.self = scope;
    vi.resetModules();
    await import('../src/editor/mapWorker');
    const world = loadPalette('u2050');
    // the editor's palette: the fixture's, with the world's props (editor/roadTypes.ts)
    const palette = { ...loadPalette('fixture'), props: world.props };
    const folder = generateMap({ settings: settingsOf(defaultForm(7, 'u2050.temperate')), palette, biome: loadBiome('u2050.temperate') });
    expect(folder.doc.objects.some((o) => o.template.startsWith('u2050.prop.'))).toBe(true);
    const got = new Promise<EditorResponse>((done) => { answer = done; });
    scope.onmessage!({ data: { id: 2, kind: 'compile', folder: { doc: folder.doc, height: folder.height, paint: folder.paint, passability: folder.passability }, palette, analyse: 'full', pack: false } });
    const r = await got;
    if (!r.ok || r.value.kind !== 'compile' || r.value.report === null) throw new Error(`no report: ${JSON.stringify(r).slice(0, 300)}`);
    expect(r.value.report.errors.filter((e) => e.code === 'content-unknown')).toEqual([]);
  }, 180_000);
});
