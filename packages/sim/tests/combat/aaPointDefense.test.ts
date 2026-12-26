// The second job of the Argent Lumen and the Null Directive Packet (docs/components/aa-point-defense.md): with no enemy aircraft within its own anti-air range, the unit shoots down an enemy shell,
// ballistic missile or rocket aimed at it or at a friend within that range (the Lumen's lasers for nothing, the Packet's shot at the price of its one rocket and the reload); with an aircraft that
// near it leaves the shell alone and is the anti-air unit it was. Real 2050 rules and real units doing the shooting.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const LUMEN_SHOT = 'u2050.Weapon_LumenShot';

const shotsOf = (events: SimEvent[], weapon: string): number => events.filter((e) => e.type === 'weaponFired' && e.weapon === weapon).length;

interface Scene { w: U2050World; lumen: SimObject; friend: SimObject }

/** A Lumen at (800,800) and a Mason of the same side 100 east of it. */
function scene(edit?: (files: RulesFiles) => void): Scene {
  const w = u2050World(1, edit);
  const lumen = w.make('u2050.Lumen', ARGENT, 800, 800);
  const friend = w.make('u2050.Mason', ARGENT, 900, 800);
  return { w, lumen, friend };
}

/** One shooter of `template` 220 south of the target, ordered at it now. */
function shoot(w: U2050World, template: string, owner: number, target: SimObject, dx = 20): SimObject {
  const gun = w.make(template, owner, target.pos.x + dx, target.pos.y + 220);
  w.world.enqueue({ type: 'attackObject', player: owner, objects: [gun.id], target: target.id });
  return gun;
}

/** `n` Embers, each ordered 9 ticks after the one before, then 60 ticks to land. */
function volley(s: Scene, n: number, target: SimObject = s.friend): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    shoot(s.w, 'u2050.Ember', KILN, target, 20 + i * 6);
    out.push(...s.w.run(9));
  }
  out.push(...s.w.run(60));
  return out;
}

