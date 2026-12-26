// The unit guide covers every buildable 2050 entry: each one the rules mark buildable (plus the four starting headquarters) gets exactly one card on the
// page, a unit added to the rules shows up without touching the generator, and a guide that loses one is caught rather than shipped.
import { describe, expect, it } from 'vitest';
import { expectedEntryIds, loadGuideData } from '../data.ts';
import type { GuideData, RObject } from '../data.ts';
import { buildGuide, missingEntries } from '../model.ts';
import type { Guide } from '../model.ts';
import { renderGuide } from '../render.ts';
import { generate, loadNotes, REPO } from '../unit-guide.ts';

const bare = { icons: new Map<string, string>(), font: null, builtFrom: 'test' };
const cardIds = (html: string): string[] => [...html.matchAll(/<article class="card"[^>]*\sdata-id="([^"]+)"/g)].map((m) => m[1]!);
const load = (): { d: GuideData; guide: Guide } => {
  const d = loadGuideData(REPO);
  return { d, guide: buildGuide(d, loadNotes(REPO)) };
};

describe('unit guide coverage', () => {
  it('puts every buildable 2050 entry and each starting headquarters on the page, once', () => {
    const { html, entries } = generate(REPO);
    const d = loadGuideData(REPO);
    const expected = expectedEntryIds(d.objects, d.factions);
    // 106 buildable across the four factions plus 4 headquarters when this was written; a floor, so new units do not break it
    expect(expected.length).toBeGreaterThanOrEqual(110);
    expect(entries).toBe(expected.length);
    for (const hq of ['u2050.CommandHub', 'u2050.CommandBunker', 'u2050.Hideout', 'u2050.Core']) expect(expected).toContain(hq);
    const cards = cardIds(html);
    expect([...cards].sort()).toEqual([...expected].sort());
  });

  it('reports and leaves out an entry the guide dropped', () => {
    const { d, guide } = load();
    expect(missingEntries(guide, d)).toEqual([]);
    const kiln = guide.factions.find((f) => f.key === 'kiln')!;
    const ram = kiln.units.find((e) => e.id === 'u2050.Ram')!;
    kiln.units = kiln.units.filter((e) => e !== ram);
    expect(missingEntries(guide, d)).toEqual(['u2050.Ram']);
    expect(cardIds(renderGuide(guide, bare))).not.toContain('u2050.Ram');
  });

  it('picks up a unit added to the rules without a change to the generator', () => {
    const d = loadGuideData(REPO);
    const levy = d.byId.get('u2050.Levy')!;
    const added: RObject = { ...structuredClone(levy), id: 'u2050.TestConscript', label: 'Test Conscript' };
    d.objects = [...d.objects, added];
    d.byId.set(added.id, added);
    const guide = buildGuide(d, loadNotes(REPO));
    expect(missingEntries(guide, d)).toEqual([]);
    expect(cardIds(renderGuide(guide, bare))).toContain('u2050.TestConscript');
  });

  it('notes only rules ids that exist', () => {
    const d = loadGuideData(REPO);
    const notes = loadNotes(REPO);
    const ids = [...Object.keys(notes.frayRework.entries), ...Object.keys(notes.hidden)];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !d.byId.has(id))).toEqual([]);
  });
});
