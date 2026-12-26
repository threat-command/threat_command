// The enter-and-collide seam (GLA milestone phase 0, decision G-D2; docs/components/enter-collide.md): the order, its availability verdict, the walk, and the call of the unit's infiltrate
// slot on contact. The modules are the fixture's stand-ins (`fxg.infiltrate`); the real ones are WP-C's.
import { describe, expect, it } from 'vitest';
import type { EnterCollideKind, SimEvent, SimObject } from '../../src';
import { attachInfiltrate, enterCollideVerdict } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

type G = ReturnType<typeof glaWorld>;

function order(g: G, kind: EnterCollideKind, actor: SimObject, target: SimObject, source: 'player' | 'ai' = 'player', player = 1): SimEvent[] {
  g.world.enqueue({ type: 'enterAndCollide', player, objects: [actor.id], target: target.id, kind }, source);
  return g.step(1);
}
const rejected = (events: SimEvent[]) => events.filter((e) => e.type === 'commandRejected') as Extract<SimEvent, { type: 'commandRejected' }>[];

describe('enterAndCollide: hijack', () => {
  it('the hijacker walks to an enemy vehicle and, on contact, the module takes it: owner 1, a hijacked event, the hijacker consumed', () => {
    const g = glaWorld();
    const hij = g.spawn('fxg.Hijacker', 1, 100, 100);
    const tank = g.spawn('fx.Tank', 2, 160, 100);
    expect(rejected(order(g, 'hijack', hij, tank))).toEqual([]);
    expect(hij.slots.ai!.stateName()).toBe('behaviour.enterCollide');
    const events = g.step(120);
    expect(tank.owner).toBe(1);
    expect(events.filter((e) => e.type === 'hijacked')).toEqual([expect.objectContaining({ vehicle: tank.id, by: hij.id, from: 2, to: 1 })]);
    expect(g.world.get(hij.id)).toBeUndefined();
    expect(events.filter((e) => e.type === 'ownerChanged')).toEqual([expect.objectContaining({ id: tank.id, from: 2, to: 1, reason: 'hijack' })]);
  });

  it('refuses a friendly vehicle, a neutral one and a structure (invalidTarget), and nothing changes hands', () => {
    const g = glaWorld();
    const hij = g.spawn('fxg.Hijacker', 1, 100, 100);
    const own = g.spawn('fx.Tank', 1, 200, 100);
    const neutral = g.spawn('fx.Tank', 3, 220, 100);
    const building = g.spawn('fxg.Trapped', 2, 300, 100);
    for (const t of [own, neutral]) expect(rejected(order(g, 'hijack', hij, t)).map((r) => r.reason)).toEqual(['invalidTarget']);
    // the seam asks the module too: the stand-in only takes vehicles
    expect(enterCollideVerdict(g.world, 1, hij, building, 'hijack')).toBe('invalidTarget');
    g.step(60);
    expect(own.owner).toBe(1);
    expect(neutral.owner).toBe(3);
  });

  it('refuses an unmanned vehicle and one still under construction', () => {
    const g = glaWorld();
    const hij = g.spawn('fxg.Hijacker', 1, 100, 100);
    const tank = g.spawn('fx.Tank', 2, 160, 100);
    g.world.setDisabled(tank, 'unmanned', true);
    expect(rejected(order(g, 'hijack', hij, tank)).map((r) => r.reason)).toEqual(['invalidTarget']);
    g.world.setDisabled(tank, 'unmanned', false);
    const site = g.world.create('fx.Tank', 2, { x: 200, y: 100, z: 0 }, 0, { underConstruction: true });
    expect(rejected(order(g, 'hijack', hij, site)).map((r) => r.reason)).toEqual(['invalidTarget']);
  });

  it('a unit with no module of the kind, or no button for it, is refused (a controller needs no button)', () => {
    const g = glaWorld();
    const rebel = g.spawn('fxg.Rebel', 1, 100, 100);
    const hij = g.spawn('fxg.Hijacker', 1, 100, 140);
    const tank = g.spawn('fx.Tank', 2, 180, 100);
    expect(rejected(order(g, 'hijack', rebel, tank)).map((r) => r.reason)).toEqual(['notInCommandSet']);
    // the Hijacker's set has the hijack button, not the car bomb's
    expect(rejected(order(g, 'carBomb', hij, g.spawn('fx.Tank', 3, 200, 100))).map((r) => r.reason)).toEqual(['notInCommandSet']);
    // the same order from a controller goes through the template alone
    expect(rejected(order(g, 'hijack', hij, tank, 'ai'))).toEqual([]);
    expect(hij.slots.ai!.stateName()).toBe('behaviour.enterCollide');
  });
});

