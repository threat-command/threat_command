// What a soldier's firing clip does and where his weapon's muzzle is in it (`lib/glbClip.ts`; 2050 report 2026-10-24: "they partially bend in half and then a bullet comes out of their foot"),
// on synthetic clips and a synthetic rig.
import { describe, expect, it } from 'vitest';
import { carried, fireWindow, posedWorld, sampleChannel, trsMatrix } from '../lib/glbClip';
import type { Clip, PoseNode } from '../lib/glbClip';
import { aimedTip, transform } from '../lib/glbMuzzle';
import type { V3 } from '../lib/glbMuzzle';

const IDENT = [0, 0, 0, 1];
const quatZ = (deg: number): number[] => [0, 0, Math.sin((deg * Math.PI) / 360), Math.cos((deg * Math.PI) / 360)];

/** A soldier's `shoot`: nine seconds; stands for a second, folds down to a kneel over a second and a half, holds the kneel and sways a little, as the shipped clip does. Pelvis and head only. */
function track(t: number): V3[] {
  const k = Math.min(1, Math.max(0, (t - 1) / 1.5)); // 0 standing, 1 kneeling
  const sway = t > 3 ? 0.02 * Math.sin(t * 1.3) : 0;
  const pelvisY = 1.29 - 0.77 * k;
  return [[-0.1, pelvisY + sway, 0], [0.2 * k, pelvisY + 0.9 + 0.1 * (1 - k) + sway, 0]];
}

describe('the held span of a firing clip', () => {
  const win = fireWindow(track, 9);

  it('there is one, inside the clip', () => {
    expect(win).not.toBeNull();
    expect(win!.to).toBeGreaterThan(win!.from);
    expect(win!.from).toBeGreaterThanOrEqual(0);
    expect(win!.to).toBeLessThanOrEqual(9);
  });

  it('starts after the drop to the knee is over, never in the stand or the fold (the part that showed as "bent in half")', () => {
    // the fold ends at 2.5 s: the span starts at least half a second after the body has come to rest
    expect(win!.from).toBeGreaterThanOrEqual(3);
  });

  it('is long enough to loop and its ends are alike (the loop shows no jump)', () => {
    expect(win!.to - win!.from).toBeGreaterThanOrEqual(1);
    const a = track(win!.from), b = track(win!.to);
    const jump = Math.hypot(a[0]![1] - b[0]![1], a[1]![1] - b[1]![1]);
    expect(jump).toBeLessThan(0.05);
  });

  it('every pose in it has the pelvis at the kneeling height, not the standing one', () => {
    for (let t = win!.from; t <= win!.to; t += 0.1) expect(track(t)[0]![1]).toBeLessThan(0.6);
  });

  it('is null for a clip that never comes to rest (a walk), so such a clip is left to play as it is', () => {
    const walk = (t: number): V3[] => [[0, 1.2 + 0.3 * Math.sin(t * 6), 0], [0, 2 + 0.3 * Math.sin(t * 6), 0]];
    expect(fireWindow(walk, 5)).toBeNull();
  });

  it('is null for a clip with no length', () => {
    expect(fireWindow(track, 0)).toBeNull();
  });
});

describe('sampling a track', () => {
  it('blends two keys linearly in time', () => {
    const ch = { node: 'a', path: 'translation' as const, times: [0, 2], values: [[0, 0, 0], [2, 4, 6]] };
    expect(sampleChannel(ch, 1)).toEqual([1, 2, 3]);
    expect(sampleChannel(ch, -1)).toEqual([0, 0, 0]);
    expect(sampleChannel(ch, 9)).toEqual([2, 4, 6]);
  });
  it('turns a rotation through the middle, renormalised', () => {
    const ch = { node: 'a', path: 'rotation' as const, times: [0, 1], values: [IDENT, quatZ(90)] };
    const q = sampleChannel(ch, 0.5);
    expect(Math.hypot(...q)).toBeCloseTo(1, 9);
    expect(q[2]).toBeCloseTo(Math.sin((45 * Math.PI) / 360), 3);
  });
});

