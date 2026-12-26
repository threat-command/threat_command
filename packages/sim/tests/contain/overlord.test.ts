// OverlordContain and HelixContain (OverlordContain.cpp, HelixContain.cpp; plan 6.10; docs/components/overlord-contain.md).
// The Overlord carries one portable structure (a bunker); once it does, the Overlord's contain calls go to the bunker's contain.
// The Helix carries its portable structure outside the passenger list.
import { describe, expect, it } from 'vitest';
import type { OpenContainSlot, SimObject } from '../../src';
import { hasStatus } from '../../src';
import { makeCWorld } from '../fixtures/baseC';
import type { CWorld } from '../fixtures/baseC';

const slot = (o: SimObject): OpenContainSlot => o.slots.contain as OpenContainSlot;
const kill = (w: CWorld, o: SimObject): void =>
  w.world.kill(o.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
const bunkerOf = (w: CWorld, overlord: SimObject): SimObject => {
  const b = w.world.objects().find((o) => o.template.id === 'fx.C.Bunker' && o.containedBy === overlord.id);
  if (b === undefined) throw new Error('no bunker');
  return b;
};

describe('container.overlord', () => {
  it('payloadTemplateName makes the bunker when the Overlord is complete, and the contain calls then go to the bunker (GEN-C-V1)', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const bunker = bunkerOf(w, ov);
    expect(bunker.owner).toBe(1);
    expect(slot(ov).isOverlordStyle()).toBe(true);
    // redirected: capacity, use and passengers are the bunker's, and an infantry unit is valid for the Overlord
    expect([slot(ov).capacity(), slot(ov).used(), slot(ov).passengers()]).toEqual([5, 0, []]);
    const r = w.make('fx.C.Rider');
    expect(slot(ov).canContain(r)).toBe(true);
    expect(slot(ov).add(r)).toBe(true);
    expect(r.containedBy).toBe(bunker.id); // in the bunker, not the Overlord
    expect([slot(ov).used(), slot(ov).passengers()]).toEqual([1, [r.id]]);
    expect(slot(bunker).passengers()).toEqual([r.id]);
  });

  it('a second portable structure is refused: the first one fills the single slot, and a vehicle is not allowed in at all', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.OverlordBare', 1, 400, 400);
    expect(slot(ov).canContain(w.make('fx.C.Jeep'))).toBe(false);
    const b1 = w.make('fx.C.Bunker');
    expect(slot(ov).canContain(b1)).toBe(true);
    slot(ov).add(b1);
    expect(b1.containedBy).toBe(ov.id);
    // from now on the bunker's rules apply: infantry yes, another bunker no
    expect(slot(ov).canContain(w.make('fx.C.Bunker'))).toBe(false);
    expect(slot(ov).canContain(w.make('fx.C.Rider'))).toBe(true);
  });

  it('the rider sinks its experience into the Overlord: 150 points make the Overlord a veteran and leave the bunker regular (GEN-C-V2)', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const bunker = bunkerOf(w, ov);
    bunker.slots.experience!.add(150);
    expect(ov.slots.experience!.level).toBe('veteran');
    expect(ov.slots.experience!.value).toBe(150);
    expect(bunker.slots.experience!.level).toBe('regular');
    expect(bunker.slots.experience!.value).toBe(0);
  });

  it('the bunker and its riders follow the Overlord', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const r = w.make('fx.C.Rider');
    slot(ov).add(r);
    ov.pos.x = 520;
    ov.pos.y = 380;
    w.run(2);
    expect([bunkerOf(w, ov).pos.x, bunkerOf(w, ov).pos.y]).toEqual([520, 380]);
    expect([r.pos.x, r.pos.y]).toEqual([520, 380]);
  });

  it('firing: the bunker rider fires through an Overlord that allows it, and nothing fires through one that does not (GEN-C-V3)', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const bare = w.make('fx.C.OverlordBare', 1, 700, 400);
    const bunker = bunkerOf(w, ov);
    const infantry = w.make('fx.C.Rider');
    slot(ov).add(infantry);
    const bare2 = w.make('fx.C.Bunker');
    slot(bare).add(bare2);
    const inBare = w.make('fx.C.Rider');
    slot(bare).add(inBare);
    expect(slot(ov).passengerMayFire(bunker)).toBe(true); // the portable structure itself
    expect(slot(bunker).passengerMayFire(infantry)).toBe(true); // decided by the Overlord it rides on
    expect(slot(bare).passengerMayFire(bare2)).toBe(false);
    expect(slot(bare2).passengerMayFire(inBare)).toBe(false);
    expect(slot(ov).passengerMayFire(w.make('fx.C.Truck'))).toBe(false); // vehicles never fire from inside
  });

  it('evacuate goes to the bunker: its passengers leave, the bunker stays (GEN-C-V4)', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const bunker = bunkerOf(w, ov);
    const riders = [w.make('fx.C.Rider'), w.make('fx.C.Rider')];
    for (const r of riders) slot(ov).add(r);
    w.world.step();
    w.world.enqueue({ type: 'evacuate', player: 1, objects: [ov.id] });
    w.run(15);
    expect(riders.every((r) => r.containedBy === null)).toBe(true);
    expect(bunker.containedBy).toBe(ov.id);
  });

  it('when the Overlord dies the bunker dies first and its riders are put out (GEN-C-V5)', () => {
    const w = makeCWorld();
    const ov = w.make('fx.C.Overlord', 1, 400, 400);
    const bunker = bunkerOf(w, ov);
    const r = w.make('fx.C.Rider');
    slot(ov).add(r);
    kill(w, ov);
    expect(hasStatus(bunker.status, 'dying')).toBe(true);
    expect(r.containedBy).toBeNull();
    expect(hasStatus(r.status, 'dying')).toBe(false);
    expect(bunker.containedBy).toBeNull();
  });
});