describe('the Lumen\'s point defence', () => {
  it('control: with no aircraft near, it shoots down a volley of five shells aimed at a neighbour, and none land', () => {
    const s = scene();
    const events = volley(s, 5);
    expect(shotsOf(events, LUMEN_SHOT)).toBe(5);
    expect(s.friend.slots.body!.health).toBe(260);
  });

  it('break it: with an enemy aircraft within 230 it leaves the shells alone, and they land', () => {
    const s = scene();
    s.w.make('u2050.Bison', KILN, 800, 1000); // hovering 200 south of the Lumen
    const events = volley(s, 5);
    expect(shotsOf(events, LUMEN_SHOT)).toBe(0);
    expect(s.friend.slots.body!.health).toBeLessThan(260);
  });

  it('near is the Lumen\'s own weapon range: an aircraft at 250 does not stop it, one at 220 does, and it is the rules\' 230', () => {
    const files = loadU2050Files();
    const objects = files['objects']!.entries as { id: string; weaponSets: { weapons: { ref: string }[] }[]; components: { type: string; config: Record<string, unknown> }[] }[];
    const lumen = objects.find((o) => o.id === 'u2050.Lumen')!;
    const gun = (files['weapons']!.entries as { id: string; range: number }[]).find((x) => x.id === lumen.weaponSets[0]!.weapons[0]!.ref)!;
    expect(gun.range).toBe(230);
    const point = lumen.components.filter((c) => c.type === 'aaPointDefense');
    expect(point.length).toBe(1);
    expect(point[0]!.config).toMatchObject({ clearRange: gun.range, scanRange: gun.range, slot: null });
    expect((files['weapons']!.entries as { id: string; range: number }[]).find((x) => x.id === 'u2050.Weapon_LumenShot')!.range).toBe(gun.range);

    const far = scene();
    far.w.make('u2050.Bison', KILN, 800, 1050); // 250 away
    expect(shotsOf(volley(far, 2), LUMEN_SHOT)).toBe(2);
    const near = scene();
    near.w.make('u2050.Bison', KILN, 800, 1020); // 220 away
    expect(shotsOf(volley(near, 2), LUMEN_SHOT)).toBe(0);
  });

  it('the aircraft has to be an enemy: a friendly aircraft beside the Lumen does not stop it', () => {
    const s = scene();
    s.w.make('u2050.Stratos', ARGENT, 800, 900);
    expect(shotsOf(volley(s, 2), LUMEN_SHOT)).toBe(2);
  });

  it('a drone is not an aircraft: with an enemy drone beside it the Lumen shoots shells down and shoots the drone too', () => {
    const s = scene();
    const drone = s.w.make('u2050.SwarmDrone', FRAY, 800, 900);
    const events = volley(s, 2);
    expect(shotsOf(events, LUMEN_SHOT)).toBe(2);
    expect(drone.slots.body!.health).toBeLessThan(90);
    expect(events.filter((e) => e.type === 'weaponFired' && e.source === s.lumen.id && e.weapon !== LUMEN_SHOT).length).toBeGreaterThan(0);
  });

  it('an aircraft nobody can attack does not count: an enemy Nanite Cloud swarm 200 away does not stop the Lumen shooting five shells down', () => {
    const s = scene();
    s.w.make('u2050.DroneCloudSwarm', FRAY, 800, 1000); // inside 230, kind aircraft, but unattackable
    expect(shotsOf(volley(s, 5), LUMEN_SHOT)).toBe(5);
  });

  it('the aircraft leaves: the defence is back on the next shell (the rule reads the sky as it is, not a latched state)', () => {
    const s = scene();
    const bison = s.w.make('u2050.Bison', KILN, 800, 1000);
    expect(shotsOf(volley(s, 1), LUMEN_SHOT)).toBe(0); // the aircraft is near: no shot
    s.w.world.enqueue({ type: 'debug.kill', player: KILN, objects: [bison.id] } as never);
    s.w.run(30);
    expect(shotsOf(volley(s, 1), LUMEN_SHOT)).toBeGreaterThanOrEqual(1);
  });

  it('a shot aimed at the ground, at an enemy, or at a friend beyond 230 is left alone', () => {
    const far = scene();
    const stranger = far.w.make('u2050.Mason', ARGENT, 1100, 800); // 300 away
    expect(shotsOf(volley(far, 1, stranger), LUMEN_SHOT)).toBe(0);
    const foe = scene();
    const enemy = foe.w.make('u2050.Mason', FRAY, 850, 800);
    expect(shotsOf(volley(foe, 1, enemy), LUMEN_SHOT)).toBe(0);
  });

  it('it stops a shell, a ballistic missile and a guided missile alike', () => {
    for (const [template, owner, from] of [['u2050.Ember', KILN, 1140], ['u2050.Longbow', FRAY, 1140], ['u2050.Lancer', KILN, 960]] as const) {
      const s = scene();
      const gun = s.w.make(template, owner, 900, from);
      s.w.world.enqueue({ type: 'attackObject', player: owner, objects: [gun.id], target: s.friend.id });
      expect(shotsOf(s.w.run(120), LUMEN_SHOT), template).toBeGreaterThanOrEqual(1);
    }
  });

  it('only the kinds the rules list: with ballistic missiles left off its list the Lumen lets a Longbow\'s missile through', () => {
    const edit = (files: RulesFiles): void => {
      for (const o of files['objects']!.entries as { id: string; components: { type: string; config: { primaryTargetTypes: string[] } }[] }[]) {
        if (o.id !== 'u2050.Lumen') continue;
        for (const c of o.components) if (c.type === 'aaPointDefense') c.config.primaryTargetTypes = c.config.primaryTargetTypes.filter((k) => k !== 'ballisticMissile');
      }
    };
    const s = scene(edit);
    const gun = s.w.make('u2050.Longbow', FRAY, 900, 1140);
    s.w.world.enqueue({ type: 'attackObject', player: FRAY, objects: [gun.id], target: s.friend.id });
    expect(shotsOf(s.w.run(120), LUMEN_SHOT)).toBe(0);
  });

  it('a disabled Lumen stops nothing', () => {
    const s = scene();
    s.w.world.setDisabled(s.lumen, 'emp', true);
    expect(shotsOf(volley(s, 2), LUMEN_SHOT)).toBe(0);
  });

  it('with an aircraft near it is still the anti-air unit it was: it fires its lasers at the aircraft', () => {
    const s = scene();
    const bison = s.w.make('u2050.Bison', KILN, 800, 1000);
    const events = s.w.run(150);
    expect(events.filter((e) => e.type === 'weaponFired' && e.source === s.lumen.id).length).toBeGreaterThan(0);
    expect(bison.slots.body!.health).toBeLessThan(bison.slots.body!.maxHealth);
  });
});

