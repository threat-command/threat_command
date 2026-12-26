// The snapshot's silence byte (v12, layout.ts; combat/silence.ts `silenceSecondsLeft`): what the client draws the Argent Hush's silence from. Every viewer that sees a silenced object
// is told it (its owner and the player who pulsed), counting whole seconds down to 0; nothing else carries it; and encoding it never touches the world hash.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { createSnapshotEncoder } from '../../src/snapshot/encode';
import { decodeSnapshot } from '../../src/snapshot/decode';
import { silenceSecondsLeft } from '../../src/combat/silence';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const PULSE = 'u2050.Ability_HushPulse';
const ARGENT = 1;
const KILN = 2;

function press(w: U2050World, hush: SimObject): void {
  for (const s of w.world.powers.slotsOf(hush)) if (s.def.id === PULSE) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
  w.world.enqueue({ type: 'specialPower', player: hush.owner, objects: [hush.id], power: PULSE } as never);
  w.run(1);
}

/** The silence byte of each object id in `viewer`'s snapshot (omniscient when undefined); an id the viewer is not sent is absent. */
function bytes(w: U2050World, viewer?: number): Map<number, number> {
  const s = decodeSnapshot(createSnapshotEncoder().encode(w.world, viewer));
  const out = new Map<number, number>();
  for (let i = 0; i < s.count; i++) out.set(s.id[i] as number, s.silence?.[i] ?? -1);
  return out;
}

describe('the silence byte', () => {
  it('rounds the ticks left up to whole seconds, 0 once over', () => {
    expect(silenceSecondsLeft(undefined, 10)).toBe(0);
    expect(silenceSecondsLeft(160, 10)).toBe(5); // 150 ticks
    expect(silenceSecondsLeft(160, 11)).toBe(5); // 149 ticks
    expect(silenceSecondsLeft(160, 130)).toBe(1); // 30 ticks
    expect(silenceSecondsLeft(160, 159)).toBe(1);
    expect(silenceSecondsLeft(160, 160)).toBe(0);
    expect(silenceSecondsLeft(100000, 0)).toBe(255);
  });

  it('is sent for each silenced object to its owner and to the pulser, counts down, and ends with the silence; the Hush and the far unit read 0', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const st = w.make('u2050.Static', KILN, 800, 650);
    const vesper = w.make('u2050.Vesper', KILN, 900, 640);
    const far = w.make('u2050.Ram', KILN, 800, 720); // 220 away: outside the 200
    w.run(2);
    expect(bytes(w).get(st.id), 'nothing is silenced before the press').toBe(0);
    press(w, hush);
    for (const viewer of [undefined, ARGENT, KILN]) {
      const b = bytes(w, viewer);
      expect(b.get(st.id), `viewer ${viewer}`).toBe(5);
      expect(b.get(vesper.id), `viewer ${viewer}`).toBe(5);
      expect(b.get(hush.id), `viewer ${viewer}`).toBe(0);
      if (b.has(far.id)) expect(b.get(far.id), `viewer ${viewer}`).toBe(0);
    }
    // every tick to the end: the byte is non-zero exactly while the sim holds the status, and steps 5, 4, 3, 2, 1, 0, about 30 ticks each
    const seen: number[] = [bytes(w, KILN).get(st.id) as number];
    for (let t = 0; t < 170; t++) {
      w.run(1);
      const b = bytes(w, KILN).get(st.id) as number;
      expect(b > 0, `tick ${w.world.tick}`).toBe(hasStatus(st.status, 'silenced'));
      seen.push(b);
    }
    const steps = seen.filter((b, i) => i === 0 || b !== seen[i - 1]);
    expect(steps).toEqual([5, 4, 3, 2, 1, 0]);
    for (const v of [4, 3, 2]) expect(seen.filter((b) => b === v)).toHaveLength(30);
    expect(seen.filter((b) => b > 0).length, 'the silence lasts 150 ticks, the press tick seen first').toBeGreaterThanOrEqual(149);
    expect(seen.filter((b) => b > 0).length).toBeLessThanOrEqual(150);
  });

  it('is view data: a world encoded every tick hashes the same as one never encoded', () => {
    const run = (encode: boolean): string[] => {
      const w = u2050World(3);
      const hush = w.make('u2050.Hush', ARGENT, 800, 500);
      w.make('u2050.Static', KILN, 800, 650);
      w.run(2);
      press(w, hush);
      const enc = createSnapshotEncoder();
      const out: string[] = [];
      for (let t = 0; t < 40; t++) {
        if (encode) { enc.encode(w.world, ARGENT); enc.encode(w.world, KILN); }
        w.run(5);
        out.push(String(w.world.hash()));
      }
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });
});
