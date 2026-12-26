// Which structure hums are audible for the camera: range, the nearest of each template, the ambient pool, the shroud.
import { describe, expect, it } from 'vitest';
import { CHANNELS } from '../../src/audio/budget';
import type { LoopSpec } from '../../src/audio/loopBank';
import { LoopBank } from '../../src/audio/loopBank';

const spec = (id: number, x: number, o: Partial<LoopSpec> = {}): LoopSpec =>
  ({ id, key: 'ReactorAmbient', at: { x, y: 0 }, minRange: 40, maxRange: 350, volume: 0.35, limit: 1, shrouded: false, files: ['a.ogg'], ...o });
const L = { x: 0, y: 0 };
const audible = (b: LoopBank): number[] => [...b.entries()].filter((e) => e.audible).map((e) => e.spec.id).sort((a, c) => a - c);

describe('LoopBank', () => {
  it('the ambient pool is six channels of its own, beside the original three', () => {
    expect(CHANNELS.ambient).toBe(6);
    expect(CHANNELS.world).toBe(25);
    expect(new LoopBank().channels).toBe(6);
  });

  it('a loop is audible inside its maxRange, loudest within minRange, and silent beyond (the pause and the resume)', () => {
    const b = new LoopBank();
    b.add(spec(1, 30));
    b.update(L, null);
    expect(b.get(1)).toMatchObject({ audible: true, gain: 1 });
    b.update({ x: -195, y: 0 }, null); // 225 away: half way from 40 to 350 is 195, so a bit under half gain
    expect(b.get(1)?.audible).toBe(true);
    expect(b.get(1)?.gain).toBeCloseTo(1 - (225 - 40) / 310, 5);
    expect(b.update({ x: -400, y: 0 }, null)).toBe(true); // out of range: paused, and the change is reported
    expect(b.get(1)).toMatchObject({ audible: false, gain: 0 });
    expect(b.update({ x: 0, y: 0 }, null)).toBe(true); // back: resumes
    expect(b.get(1)?.audible).toBe(true);
    expect(b.update({ x: 0, y: 0 }, null)).toBe(false); // nothing changed: nothing to do
  });

  it('five Reactors in range are one voice, the nearest; the camera moving re-elects', () => {
    const b = new LoopBank();
    [100, 150, 200, 250, 300].forEach((x, i) => b.add(spec(i + 1, x)));
    b.update(L, null);
    expect(audible(b)).toEqual([1]);
    b.update({ x: 320, y: 0 }, null);
    expect(audible(b)).toEqual([5]);
    b.update({ x: 175, y: 0 }, null);
    expect(audible(b)).toEqual([2]); // 25 from the second, 25 from the third: the lower id wins the tie
  });

  it('each template has its own voice: a Core, a Reactor and a Fabricator in range all sound', () => {
    const b = new LoopBank();
    b.add(spec(1, 100, { key: 'CoreAmbient' }));
    b.add(spec(2, 100, { key: 'ReactorAmbient' }));
    b.add(spec(3, 100, { key: 'FabricatorAmbient' }));
    b.add(spec(4, 120, { key: 'ReactorAmbient' }));
    b.update(L, null);
    expect(audible(b)).toEqual([1, 2, 3]);
  });

  it('a voice already sounding keeps its place against a rival a hair farther away (no flapping at the midpoint)', () => {
    const b = new LoopBank();
    b.add(spec(1, 100));
    b.add(spec(2, 200));
    b.update({ x: 140, y: 0 }, null); // 40 from the first, 60 from the second
    expect(audible(b)).toEqual([1]);
    b.update({ x: 152, y: 0 }, null); // 52 from the first, 48 from the second: nearer, but not by a tenth
    expect(audible(b)).toEqual([1]);
    b.update({ x: 170, y: 0 }, null); // clearly nearer the second
    expect(audible(b)).toEqual([2]);
  });

  it('a loop that is out of range does not count as the nearest: the next one sounds', () => {
    const b = new LoopBank();
    b.add(spec(1, 1000)); // far out of range
    b.add(spec(2, 300));
    b.update(L, null);
    expect(audible(b)).toEqual([2]);
  });

  it('at most six hums sound whatever the number of templates; the loudest are kept', () => {
    const b = new LoopBank();
    for (let i = 0; i < 9; i++) b.add(spec(i + 1, 50 + i * 30, { key: `T${i}Ambient` }));
    b.update(L, null);
    expect(audible(b)).toEqual([1, 2, 3, 4, 5, 6]);
    b.update({ x: 400, y: 0 }, null); // now the far end is nearest
    expect(audible(b)).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it('a shrouded-type event is silent over ground the viewer cannot see, and sounds again when it is cleared', () => {
    const b = new LoopBank();
    b.add(spec(1, 100, { shrouded: true }));
    b.add(spec(2, 100, { key: 'OtherAmbient', shrouded: false }));
    let seen = 1;
    b.update(L, () => seen);
    expect(audible(b)).toEqual([2]);
    seen = 0;
    b.update(L, () => seen);
    expect(audible(b)).toEqual([1, 2]);
  });

  it('pan follows the side the hum is on, and removing a loop forgets it', () => {
    const b = new LoopBank();
    b.add(spec(1, 350 - 300, { maxRange: 5000 }));
    b.update({ x: -300, y: 0 }, null);
    expect(b.get(1)?.pan).toBeCloseTo(350 / 700);
    expect(b.remove(1)?.spec.id).toBe(1);
    expect(b.size).toBe(0);
  });

  it('adding the same object twice keeps one loop', () => {
    const b = new LoopBank();
    b.add(spec(1, 100));
    b.add(spec(1, 100));
    expect(b.size).toBe(1);
  });

  it('fifty hums re-elect in well under a millisecond a pass (an update runs four times a second)', () => {
    const b = new LoopBank();
    for (let i = 0; i < 50; i++) b.add(spec(i + 1, (i % 10) * 40, { key: `T${i % 3}Ambient` }));
    b.update(L, null);
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) b.update({ x: i, y: 0 }, null);
    const per = (performance.now() - t0) / 200;
    expect(per).toBeLessThan(2); // measured about 0.02 ms; the bound only catches an accidental quadratic-in-frames cost
  });
});