// ---- the Null Directive Packet ----

const NULL = 1;
const PACKET_SHOT = 'u2050.Weapon_PacketShot';
const PACKET_ROCKET = 'u2050.Weapon_PacketRocket';
const PLAYERS = [
  { index: NULL, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: KILN, relation: 'enemies' as const }, { with: FRAY, relation: 'enemies' as const }] },
  { index: KILN, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: FRAY, relation: 'enemies' as const }] },
  { index: FRAY, faction: 'u2050.FactionFray', color: 3, money: 100000 },
];

interface PacketScene { w: U2050World; packet: SimObject; friend: SimObject }

/** A powered Packet at (800,800) and a Tote of the same side 100 east of it. */
function packetScene(edit?: (files: RulesFiles) => void): PacketScene {
  const w = u2050World(1, edit, 300, undefined, PLAYERS);
  const packet = w.make('u2050.Packet', NULL, 800, 800);
  w.make('u2050.Reactor', NULL, 500, 500);
  const friend = w.make('u2050.Tote', NULL, 900, 800);
  return { w, packet, friend };
}
const ready = (o: SimObject): number => weaponsOf(o)!.roundsReady('primary');

/** Ember shells at the friend, `n` of them 9 ticks apart, then 60 ticks to land. */
function packetVolley(s: PacketScene, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    shoot(s.w, 'u2050.Ember', KILN, s.friend, 20 + i * 6);
    out.push(...s.w.run(9));
  }
  out.push(...s.w.run(60));
  return out;
}

