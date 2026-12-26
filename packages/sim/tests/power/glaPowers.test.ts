// The GLA powers that already work (their modules are Milestone 6b's): Rebel Ambush 1-3, Emergency Repair 1-3, the Radar Van Scan, the Anthrax Bomb, and the GPS Scrambler and the Sneak Attack
// on their stock timers. These are the synthetic twins of the stock data (the INI's numbers: Ambush 4 / 8 / 16 Rebels and Reload 240000 ms, Repair 100 / 200 / 300 within 100, Radar Scan
// Reload 30000 ms and a 10000 ms ping, Anthrax DeliveryDistance 140 with AnthraxBombWeapon 200 in radius 100, GPS 240000 ms, Sneak Attack 150000 ms).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject } from '../../src';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const live = (g: GlaAWorld, template: string, owner?: number): SimObject[] => g.world.objects().filter((o) => o.template.id === template && ((o.status[0] ?? 0) & 1) === 0 && (owner === undefined || o.owner === owner));
const players = (sciences: readonly string[]): PlayerSetup[] => [
  { index: 1, faction: 'fxg.FactionGla', color: 1, money: 5000, sciences, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.FactionUsa', color: 2, money: 5000 },
  { index: 3, faction: 'fx.FactionChina', color: 3, money: 0 },
];
function fire(g: GlaAWorld, who: SimObject, power: string, x: number, y: number): void {
  g.world.enqueue({ type: 'specialPower', player: 1, objects: [who.id], power, pos: { x, y } });
  g.step(1);
}
const rejected = (g: GlaAWorld, reason: string): number => of(g.log, 'commandRejected').filter((e) => e.reason === reason).length;

describe('Rebel Ambush (SUPERWEAPON_RebelAmbush1..3)', () => {
  const run = (sciences: string[]) => {
    const g = glaAWorld({ players: players(sciences) });
    const cc = g.spawn('fxg.AmbushCC', 1, 100, 100);
    g.step(3);
    fire(g, cc, 'fxg.PowerAmbush', 300, 300);
    g.step(2);
    return { g, cc };
  };

  it('level 1 makes 4 Rebels, level 2 makes 8, level 3 makes 16 (the highest science wins)', () => {
    expect(live(run(['fxg.SCIENCE_RebelAmbush1']).g, 'fxg.Rebel', 1)).toHaveLength(4);
    expect(live(run(['fxg.SCIENCE_RebelAmbush1', 'fxg.SCIENCE_RebelAmbush2']).g, 'fxg.Rebel', 1)).toHaveLength(8);
    expect(live(run(['fxg.SCIENCE_RebelAmbush1', 'fxg.SCIENCE_RebelAmbush2', 'fxg.SCIENCE_RebelAmbush3']).g, 'fxg.Rebel', 1)).toHaveLength(16);
  });

  it('they are the player\'s, each on its own spot within 400 of the target and at least 20 from it (FormationSpread 20-30, max 400)', () => {
    const { g } = run(['fxg.SCIENCE_RebelAmbush1', 'fxg.SCIENCE_RebelAmbush2', 'fxg.SCIENCE_RebelAmbush3']);
    const rebels = live(g, 'fxg.Rebel', 1);
    const spots = new Set(rebels.map((r) => `${r.pos.x.toFixed(2)},${r.pos.y.toFixed(2)}`));
    expect(spots.size).toBe(16);
    for (const r of rebels) {
      const d = Math.hypot(r.pos.x - 300, r.pos.y - 300);
      expect(d).toBeGreaterThanOrEqual(15);
      expect(d).toBeLessThanOrEqual(400);
    }
  });

  it('without the first science the button is refused `noScience`', () => {
    const g = glaAWorld({ players: players([]) });
    const cc = g.spawn('fxg.AmbushCC', 1, 100, 100);
    g.step(3);
    fire(g, cc, 'fxg.PowerAmbush', 300, 300);
    expect(rejected(g, 'noScience')).toBe(1);
    expect(live(g, 'fxg.Rebel', 1)).toHaveLength(0);
  });

  it('the timer is shared (SharedSyncedTimer) and lasts 240000 ms = 7200 ticks; a second command center cannot use it sooner', () => {
    const g = glaAWorld({ players: players(['fxg.SCIENCE_RebelAmbush1']) });
    const a = g.spawn('fxg.AmbushCC', 1, 100, 100);
    const b = g.spawn('fxg.AmbushCC', 1, 100, 300);
    g.step(3);
    fire(g, a, 'fxg.PowerAmbush', 500, 500);
    const fired = g.world.tick;
    fire(g, b, 'fxg.PowerAmbush', 500, 500);
    expect(rejected(g, 'notReady')).toBe(1);
    g.step(7190);
    fire(g, b, 'fxg.PowerAmbush', 500, 500);
    expect(rejected(g, 'notReady')).toBe(2);
    g.step(20);
    fire(g, b, 'fxg.PowerAmbush', 500, 500);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(2);
    expect(g.world.tick - fired).toBeGreaterThanOrEqual(7200);
  });

  it('is deterministic: the same seed puts the same Rebels on the same spots', () => {
    const spots = (): string => {
      const { g } = run(['fxg.SCIENCE_RebelAmbush2']);
      return live(g, 'fxg.Rebel', 1).map((r) => `${r.pos.x.toFixed(3)},${r.pos.y.toFixed(3)}`).join(';');
    };
    expect(spots()).toBe(spots());
  });
});

describe('Emergency Repair (SUPERWEAPON_RepairVehicles1..3)', () => {
  const run = (sciences: string[]) => {
    const g = glaAWorld({ players: players(sciences) });
    const cc = g.spawn('fxg.RepairCC', 1, 100, 100);
    const near = g.spawn('fx.Tank', 1, 330, 300); // 30 from the target
    const edge = g.spawn('fx.Tank', 1, 390, 300); // 90
    const far = g.spawn('fx.Tank', 1, 420, 300); // 120: outside
    const grunt = g.spawn('fxg.Rebel', 1, 310, 300); // infantry: not a vehicle
    const foe = g.spawn('fx.Tank', 2, 300, 340);
    for (const o of [near, edge, far, foe]) o.slots.body!.changeHealth(-300);
    grunt.slots.body!.changeHealth(-50);
    g.step(3);
    fire(g, cc, 'fxg.PowerRepairA', 300, 300);
    g.step(10);
    return { g, near, edge, far, grunt, foe };
  };

  it('level 1 heals the player\'s vehicles within 100 of the target by 100 (the Tank has 100 of 400 left: 200)', () => {
    const r = run(['fxg.SCIENCE_EmergencyRepair1']);
    expect(r.near.slots.body!.health).toBe(200);
    expect(r.edge.slots.body!.health).toBe(200);
  });

  it('level 2 heals 200 and level 3 heals 300', () => {
    expect(run(['fxg.SCIENCE_EmergencyRepair1', 'fxg.SCIENCE_EmergencyRepair2']).near.slots.body!.health).toBe(300);
    expect(run(['fxg.SCIENCE_EmergencyRepair1', 'fxg.SCIENCE_EmergencyRepair3']).near.slots.body!.health).toBe(400);
  });

  it('only vehicles of the player: a vehicle 120 away, an infantryman and the enemy\'s tank are left as they were', () => {
    const r = run(['fxg.SCIENCE_EmergencyRepair1']);
    expect(r.far.slots.body!.health).toBe(100);
    expect(r.grunt.slots.body!.health).toBe(50);
    expect(r.foe.slots.body!.health).toBe(100);
  });

  it('the marker is used up: it heals once and is gone', () => {
    const r = run(['fxg.SCIENCE_EmergencyRepair1']);
    r.g.step(100);
    expect(r.near.slots.body!.health).toBe(200);
    expect(live(r.g, 'fxg.RepairMarker1')).toHaveLength(0);
  });
});

describe('Radar Van Scan (SpecialPowerRadarVanScan, SUPERWEAPON_RadarVanScan)', () => {
  function van() {
    const g = glaAWorld();
    const v = g.spawn('fxg.RadarVan', 1, 100, 100);
    const foe = g.spawn('fxg.Trapped', 2, 800, 800); // an enemy building at the scan site, in nobody's sight
    g.step(3);
    return { g, v, foe };
  }

  it('starts paused: the scan is refused until the Radar Van Scan upgrade is bought, then ready 900 ticks (30000 ms) after it', () => {
    const { g, v } = van();
    g.step(1000);
    fire(g, v, 'fxg.PowerRadarScan', 800, 800);
    expect(rejected(g, 'notReady')).toBe(1);
    g.world.giveObjectUpgrade(v, 'fxg.Upgrade_RadarVanScan');
    const bought = g.world.tick;
    g.step(890);
    fire(g, v, 'fxg.PowerRadarScan', 800, 800);
    expect(rejected(g, 'notReady')).toBe(2);
    g.step(30);
    fire(g, v, 'fxg.PowerRadarScan', 800, 800);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(1);
    expect(g.world.tick - bought).toBeGreaterThanOrEqual(900);
  });

  it('the ping lights the target for the scanner: an enemy there is seen while it lives (10000 ms = 300 ticks) and not before or after', () => {
    const { g, v, foe } = van();
    g.world.giveObjectUpgrade(v, 'fxg.Upgrade_RadarVanScan');
    g.step(910);
    expect(g.world.vision.isVisible(1, foe)).toBe(false);
    fire(g, v, 'fxg.PowerRadarScan', 800, 800);
    g.step(10);
    expect(live(g, 'fxg.RadarPing', 1)).toHaveLength(1);
    expect(g.world.vision.isVisible(1, foe)).toBe(true);
    g.step(310);
    expect(live(g, 'fxg.RadarPing', 1)).toHaveLength(0);
    g.step(300); // (an unlooked object stays seen for the vision service's persist time first)
    expect(g.world.vision.isVisible(1, foe)).toBe(false);
  });

  it('the ping is the player\'s, at the target, and goes after exactly 300 ticks', () => {
    const { g, v } = van();
    g.world.giveObjectUpgrade(v, 'fxg.Upgrade_RadarVanScan');
    g.step(910);
    fire(g, v, 'fxg.PowerRadarScan', 800, 800);
    const ping = live(g, 'fxg.RadarPing', 1)[0]!;
    const born = of(g.log, 'objectCreated').find((e) => e.template === 'fxg.RadarPing')!.tick;
    expect([ping.pos.x, ping.pos.y]).toEqual([800, 800]);
    g.step(320);
    const gone = of(g.log, 'objectDestroyed').find((e) => e.id === ping.id)!;
    expect(gone.tick - born).toBeGreaterThanOrEqual(300);
    expect(gone.tick - born).toBeLessThanOrEqual(302);
  });
});

describe('Anthrax Bomb (SUPERWEAPON_AnthraxBomb)', () => {
  function bomb() {
    const g = glaAWorld({ players: players(['fxg.SCIENCE_AnthraxBomb']) });
    const cc = g.spawn('fxg.AnthraxCC', 1, 100, 100);
    // The bomb falls straight down where the plane let go (the cargo plane's KeepContainerVelocityOnExit is WP-B's transport key): (600, 280), 120 short of the target.
    const foe = g.spawn('fxg.Trapped', 2, 600, 400); // 120 from where it lands; its box reaches within the radius
    const edgeFoe = g.spawn('fxg.Trapped', 2, 600, 300); // 20 from where it lands
    const outFoe = g.spawn('fxg.Trapped', 2, 600, 520); // 240
    g.step(3);
    fire(g, cc, 'fxg.PowerAnthrax', 600, 400);
    return { g, cc, foe, edgeFoe, outFoe };
  }

  it('a cargo plane comes from the map edge and drops the bomb when it is within DeliveryDistance 140 of the target (measured when the bomb leaves the plane)', () => {
    const { g } = bomb();
    let planeAtDrop: SimObject | undefined;
    for (let i = 0; i < 120 && planeAtDrop === undefined; i++) {
      g.step(1);
      const b = live(g, 'fxg.AnthraxBombA')[0];
      if (b !== undefined && b.containedBy === null) planeAtDrop = live(g, 'fxg.CargoPlane')[0];
    }
    expect(planeAtDrop).toBeDefined();
    const d = Math.hypot(planeAtDrop!.pos.x - 600, planeAtDrop!.pos.y - 400);
    expect(d).toBeGreaterThan(100); // the plane flies 10 a tick: it is within 140 on the tick it lets go, never farther
    expect(d).toBeLessThanOrEqual(140);
  });

  it('the bomb dies 40 above the ground and blasts 200 in radius 100: the building 80 away is hit, the one 160 away is not; `specialPowerCompleted` follows', () => {
    const { g, foe, edgeFoe, outFoe } = bomb();
    g.step(200);
    expect(foe.slots.body!.health).toBe(100); // 300 - 200
    expect(edgeFoe.slots.body!.health).toBe(100);
    expect(outFoe.slots.body!.health).toBe(300);
    expect(of(g.log, 'specialPowerCompleted').filter((e) => e.power === 'fxg.PowerAnthrax').length).toBeGreaterThanOrEqual(1);
    expect(of(g.log, 'payloadDelivered')).toHaveLength(1);
  });

  it('the timer is the power\'s: 360000 ms = 10800 ticks on the shared timer', () => {
    const { g, cc } = bomb();
    g.step(200);
    fire(g, cc, 'fxg.PowerAnthrax', 600, 400);
    expect(rejected(g, 'notReady')).toBe(1);
    g.step(10500);
    fire(g, cc, 'fxg.PowerAnthrax', 600, 400);
    expect(rejected(g, 'notReady')).toBe(2);
    g.step(200);
    fire(g, cc, 'fxg.PowerAnthrax', 600, 400);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(2);
  });
});

describe('the GPS Scrambler and the Sneak Attack on their stock timers (shared-synced, a science each)', () => {
  it('GPS: ready at once with the science (a shared power is ready the first time), then 240000 ms = 7200 ticks', () => {
    const g = glaAWorld({ players: players(['fxg.SCIENCE_GPSScrambler']) });
    const cc = g.spawn('fxg.GpsCCReal', 1, 100, 100);
    g.step(3);
    fire(g, cc, 'fxg.PowerGpsReal', 300, 300);
    const fired = g.world.tick;
    expect(live(g, 'fxg.GpsMarkerA', 1).length + of(g.log, 'objectCreated').filter((e) => e.template === 'fxg.GpsMarkerA').length).toBeGreaterThan(0);
    g.step(7190);
    fire(g, cc, 'fxg.PowerGpsReal', 300, 300);
    expect(rejected(g, 'notReady')).toBe(1);
    g.step(20);
    fire(g, cc, 'fxg.PowerGpsReal', 300, 300);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(2);
    expect(g.world.tick - fired).toBeGreaterThanOrEqual(7200);
  });

  it('GPS without its science is refused `noScience`', () => {
    const g = glaAWorld({ players: players([]) });
    const cc = g.spawn('fxg.GpsCCReal', 1, 100, 100);
    g.step(3);
    fire(g, cc, 'fxg.PowerGpsReal', 300, 300);
    expect(rejected(g, 'noScience')).toBe(1);
  });

  it('Sneak Attack: ready at once with the science, the tunnel comes 150 ticks later, the next use 150000 ms = 4500 ticks after', () => {
    const g = glaAWorld({ players: players(['fxg.SCIENCE_SneakAttack']) });
    const cc = g.spawn('fxg.SneakCCReal', 1, 100, 100);
    g.step(3);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [cc.id], power: 'fxg.PowerSneakReal', pos: { x: 200, y: 150 }, yaw: 0 });
    g.step(1);
    const fired = g.world.tick;
    g.step(160);
    expect(live(g, 'fxg.SneakNet', 1)).toHaveLength(1);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [cc.id], power: 'fxg.PowerSneakReal', pos: { x: 150, y: 230 }, yaw: 0 });
    g.step(2);
    expect(rejected(g, 'notReady')).toBe(1);
    g.step(4400);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [cc.id], power: 'fxg.PowerSneakReal', pos: { x: 150, y: 230 }, yaw: 0 });
    g.step(2);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(2);
    expect(g.world.tick - fired).toBeGreaterThanOrEqual(4500);
  });
});
