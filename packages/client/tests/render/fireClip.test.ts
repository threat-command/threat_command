// How a 2050 soldier holds his aim while he fires (2050 report 2026-10-24: "they partially bend in half and then a bullet comes out of their foot"): the firing condition lasts one tick per
// shot, and the `shoot` clip is nine seconds from standing to kneeling. The state loops only the held span of the clip, and is kept between shots.
import { describe, expect, it } from 'vitest';
import { conditionBit, CONDITION_WORDS } from '@threat-command/packs/sim';
import { FIRE_HOLD_MS, FireHold, engaged, fireFrames, fireStateIndex, isFiringState } from '../../src/render/fireClip';

const words = (...names: string[]): Uint32Array => {
  const w = new Uint32Array(CONDITION_WORDS);
  for (const n of names) { const b = conditionBit(n); w[b >> 5] = ((w[b >> 5] as number) | (1 << (b & 31))) >>> 0; }
  return w;
};

describe('fire hold', () => {
  it('keeps the aim for the hold time after the last shot, not for the one tick the firing condition lasts', () => {
    const h = new FireHold();
    expect(h.step(false, 33)).toBe(false); // never fired
    expect(h.step(true, 33)).toBe(true); // the shot
    // the next frames have no firing condition; the soldier keeps his stance until the hold runs out
    let held = 0;
    for (let ms = 0; ms < 3000; ms += 33) if (h.step(false, 33)) held += 33;
    expect(held).toBeGreaterThan(FIRE_HOLD_MS - 70);
    expect(held).toBeLessThanOrEqual(FIRE_HOLD_MS);
  });

  it('a second shot inside the hold starts it again: a burst is one stance', () => {
    const h = new FireHold();
    h.step(true, 33);
    for (let i = 0; i < 20; i++) h.step(false, 33); // 660 ms
    expect(h.step(true, 33)).toBe(true);
    let held = 0;
    for (let ms = 0; ms < 3000; ms += 33) if (h.step(false, 33)) held += 33;
    expect(held).toBeGreaterThan(FIRE_HOLD_MS - 70);
  });

  it('reset drops it at once', () => {
    const h = new FireHold();
    h.step(true, 33);
    h.reset();
    expect(h.step(false, 33)).toBe(false);
  });
});

describe('firing conditions and states', () => {
  it('a weapon slot at work counts: the shot, the wait for the next one, the reload, the pre-attack; moving and idle do not', () => {
    expect(engaged(words('firingA'))).toBe(true);
    expect(engaged(words('firingC'))).toBe(true);
    expect(engaged(words('betweenFiringShotsA'))).toBe(true); // a sniper's 4.5 s between shots: he stays aimed
    expect(engaged(words('reloadingB'))).toBe(true);
    expect(engaged(words('preattackA'))).toBe(true);
    expect(engaged(words('moving', 'damaged'))).toBe(false);
    expect(engaged(words())).toBe(false);
  });
  it('a firing state is one whose alternative requires a firing condition', () => {
    expect(isFiringState([['firingA']])).toBe(true);
    expect(isFiringState([['moving'], ['firingB', 'night']])).toBe(true);
    expect(isFiringState([['moving']])).toBe(false);
    expect(isFiringState([[]])).toBe(false);
  });
  const states = [
    { conditions: [[]], animations: [{ clip: 'idle', asset: 'a.glb' }] },
    { conditions: [['moving']], animations: [{ clip: 'walk', asset: 'a.glb' }] },
    { conditions: [['firingA']], animations: [{ clip: 'shoot', asset: 'a.glb' }] },
    { conditions: [['dying']], animations: [{ clip: 'fall', asset: 'a.glb' }] },
  ];
  it('the state that plays the fire clip is the firing state with that clip (case aside)', () => {
    expect(fireStateIndex(states, { clip: 'Shoot', from: 4, to: 5.5 })).toBe(2);
    expect(fireStateIndex(states, { clip: 'fall', from: 0, to: 1 })).toBe(-1); // a clip of a state that is not a firing one
    expect(fireStateIndex(states, undefined)).toBe(-1);
  });
});

describe('the looped span of the clip', () => {
  it('is the data window in frames of the clip, clamped to the clip', () => {
    expect(fireFrames({ clip: 'shoot', from: 4.2, to: 5.7 }, 60, 0, 542.5)).toEqual({ from: 4.2 * 60, to: 5.7 * 60 });
    expect(fireFrames({ clip: 'shoot', from: 7.8, to: 9.04 }, 60, 0, 500)).toEqual({ from: 7.8 * 60, to: 500 });
  });
  it('is nothing for an empty window (the whole clip plays, as before)', () => {
    expect(fireFrames({ clip: 'shoot', from: 20, to: 21 }, 60, 0, 500)).toBeNull();
  });
});
