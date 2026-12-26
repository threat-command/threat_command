// The decks of the 2050 airfields (docs/plans/2050-generals-build.md section 7, slice F2): where an airfield's deck stands and where its pads and runways lie ON THE MODEL.
//
// ONE SOURCE OF TRUTH: the model, drawn at its bound scale (the same rule as the footprint fit, `fit-footprints.ts`). `airfield-decks.json` holds the deck height and every pad,
// runway and helipad point in the MODEL's own units, in the model's frame (x along the model's length, z across it: the two ground axes of the glTF; the deck's height is its
// `up` axis). The build multiplies them by the object's binding scale, so the points sit on the drawn model and a new model (or a new scale) moves them with it. The points are
// written into the object's `parkingPlace` config (`deckHeight`, `runways`, `slots`, `heliPad`); a Zero Hour airfield never sees any of this.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type P2 = [number, number];

export interface AirfieldDeck {
  /** Height of the deck's top above the model's origin, model units (up axis). Aircraft rest here. */
  deck: number;
  /** How far beyond a runway's end the landing approach point lies, in runway lengths (not a model length: it scales with the runway). A short deck needs a long glide. */
  approachDist: number;
  /** The helicopter pad, or absent for none. */
  heliPad?: P2;
  /** 2050 pad flight: a fixed-wing aircraft on a pad rises straight up off it and comes down onto it (`ParkingDef.padFlight`). */
  padFlight?: boolean;
  /** The measured tall parts of the building (`top` above the deck, world units): the pad flight clears the tallest of them by `PAD_FLIGHT_MARGIN`. */
  clearance?: { tall: { top: number }[] };
  runways: { start: P2; end: P2 }[];
  /** One entry per pad: where the aircraft appears (`hangar`), where it parks (`parking`), where it waits for its runway (`prep`) and which runway it uses. */
  slots: { hangar: P2; parking: P2; prep: P2; runway: number }[];
}

export interface AirfieldDecksFile {
  schema: 'gen.airfield-decks/0';
  about: string;
  objects: Record<string, AirfieldDeck>;
}

export const AIRFIELD_DECKS_FILE = 'tools/content/airfield-decks.json';

export function readAirfieldDecks(repo: string): AirfieldDecksFile {
  const raw = JSON.parse(readFileSync(join(repo, AIRFIELD_DECKS_FILE), 'utf8')) as AirfieldDecksFile;
  if (raw.schema !== 'gen.airfield-decks/0') throw new Error(`${AIRFIELD_DECKS_FILE}: not a gen.airfield-decks/0 file`);
  return raw;
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/** How far above the tallest part of the building a pad jet flies before it goes on (world units; the sortie test uses the same margin). */
export const PAD_FLIGHT_MARGIN = 5;

/**
 * A model point at `scale`, on the deck plane (the deck's own height is `deckHeight`; the points are at 0 above it). The model's z axis points toward the viewer (south on the map: the
 * client draws a model at three.z = -sim.y), so a point at model z lies at sim y = -z. Without the sign the pads of a deck were drawn mirrored across its length: aircraft parked
 * at the far side from the pad the data names (2050 airfield look pass, 2026-12-13).
 */
const at = (p: P2, scale: number): { x: number; y: number; z: number } => ({ x: round3(p[0] * scale), y: round3(-p[1] * scale), z: 0 });

/** The `parkingPlace` config keys the deck sets for an airfield drawn at `scale`: they replace the archetype's literal Zero Hour coordinates. */
export function deckConfig(d: AirfieldDeck, scale: number): Record<string, unknown> {
  return {
    deckHeight: round3(d.deck * scale),
    approachDist: d.approachDist,
    heliPad: d.heliPad === undefined ? { x: 0, y: 0, z: 0 } : at(d.heliPad, scale),
    runways: d.runways.map((r) => ({ start: at(r.start, scale), end: at(r.end, scale) })),
    slots: d.slots.map((s) => ({ hangar: at(s.hangar, scale), parking: at(s.parking, scale), prep: at(s.prep, scale), runway: s.runway })),
    ...(d.padFlight === true ? { padFlight: { clearHeight: round3(Math.max(0, ...(d.clearance?.tall ?? []).map((t) => t.top)) + PAD_FLIGHT_MARGIN) } } : {}),
  };
}

/** What is wrong with a deck against the footprint it is drawn in (world units, radii): a point outside the footprint, a runway a slot names that is not there. */
export function deckProblems(id: string, cfg: Record<string, unknown>, footprint: { majorRadius: number; minorRadius: number }): string[] {
  const out: string[] = [];
  const inside = (p: { x: number; y: number }): boolean => Math.abs(p.x) <= footprint.majorRadius && Math.abs(p.y) <= footprint.minorRadius;
  const named: [string, { x: number; y: number }][] = [];
  const heli = cfg['heliPad'] as { x: number; y: number };
  named.push(['heliPad', heli]);
  const runways = cfg['runways'] as { start: { x: number; y: number }; end: { x: number; y: number } }[];
  runways.forEach((r, i) => { named.push([`runways[${i}].start`, r.start], [`runways[${i}].end`, r.end]); });
  const slots = cfg['slots'] as { hangar: { x: number; y: number }; parking: { x: number; y: number }; prep: { x: number; y: number }; runway: number }[];
  slots.forEach((s, i) => {
    named.push([`slots[${i}].hangar`, s.hangar], [`slots[${i}].parking`, s.parking], [`slots[${i}].prep`, s.prep]);
    if (s.runway < 0 || s.runway >= runways.length) out.push(`${id}: slots[${i}] uses runway ${s.runway}, which is not there`);
  });
  for (const [name, p] of named) if (!inside(p)) out.push(`${id}: ${name} (${p.x}, ${p.y}) lies outside the footprint ${footprint.majorRadius} x ${footprint.minorRadius}`);
  return out;
}