describe('a clip laid over a rig', () => {
  // an arm: a shoulder at the origin, a hand one unit along x; the weapon's two ends are carried by the hand
  const nodes: PoseNode[] = [
    { parent: -1, name: 'Root', t: [0, 0, 0], r: IDENT, s: [1, 1, 1] },
    { parent: 0, name: 'Shoulder', t: [0, 1, 0], r: IDENT, s: [1, 1, 1] },
    { parent: 1, name: 'Hand', t: [1, 0, 0], r: IDENT, s: [1, 1, 1] },
  ];
  const lift90: Clip = { name: 'aim', duration: 1, channels: [{ node: 'Shoulder', path: 'rotation', times: [0, 1], values: [IDENT, quatZ(90)] }] };

  it('a node with no track stays at rest; one with a track takes it', () => {
    const rest = posedWorld(nodes, lift90, 0);
    expect([rest[2]![12], rest[2]![13], rest[2]![14]].map((v) => Math.round(v! * 1e6) / 1e6)).toEqual([1, 1, 0]);
    const up = posedWorld(nodes, lift90, 1); // the arm raised 90 degrees about z: the hand, one unit from the shoulder, is straight above it
    expect(up[2]![12]).toBeCloseTo(0, 6);
    expect(up[2]![13]).toBeCloseTo(2, 6);
  });

  it('a point fixed to the hand goes where the hand goes (carried)', () => {
    const rest = posedWorld(nodes, lift90, 0);
    const up = posedWorld(nodes, lift90, 1);
    const tip: V3 = [1.5, 1, 0]; // half a unit beyond the hand at rest, pointing forward
    const moved = carried(tip, rest[2]!, up[2]!);
    expect(moved[0]).toBeCloseTo(0, 6);
    expect(moved[1]).toBeCloseTo(2.5, 6); // the weapon points up now
  });

  it('trsMatrix puts translation in the last column and scale on the axes', () => {
    const m = trsMatrix([1, 2, 3], IDENT, [2, 2, 2]);
    expect(transform(m, [1, 0, 0])).toEqual([3, 2, 3]);
  });
});

describe('the muzzle of a held weapon', () => {
  // a rifle modelled in the T-pose pointing UP the y axis from the hand (stock down at y 0.8, muzzle end at y 1.4, both on the hand); the hand's own pose lays it forward along x
  const weapon: { p: V3; j: number }[] = [];
  for (let y = 0.8; y <= 1.4001; y += 0.05) weapon.push({ p: [0.2, y, 0.9], j: 5 });
  const layForward = (p: V3): V3 => [0.3 + (p[1] - 0.8), 1.2, 0.1 + (p[0] - 0.2)]; // along +x in the aim pose; its stock end (y 0.8) is the back

  it('is the end the pose carries forward (the muzzle), not the end that is furthest from the hand in the T-pose', () => {
    const tip = aimedTip(weapon, (p) => layForward(p))!;
    expect(tip.joint).toBe(5);
    expect(tip.at[1]).toBeGreaterThan(1.3); // the muzzle end of the model, at y 1.4
    // the old rule picked the end farthest from the hand: with the hand at the stock (y 0.8) that is the same end here, so lay the weapon the other way up to tell the rules apart
    const flipped = aimedTip(weapon, (p) => [0.3 + (1.4 - p[1]), 1.2, 0.1])!;
    expect(flipped.at[1]).toBeLessThan(0.9); // now the stock-side vertices of the model point forward, and the tip follows the pose
  });

  it('averages the far few percent, so one stray vertex does not pick it', () => {
    const rifle = [...weapon, { p: [0.2, 3, 0.9] as V3, j: 5 }];
    const tip = aimedTip(rifle, (p) => (p[1] > 2 ? [0.3, 1.2, 0.1] : layForward(p)))!; // the stray vertex is carried to the stock side
    expect(tip.at[1]).toBeGreaterThan(1.3);
  });

  it('is null for a weapon with no vertices', () => {
    expect(aimedTip([], (p) => p)).toBeNull();
  });
});
