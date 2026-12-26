// Owner: P0, frozen after it (the packages add a probe's runner in their own test or script, not here). The table of the 15 pixel probes of docs/plans/milestone-look.md 8.2: which package owns
// each, the frame it runs on (docs/look/frames.json), the relation it asserts (the helper of look/probe.ts) and the mutation that must make it fail.
// The probes run in Agent Brave on a frozen frame through `__game.probe(points)`; this table is what `scripts/look-mutations.mjs` and the gate run check against.
import type { LookOwner } from './contracts';

export interface ProbeDef {
  id: string;
  owner: LookOwner;
  title: string;
  /** The frame id of docs/look/frames.json it runs on. */
  frame: string;
  /** The relation, in words (the maths is in look/probe.ts). */
  relation: string;
  /** The mutation that must make the probe fail: a `?look=` switch, or a source edit in words. */
  mutation: string;
  /** The `?look=-id` switch that is the mutation, when it is one. */
  lookSwitch: string | null;
}

export const PROBES: readonly ProbeDef[] = [
  { id: 'P1', owner: 'B', title: 'volume shadow', frame: 'f01-desert-afternoon', relation: 'the ground pixel on the anti-sun side of a Crusader on flat ground is at least 12 percent darker in luminance than a ground pixel 60 units away', mutation: '?look=-shadows; the caster list empty', lookSwitch: 'shadows' },
  { id: 'P2', owner: 'B', title: 'decal shadow', frame: 'f01-desert-afternoon', relation: 'the same for a SHADOW_DECAL infantry', mutation: 'the decal colour forced to white', lookSwitch: 'decalShadows' },
  { id: 'P3', owner: 'B', title: 'muzzle flash', frame: 'f02-crusaders-firing', relation: 'the muzzle-flash node is visible on the fire tick and hidden 10 ticks later (scene query plus a luminance rise at its screen point of at least 20 percent)', mutation: 'the show-on-fire line removed', lookSwitch: 'muzzle' },
  { id: 'P4', owner: 'A', title: 'FireFX particles', frame: 'f02-crusaders-firing', relation: 'additive pixels at the barrel tip are at least 25 percent brighter at fire tick + 2 than at + 0', mutation: '`FxManager.step` not called', lookSwitch: 'particles' },
  { id: 'P5', owner: 'A', title: 'burning building', frame: 'f03-war-factory-burning', relation: 'at least 3 of 5 probe points over a reallyDamaged War Factory differ from the pristine capture by deltaE 10', mutation: '`ParticleSysBone` dispatch off', lookSwitch: 'particles' },
  { id: 'P6', owner: 'B', title: 'tread scroll', frame: 'f12-tank-truck-moving', relation: 'the tread UV offset changes while moving and is constant while stopped (scene query), and a tread pixel changes between two frames 0.5 s apart', mutation: 'tread rate set to 0', lookSwitch: 'procedural' },
  { id: 'P7', owner: 'C', title: 'night', frame: 'f05-night-city', relation: 'mean luminance of the frame on Tournament City is at most 0.7 of the same frame lit by the afternoon preset; a headlight pixel is at least 0.8', mutation: 'the map object lights ignored (studio light)', lookSwitch: 'objectLight' },
  { id: 'P8', owner: 'C', title: 'water reflection', frame: 'f07-lake-water', relation: 'the mean hue of water pixels moves with the sky texture offset over 2 s', mutation: 'the sky term zeroed', lookSwitch: 'water' },
  { id: 'P9', owner: 'B', title: 'road junction', frame: 'f08-road-junctions', relation: 'the road pixel at a T junction centre is within deltaE 6 of a straight-road pixel of the same type (overlapping strips double-blend and fail this)', mutation: 'the junction pass bypassed', lookSwitch: 'junctions' },
  { id: 'P10', owner: 'C', title: 'sky box', frame: 'f01-desert-afternoon', relation: 'the top-row pixels are not the clear colour', mutation: 'sky box off', lookSwitch: 'sky' },
  { id: 'P11', owner: 'C', title: 'snow', frame: 'f06-snow-bitter-winter', relation: 'at least N bright moving points in the upper third over 1 s on Bitter Winter', mutation: 'snow off', lookSwitch: 'snow' },
  { id: 'P12', owner: 'D', title: 'UI layout', frame: 'f13-control-bars', relation: 'DOM rects of 10 control bar roles equal the .wnd rects times the scale (within 1 px)', mutation: 'the scale function changed', lookSwitch: null },
  { id: 'P13', owner: 'D', title: 'UI images', frame: 'f13-control-bars', relation: 'the command button 1 background equals the cropped atlas rect (pixel equal)', mutation: 'the atlas rect off by one', lookSwitch: null },
  { id: 'P14', owner: 'D', title: 'fonts', frame: 'f14-main-menu', relation: 'the measured text width of "Skirmish" in its face and size is within 5 percent of the expected metric', mutation: 'the font stack falls back to serif', lookSwitch: null },
  { id: 'P15', owner: 'C', title: 'music', frame: 'f14-main-menu', relation: 'the director sets Game_USA_01 at start, Game_Silent on its completion, Game_USA_02 after its timer (fake clock, real player channel)', mutation: 'the timer action ignored', lookSwitch: 'music' },
];