describe('container.helix', () => {
  it('payloadTemplateName rides outside the passenger list, held, and the passengers still use the slots (GEN-C-V6)', () => {
    const w = makeCWorld();
    const hx = w.make('fx.C.Helix', 1, 400, 400, 60);
    const portable = w.world.objects().find((o) => o.template.id === 'fx.C.Bunker') as SimObject;
    expect(portable.containedBy).toBe(hx.id);
    expect(slot(hx).passengers()).toEqual([]);
    expect(slot(hx).used()).toBe(0);
    expect(slot(hx).canContain(w.make('fx.C.Bunker'))).toBe(false); // the portable slot is taken and a bunker is no passenger
    const r = w.make('fx.C.Rider');
    expect(slot(hx).add(r)).toBe(true);
    expect(slot(hx).passengers()).toEqual([r.id]);
  });

  it('the portable structure follows the helicopter\'s position and yaw; passengers ride 8 higher (GEN-C-V7)', () => {
    const w = makeCWorld();
    const hx = w.make('fx.C.Helix', 1, 400, 400, 60);
    const portable = w.world.objects().find((o) => o.template.id === 'fx.C.Bunker') as SimObject;
    const r = w.make('fx.C.Rider');
    slot(hx).add(r);
    hx.pos.x = 450;
    hx.pos.y = 470;
    hx.pos.z = 80;
    hx.yaw = 1.5;
    w.run(2);
    // the helicopter falls a little under gravity (it has a ground locomotor here), so compare with where it ended up
    expect([portable.pos.x, portable.pos.y, portable.pos.z, portable.yaw]).toEqual([450, 470, hx.pos.z, 1.5]);
    expect([r.pos.x, r.pos.y, r.pos.z]).toEqual([450, 470, hx.pos.z + 8]);
  });

  it('the portable structure always fires; infantry fire only when the helicopter allows it (GEN-C-V8)', () => {
    const w = makeCWorld();
    const hx = w.make('fx.C.Helix', 1, 400, 400, 60);
    const portable = w.world.objects().find((o) => o.template.id === 'fx.C.Bunker') as SimObject;
    const r = w.make('fx.C.Rider');
    slot(hx).add(r);
    expect(slot(hx).passengerMayFire(portable)).toBe(true);
    expect(slot(hx).passengerMayFire(r)).toBe(false);
    slot(hx).setPassengersAllowedToFire(true);
    expect(slot(hx).passengerMayFire(r)).toBe(true);
  });

  it('when the helicopter dies the portable structure dies with it and the passengers are put out', () => {
    const w = makeCWorld();
    const hx = w.make('fx.C.Helix', 1, 400, 400, 60);
    const portable = w.world.objects().find((o) => o.template.id === 'fx.C.Bunker') as SimObject;
    const r = w.make('fx.C.Rider');
    slot(hx).add(r);
    kill(w, hx);
    expect(hasStatus(portable.status, 'dying')).toBe(true);
    expect(r.containedBy).toBeNull();
  });
});
