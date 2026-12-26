// The parked aircraft of a 2050 airfield rest on its drawn model (solar.io, 2026-12-12: "The aircraft do not sit on top like they should").
// Cause found on screen 2026-12-13: the deck points are read off the model in the glTF frame (z toward the viewer, south on the map) but were written into the sim as y = z, while the client draws
// a model at three.z = -sim.y, so every pad was drawn mirrored across the deck's length; and two pads of the Flight Deck and all of the Airstrip's lay beside the roof they were meant for.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deckConfig, readAirfieldDecks } from '../airfield-decks';
import { REPO, toolchain } from './helpers';

type Rec = Record<string, any>;
type P = { x: number; y: number };
const art = JSON.parse(readFileSync(join(REPO, 'tools/content/art-index.json'), 'utf8')) as { extents: Record<string, [number, number, number]>; hulls: Record<string, [number, number][]> };
const all = toolchain().all;
const objects = (all.built.files['objects']?.entries ?? []) as Rec[];
const bindings = JSON.parse(all.files.get('content/packs/u2050-rules/unit-bindings.json')!) as { bindings: Record<string, { art: string; scale: number; turnDeg?: number }> };
const decks = readAirfieldDecks(REPO).objects;

/** Half the length of the longest parked aircraft, in world units: a pad must hold the whole aircraft, not just its centre (a Talon is 27 long, a Flint about 36). */
const HALF_LENGTH = 18;

const inside = (poly: readonly P[], p: P): boolean => {
  let in_ = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) in_ = !in_;
  }
  return in_;
};

describe('airfield decks lie on the drawn model', () => {
  it('a model point (x, z) is the sim point (x, -z): the build turns the glTF z axis into the sim frame', () => {
    const cfg = deckConfig({ deck: 5, approachDist: 2, heliPad: [1, 2], runways: [{ start: [-3, 4], end: [3, 4] }], slots: [{ hangar: [0, 1], parking: [2, 3], prep: [-1, -2], runway: 0 }] }, 2);
    expect(cfg['deckHeight']).toBe(10);
    expect((cfg['slots'] as Rec[])[0]!['parking']).toEqual({ x: 4, y: -6, z: 0 });
    expect((cfg['slots'] as Rec[])[0]!['prep']).toEqual({ x: -2, y: 4, z: 0 });
    expect((cfg['heliPad'] as Rec)).toEqual({ x: 2, y: -4, z: 0 });
    expect((cfg['runways'] as Rec[])[0]!['start']).toEqual({ x: -6, y: -8, z: 0 });
  });

  it('every airfield has four pads, a deck no higher than its model, and each pad holds a whole aircraft inside the model outline', () => {
    const ids = Object.keys(decks);
    expect(ids.sort()).toEqual(['u2050.Airstrip', 'u2050.FlightDeck']);
    for (const id of ids) {
      const o = objects.find((e) => e['id'] === id)!;
      const b = bindings.bindings[id]!;
      const cfg = (o['components'] as Rec[]).find((c) => c['type'] === 'parkingPlace')!['config'] as Rec;
      const slots = cfg['slots'] as { parking: { x: number; y: number } }[];
      expect(slots, id).toHaveLength(4);
      const height = art.extents[b.art]![1] * b.scale;
      expect(cfg['deckHeight'], id).toBeGreaterThan(0);
      expect(cfg['deckHeight'], id).toBeLessThanOrEqual(height);
      // the outline in the sim frame: the hull's (x, z) is (x, -z), and the model is drawn turned by turnDeg (none for these two)
      expect(b.turnDeg ?? 0, id).toBe(0);
      const hull = art.hulls[b.art]!.map(([x, z]) => ({ x: x * b.scale, y: -z * b.scale }));
      for (const [i, s] of slots.entries()) {
        for (const dx of [-HALF_LENGTH, 0, HALF_LENGTH]) {
          const p = { x: s.parking.x + dx, y: s.parking.y };
          expect(inside(hull, p), `${id} pad ${i} at (${s.parking.x}, ${s.parking.y}), ${dx} along its length, lies outside the model outline`).toBe(true);
        }
      }
      // no two pads share a spot
      for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) expect(Math.hypot(slots[i]!.parking.x - slots[j]!.parking.x, slots[i]!.parking.y - slots[j]!.parking.y), `${id} pads ${i} and ${j}`).toBeGreaterThan(15);
    }
  });
});
