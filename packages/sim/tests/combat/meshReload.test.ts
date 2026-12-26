// `meshReload` (FI-6a-9, docs/components/perch.md) beyond what the scenario `shrike-mesh-reload` reaches: the reload timer inside a save, and a Mesh node that dies in the middle of a wait.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { WEAPON_SLOTS } from '../../src';
import { MeshReload } from '../../src/combat/meshReload';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';

/** Rounds left over all of the aircraft's weapon slots. */
const rounds = (o: SimObject): number => WEAPON_SLOTS.reduce((n, s) => n + (weaponsOf(o)?.ammoOf(s).remaining ?? 0), 0);

/** A Command Hub (the Mesh node) with a power plant, and a Shrike in its Mesh with every clip emptied; 5 s (150 ticks) per round. */
const scene = () => {
  const w = u2050World(3);
  w.make('u2050.FusionPlant', 1, 100, 100);
  const hub = w.make('u2050.CommandHub', 1, 400, 330);
  const shrike = w.make('u2050.Shrike', 1, 300, 300);
  w.run(30);
  for (const s of WEAPON_SLOTS) weaponsOf(shrike)?.setClipPercentFull(s, 0, true);
  return { w, hub, shrike };
};

describe('the reload timer in a save', () => {
  const restored = (saved: unknown) => {
    const b = u2050World(3);
    b.world.restore(saved as never);
    return b;
  };

  it('a checkpoint taken mid-wait restores to the same hash and the Shrike regains the same round on the same tick', () => {
    const { w, shrike } = scene();
    w.run(70);
    expect(rounds(shrike)).toBe(0);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    const s2 = b.world.objects().find((o) => o.id === shrike.id) as SimObject;
    expect(b.world.hash()).toBe(w.world.hash());
    expect(rounds(s2)).toBe(0);
    // the first round is due 150 ticks after the wait began (tick ~30): a hundred ticks after the save it is in, and not before
    w.run(40);
    b.run(40);
    expect(rounds(shrike)).toBe(0);
    expect(rounds(s2)).toBe(0);
    w.run(60);
    b.run(60);
    expect(rounds(shrike)).toBe(1);
    expect(rounds(s2)).toBe(1);
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('a save that drops the start of the wait is refused at restore (the next round hangs on it)', () => {
    const { w } = scene();
    w.run(70);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof MeshReload, field: 'since' } }))) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp)).toThrow(/the restored world hashes/);
  });
});

describe('a Mesh node that dies in the middle of a wait', () => {
  it('stops the reload: no round is regained after it is gone, and the wait starts again from zero when a node returns', () => {
    const { w, hub, shrike } = scene();
    w.run(100); // 100 of the 150 ticks of the first wait
    expect(rounds(shrike)).toBe(0);
    w.world.kill(hub.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null }, killer: null });
    w.run(400);
    expect(rounds(shrike)).toBe(0);
    // a new node: the wait counts from the start, not from the one that was lost
    w.make('u2050.CommandHub', 1, 400, 330);
    const t0 = w.world.tick;
    expect(w.until(() => rounds(shrike) === 1, 400)).toBe(true);
    expect(w.world.tick - t0).toBeGreaterThanOrEqual(140);
  });

  it('control: with the node alive the same Shrike regains the round', () => {
    const { w, shrike } = scene();
    w.run(220);
    expect(rounds(shrike)).toBe(1);
  });
});

describe('a disabled Shrike', () => {
  it('regains no round while it is disabled, and the time spent disabled does not count: the wait starts again when it is back', () => {
    const { w, shrike } = scene();
    w.run(100); // 100 of the 150 ticks of the first wait
    w.world.setDisabled(shrike, 'emp', true);
    w.run(400);
    expect(rounds(shrike)).toBe(0);
    w.world.setDisabled(shrike, 'emp', false);
    w.run(130);
    expect(rounds(shrike)).toBe(0); // the old stretch (begun 500 ticks ago) would pay out on the first tick
    w.run(40);
    expect(rounds(shrike)).toBe(1);
  });

  it('a Shrike whose Mesh node is disabled regains none either', () => {
    const { w, hub, shrike } = scene();
    w.run(100);
    w.world.setDisabled(hub, 'emp', true);
    w.run(400);
    expect(rounds(shrike)).toBe(0);
  });
});
