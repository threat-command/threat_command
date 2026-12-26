// The v5 snapshot with the REAL disguise module (the Bomb Truck's stealth, not the phase 0 stand-in slot): an enemy viewer is told the disguise and never the true template; the owner and its
// allies keep the truth plus the disguise to draw; the model changes at the halfway point of the transition and the snapshot follows; a revealed truck is itself again for everybody.
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot } from '../../src';
import { cWorld } from '../fixtures/glaCWorld';

const rowOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): number => [...snap.id].indexOf(id);

function game() {
  const w = cWorld();
  const truck = w.spawn('fxgc.BombTruck', 1, 300, 300);
  const crusader = w.spawn('fxgc.Crusader', 2, 360, 300); // beside the truck: USA sees it, and it is the template the truck copies
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: crusader.id });
  return { w, truck, crusader };
}

describe('snapshot v5 with the real disguise', () => {
  it('before the model changes the enemy snapshot has no row for the truck; after it, an enemy sees a USA Crusader and the true template is nowhere in its buffer', () => {
    const { w, truck } = game();
    w.step(20);
    let snap = decodeSnapshot(encodeSnapshot(w.world, 2));
    let i = rowOf(snap, truck.id);
    // the module is on (stealthed) but the model has not changed: an enemy sees nothing of it for the first half of the transition (VisionService.sightOf hides a stealthed, undisguised object)
    expect(i).toBe(-1);
    expect(snap.templateTable).not.toContain('fxgc.BombTruck');
    w.step(30);
    snap = decodeSnapshot(encodeSnapshot(w.world, 2));
    i = rowOf(snap, truck.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(snap.templateTable[snap.template[i] as number]).toBe('fxgc.Crusader');
    expect(snap.owner[i]).toBe(2);
    expect(snap.templateTable[(snap.disguiseTemplate[i] as number) - 1]).toBe('fxgc.Crusader');
    expect(snap.disguisePlayer[i]).toBe(2);
    expect(snap.templateTable).not.toContain('fxgc.BombTruck');
  });

  it('the owner and its ally are told the truth and the disguise to draw in true colours; China (an enemy) sees the copy', () => {
    const { w, truck } = game();
    w.step(50);
    for (const viewer of [1, 4]) {
      const snap = decodeSnapshot(encodeSnapshot(w.world, viewer));
      const i = rowOf(snap, truck.id);
      if (i < 0) continue; // an ally far away does not see it at all
      expect(snap.templateTable[snap.template[i] as number], `viewer ${viewer}`).toBe('fxgc.BombTruck');
      expect(snap.owner[i]).toBe(1);
      expect(snap.templateTable[(snap.disguiseTemplate[i] as number) - 1]).toBe('fxgc.Crusader');
      expect(snap.disguisePlayer[i]).toBe(1);
    }
    const china = decodeSnapshot(encodeSnapshot(w.world, 3));
    const j = rowOf(china, truck.id);
    if (j >= 0) expect(china.templateTable[china.template[j] as number]).toBe('fxgc.Crusader');
  });

  it('once revealed the truck is itself for everybody (both arrays 0)', () => {
    const { w, truck } = game();
    w.step(50);
    w.spawn('fxgc.Scanner', 2, 330, 330); // a detector beside it
    w.step(120);
    const snap = decodeSnapshot(encodeSnapshot(w.world, 2));
    const i = rowOf(snap, truck.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(snap.templateTable[snap.template[i] as number]).toBe('fxgc.BombTruck');
    expect([snap.disguiseTemplate[i], snap.disguisePlayer[i]]).toEqual([0, 0]);
  });
});