describe('enterAndCollide: the car bomb and the sabotage', () => {
  it('the car bomb takes a neutral vehicle and an allied one, and refuses an enemy\'s', () => {
    const g = glaWorld();
    const t1 = g.spawn('fxg.Terrorist', 1, 100, 100);
    const neutral = g.spawn('fx.Tank', 3, 150, 100);
    expect(rejected(order(g, 'carBomb', t1, neutral))).toEqual([]);
    expect(g.step(100).filter((e) => e.type === 'carBombMade')).toEqual([expect.objectContaining({ vehicle: neutral.id, by: t1.id })]);
    const t2 = g.spawn('fxg.Terrorist', 1, 100, 200);
    const ally = g.spawn('fx.Tank', 1, 150, 200);
    expect(rejected(order(g, 'carBomb', t2, ally))).toEqual([]);
    const t3 = g.spawn('fxg.Terrorist', 1, 100, 300);
    expect(rejected(order(g, 'carBomb', t3, g.spawn('fx.Tank', 2, 150, 300))).map((r) => r.reason)).toEqual(['invalidTarget']);
  });

  it('a sabotage order reaches the module: the enemy\'s power plant goes off (the seam\'s call, see power sabotage tests)', () => {
    const g = glaWorld();
    const sab = g.spawn('fxg.Saboteur', 1, 100, 100);
    const plant = g.spawn('fx.PowerPlant', 2, 160, 100);
    const first = order(g, 'sabotage', sab, plant); // the plant is within reach of the order: the contact may be made on the very tick of the order
    expect(rejected(first)).toEqual([]);
    const events = [...first, ...g.step(120)];
    expect(events.filter((e) => e.type === 'sabotaged')).toEqual([expect.objectContaining({ target: plant.id, by: sab.id, building: 'powerPlant' })]);
    expect(g.world.get(sab.id)).toBeUndefined();
  });

  it('the walk gives up when the target dies on the way: no module runs', () => {
    const g = glaWorld();
    const hij = g.spawn('fxg.Hijacker', 1, 100, 100);
    const tank = g.spawn('fx.Tank', 2, 400, 100);
    order(g, 'hijack', hij, tank);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    const events = g.step(30);
    expect(events.filter((e) => e.type === 'hijacked')).toEqual([]);
    expect(g.world.get(hij.id)).toBeDefined();
    expect(hij.slots.ai!.isIdle()).toBe(true);
  });
});

describe('attachInfiltrate: several modules, one slot', () => {
  it('supports the kinds it has; validate is the first acceptance or the first refusal; execute runs the first module that accepts', () => {
    const g = glaWorld();
    const unit = g.spawn('fxg.Rebel', 1, 100, 100);
    const target = g.spawn('fxg.Trapped', 2, 200, 100);
    const ran: string[] = [];
    const mod = (name: string, kind: EnterCollideKind, accepts: boolean) => ({
      kind, validate: () => (accepts ? null : ('invalidTarget' as const)), execute: () => { ran.push(name); return true; },
    });
    attachInfiltrate(unit, mod('power', 'sabotage', false));
    const slot = attachInfiltrate(unit, mod('supply', 'sabotage', true));
    attachInfiltrate(unit, mod('bomb', 'carBomb', true));
    expect(unit.slots.infiltrate).toBe(slot);
    expect(slot.supports('sabotage')).toBe(true);
    expect(slot.supports('hijack')).toBe(false);
    expect(slot.validate('sabotage', target)).toBeNull();
    expect(slot.validate('hijack', target)).toBe('invalidTarget');
    expect(slot.execute('sabotage', target)).toBe(true);
    expect(ran).toEqual(['supply']);
    const none = g.spawn('fxg.Rebel', 1, 100, 140);
    const only = attachInfiltrate(none, mod('refuse', 'sabotage', false));
    expect(only.validate('sabotage', target)).toBe('invalidTarget');
    expect(only.execute('sabotage', target)).toBe(false);
  });
});
