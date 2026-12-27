// The hero maps' purely decorative scatter (bushes, small rocks, street lights) is the map source's render-only `decor` list, not map objects: it does not count toward the 2,000-object cap.
// What may move is read from the ruleset (a prop with kinds `inert` and `noCollide`), and none of it may be a kind the sim spawns, so the sim never loses an object by the move.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_DECOR_TEMPLATES } from '../../../packages/packs/src';
import { SPAWN_KINDS } from '../../../packages/sim/src';
import { isScatterTemplate } from '../hero/kit';

const rules = (JSON.parse(readFileSync(new URL('../../../content/packs/u2050-rules/rules/objects.json', import.meta.url), 'utf8')) as { entries: { id: string; kinds: string[] }[] }).entries;
const MAPS = ['ashgrove', 'brightmesa', 'calder-ford', 'coldwater', 'hollow-pines', 'hollowmere', 'ironvale', 'kestrel-vale', 'marrowdyke', 'razorback', 'redcut', 'saltreach', 'stairfell'];
const source = (slug: string) => JSON.parse(readFileSync(new URL(`../../../content/maps/core/${slug}/map.json`, import.meta.url), 'utf8')) as { objects: { template: string }[]; decor?: { uid: string; template: string }[] };

describe('what counts as scatter', () => {
  it('is the bushes, the small rock and the street light; a blocking prop, a landmark and the phased traffic light stay objects', () => {
    for (const t of ['BushLow', 'BushTall', 'RockSmall', 'StreetLight']) expect(isScatterTemplate(`u2050.prop.${t}`), t).toBe(true);
    for (const t of ['TreeOak', 'TreePine', 'TreeDead', 'Boulder', 'RockMedium', 'Hospital', 'CarSedan', 'FenceSegment', 'TrafficLight']) expect(isScatterTemplate(`u2050.prop.${t}`), t).toBe(false);
  });

  it('is never a kind the sim spawns, never blocks (noCollide), and is a template decor may name', () => {
    const scatter = rules.filter((e) => isScatterTemplate(e.id));
    expect(scatter.length).toBeGreaterThanOrEqual(4);
    for (const e of scatter) {
      expect(SPAWN_KINDS.filter((k) => e.kinds.includes(k)), e.id).toEqual([]);
      expect(e.kinds, e.id).toContain('noCollide');
      expect(MAP_DECOR_TEMPLATES, e.id).toContain(e.id.split('.').pop());
    }
  });
});

describe('the committed hero maps', () => {
  it.each(MAPS)('%s keeps no scatter in its object list', (slug) => {
    const m = source(slug);
    expect(m.objects.filter((o) => isScatterTemplate(o.template)).map((o) => o.template).slice(0, 3)).toEqual([]);
  });

  it('Calder Ford holds its scatter as decor and is under the cap with room to spare; the others that had scatter hold it as decor too', () => {
    const calder = source('calder-ford');
    expect(calder.objects.length).toBe(1435); // the two trees beside the factory stand again: its 30 by 30 half-extent site clears them (O4e's larger box took their ground)
    const moved = (m: ReturnType<typeof source>) => (m.decor ?? []).filter((d) => d.uid.startsWith('s') && isScatterTemplate(`u2050.prop.${d.template}`)).length;
    expect(moved(calder)).toBe(458); // four stood in the drone tower yards
    for (const slug of ['brightmesa', 'coldwater', 'hollow-pines', 'hollowmere', 'ironvale', 'marrowdyke', 'saltreach']) expect(moved(source(slug)), slug).toBeGreaterThan(100);
    for (const slug of ['ashgrove', 'redcut']) expect(moved(source(slug)), slug).toBe(0); // they never had any
  });
});