describe('the Packet\'s point defence', () => {
  it('control: with no aircraft near, it shoots down a shell aimed at a neighbour for its one rocket, and the next shells land while the rocket reloads', () => {
    const s = packetScene();
    expect(ready(s.packet)).toBe(1);
    const events = packetVolley(s, 3);
    expect(shotsOf(events, PACKET_SHOT)).toBe(1);
    expect(s.friend.slots.body!.health).toBeLessThan(s.friend.slots.body!.maxHealth); // the second and third shells landed
    expect(ready(s.packet)).toBe(0);
  });

  it('the shot costs the reload: the rocket is back after 4 s, and the Packet shoots down a shell again', () => {
    const s = packetScene();
    packetVolley(s, 1);
    expect(ready(s.packet)).toBe(0);
    expect(weaponsOf(s.packet)!.clipReloadTicks('primary')).toBe(4 * 30);
    let back = -1;
    for (let t = 1; t <= 200 && back < 0; t++) { s.w.run(1); if (ready(s.packet) === 1) back = t; }
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(4 * 30);
    expect(shotsOf(packetVolley(s, 1), PACKET_SHOT)).toBeGreaterThanOrEqual(1);
  });

  it('break it: with an enemy aircraft within 220 it leaves the shells alone and keeps its rocket for the aircraft', () => {
    const s = packetScene();
    s.w.make('u2050.Bison', KILN, 800, 1000); // hovering 200 south
    const events = packetVolley(s, 2);
    expect(shotsOf(events, PACKET_SHOT)).toBe(0);
    expect(shotsOf(events, PACKET_ROCKET)).toBeGreaterThanOrEqual(1); // its anti-air job is the same as before
  });

  it('near is the Packet\'s own rocket range: an aircraft at 240 does not stop it, one at 210 does; the numbers are the rules\'', () => {
    const files = loadU2050Files();
    const objects = files['objects']!.entries as { id: string; weaponSets: { weapons: { ref: string }[] }[]; components: { type: string; config: Record<string, unknown> }[] }[];
    const packet = objects.find((o) => o.id === 'u2050.Packet')!;
    const weapons = files['weapons']!.entries as { id: string; range: number; clipSize: number; clipReloadMs: number }[];
    const rocket = weapons.find((x) => x.id === packet.weaponSets[0]!.weapons[0]!.ref)!;
    expect(rocket).toMatchObject({ range: 220, clipSize: 1, clipReloadMs: 4000 });
    const point = packet.components.filter((c) => c.type === 'aaPointDefense');
    expect(point.length).toBe(1);
    expect(point[0]!.config).toMatchObject({ clearRange: rocket.range, scanRange: rocket.range, slot: 'primary' });
    expect(weapons.find((x) => x.id === PACKET_SHOT)!.range).toBe(rocket.range);

    const far = packetScene();
    far.w.make('u2050.Bison', KILN, 800, 1040);
    expect(shotsOf(packetVolley(far, 1), PACKET_SHOT)).toBe(1);
    const near = packetScene();
    near.w.make('u2050.Bison', KILN, 800, 1010);
    expect(shotsOf(packetVolley(near, 1), PACKET_SHOT)).toBe(0);
  });

  it('a Packet with its rocket still reloading has nothing to pay with: it shoots nothing down', () => {
    const s = packetScene();
    packetVolley(s, 1);
    expect(ready(s.packet)).toBe(0);
    shoot(s.w, 'u2050.Ember', KILN, s.friend, 40);
    expect(shotsOf(s.w.run(60), PACKET_SHOT)).toBe(0);
  });

  it('a shot aimed at an enemy or at a far friend is left alone and costs no rocket', () => {
    const far = packetScene();
    const stranger = far.w.make('u2050.Tote', NULL, 1100, 800);
    shoot(far.w, 'u2050.Ember', KILN, stranger);
    expect(shotsOf(far.w.run(90), PACKET_SHOT)).toBe(0);
    expect(ready(far.packet)).toBe(1);
    const foe = packetScene();
    const enemy = foe.w.make('u2050.Mason', FRAY, 850, 800);
    shoot(foe.w, 'u2050.Ember', KILN, enemy);
    expect(shotsOf(foe.w.run(90), PACKET_SHOT)).toBe(0);
    expect(ready(foe.packet)).toBe(1);
  });

  it('a drone is not an aircraft: with an enemy drone beside it the Packet still shoots a shell down', () => {
    const s = packetScene();
    s.w.make('u2050.SwarmDrone', KILN, 800, 900);
    expect(shotsOf(packetVolley(s, 1), PACKET_SHOT)).toBe(1);
  });

  it('an unattackable aircraft does not count: an enemy Nanite Cloud swarm within 220 does not stop the Packet shooting a shell down', () => {
    // The swarm's nanites are taken out here: at 225 reach and 75 a second the cloud kills the 70-health Packet before the shell flies, and this test is about what the sky rule counts.
    const harmless = (files: RulesFiles): void => {
      for (const o of files['objects']!.entries as { id: string; components: { key: string }[] }[]) {
        if (o.id === 'u2050.DroneCloudSwarm') o.components = o.components.filter((c) => c.key !== 'burn');
      }
    };
    const s = packetScene(harmless);
    const swarm = s.w.make('u2050.DroneCloudSwarm', KILN, 800, 1000); // inside 220, kind aircraft, but unattackable
    expect(shotsOf(packetVolley(s, 1), PACKET_SHOT)).toBe(1);
    expect([...s.w.world.objects()].some((o) => o.id === swarm.id)).toBe(true); // the swarm was there the whole time
    expect(s.packet.slots.body!.health).toBe(s.packet.slots.body!.maxHealth);
  });

  it('a Packet damages a Swarm Drone with no aircraft near: its rocket hits the drone as an airborne vehicle', () => {
    const s = packetScene();
    const drone = s.w.make('u2050.SwarmDrone', KILN, 800, 900);
    const events = s.w.run(120);
    expect(events.filter((e) => e.type === 'weaponFired' && e.source === s.packet.id && e.weapon === PACKET_ROCKET).length).toBeGreaterThanOrEqual(1);
    expect(drone.slots.body!.health).toBeLessThan(drone.slots.body!.maxHealth);
  });
});
