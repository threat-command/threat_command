// Fray slice F6 (docs/plans/2050-generals-fray-build.md 1.4): the Mirage guise, hand-built. A Partisan carries `wreckGuise`, a Bandit stands in for the Mirage truck (`mirage`, radius 150, scan 15, quiet 3 s, 40%).
// Enemy: a Kiln Flint tank (player 2) beside the Partisan. Fray is player 3. Expected numbers are written out.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { decodeSnapshot, encodeSnapshot } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { hasStatus } from '../../src/core/status';
import { perceives } from '../../src/aiplayer/doctrine/threat';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const TILT = 'test.Upgrade_MirageRadius';
const MIRAGE = { radius: 150, scanTicks: 15, quietSeconds: 3, maxSpeedPercent: 40, radiusFactor: 'mirage.radius' };

interface Entry { id: string; components: unknown[] }

function world(factors?: Record<string, number>, guise = true): U2050World {
  const effects: PlayerEffectsDef = { factors };
  const edit = (files: RulesFiles): void => {
    const objects = files['objects']!.entries as Entry[];
    // F8 put wreckGuise on the committed Partisan: `guise` false takes it off again
    const partisan = objects.find((e) => e.id === 'u2050.Partisan')!;
    if (!guise) partisan.components = partisan.components.filter((c) => (c as { type: string }).type !== 'wreckGuise');
    objects.find((e) => e.id === 'u2050.Bandit')!.components.push({ key: 'mirage', type: 'mirage', config: MIRAGE, unmapped: [] });
    if (factors !== undefined) (files['upgrades']!.entries as unknown[]).push({ id: TILT, label: TILT, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: effects, unmapped: [] });
  };
  const g = u2050World(1, edit);
  if (factors !== undefined) g.world.services.economy.addPlayerUpgrade(FRAY, TILT);
  return g;
}

/** A Mirage at (500,500), a Partisan `dx` east of it, an enemy tank 150 east of the Partisan: beyond the Partisan's own 105 range, inside the Flint's 180, so only the cover decides who fires. */
function scene(g: U2050World, dx = 60): { mirage: SimObject; partisan: SimObject; tank: SimObject } {
  const mirage = g.make('u2050.Bandit', FRAY, 500, 500);
  const partisan = g.make('u2050.Partisan', FRAY, 500 + dx, 500);
  const tank = g.make('u2050.Flint', KILN, 500 + dx + 150, 500);
  return { mirage, partisan, tank };
}
const shots = (o: SimObject): number => weaponsOf(o)?.shotsFired ?? 0;
const guised = (o: SimObject): boolean => o.slots.disguise?.disguised()?.guise === 'wreck';
const rowOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): number => [...snap.id].indexOf(id);

describe('Mirage guise', () => {
  it('control: with no Mirage the tank beside a Partisan opens fire on it', () => {
    const g = world();
    const partisan = g.make('u2050.Partisan', FRAY, 560, 500);
    const tank = g.make('u2050.Flint', KILN, 620, 500);
    g.run(120);
    expect(shots(tank)).toBeGreaterThan(0);
    expect(partisan.slots.body!.health).toBeLessThan(partisan.slots.body!.maxHealth);
  });

  it('covered: the tank does not open fire, and snapshots show a Wreck owned by 0 to the enemy and the Partisan to its owner', () => {
    const g = world();
    const { partisan, tank } = scene(g);
    g.run(120);
    expect(guised(partisan)).toBe(true);
    expect(shots(tank)).toBe(0);
    expect(partisan.slots.body!.health).toBe(partisan.slots.body!.maxHealth);
    const enemy = decodeSnapshot(encodeSnapshot(g.world, KILN));
    const i = rowOf(enemy, partisan.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(enemy.templateTable[enemy.template[i] as number]).toBe('u2050.Wreck');
    expect(enemy.owner[i]).toBe(0);
    expect(enemy.templateTable).not.toContain('u2050.Partisan');
    const own = decodeSnapshot(encodeSnapshot(g.world, FRAY));
    const j = rowOf(own, partisan.id);
    expect(own.templateTable[own.template[j] as number]).toBe('u2050.Partisan');
    expect(own.owner[j]).toBe(FRAY);
  });

  it('the enemy AI does not perceive the covered unit and does perceive an uncovered one', () => {
    const g = world();
    const { partisan } = scene(g);
    g.run(60);
    expect(perceives(partisan)).toBe(false);
    const open = world();
    const lone = open.make('u2050.Partisan', FRAY, 560, 500);
    open.run(60);
    expect(perceives(lone)).toBe(true);
  });

  it('the unit fires and the tank engages within 1 s', () => {
    const g = world();
    const { partisan, tank } = scene(g);
    g.run(120);
    expect(shots(tank)).toBe(0);
    g.make('u2050.Bandit', KILN, 520, 500); // an unarmed enemy truck 40 from the Partisan, which shoots it on its own
    expect(g.until(() => shots(partisan) > 0, 120)).toBe(true);
    expect(guised(partisan)).toBe(false); // the shot ends the cover at once
    const t0 = g.world.tick;
    expect(g.until(() => shots(tank) > 0, 30)).toBe(true);
    expect(g.world.tick - t0).toBeLessThanOrEqual(30);
  });

  it('moving at full speed drops the cover; standing still brings it back', () => {
    const g = world();
    const mirage = g.make('u2050.Bandit', FRAY, 500, 500);
    const partisan = g.make('u2050.Partisan', FRAY, 520, 500);
    expect(mirage.id).toBeGreaterThan(0);
    g.run(60);
    expect(guised(partisan)).toBe(true);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [partisan.id], to: { x: 470, y: 540 } });
    g.run(45);
    expect(guised(partisan)).toBe(false);
    g.run(120);
    expect(partisan.slots.physics!.velocity.x).toBe(0);
    expect(guised(partisan)).toBe(true);
  });

  it('range: 190 from the Mirage is out of 150 and in under mirage.radius 1.3 (195)', () => {
    const plain = world();
    const a = scene(plain, 190);
    plain.run(90);
    expect(guised(a.partisan)).toBe(false);
    const wide = world({ 'mirage.radius': 1.3 });
    const b = scene(wide, 190);
    wide.run(90);
    expect(guised(b.partisan)).toBe(true);
  });

  it('an explicit attack order on a covered unit still hits it', () => {
    const g = world();
    const { partisan, tank } = scene(g);
    g.run(90);
    expect(guised(partisan)).toBe(true);
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [tank.id], target: partisan.id });
    expect(g.until(() => partisan.slots.body!.health < partisan.slots.body!.maxHealth, 150)).toBe(true);
  });

  it('a Partisan without the guise component is never covered (other units are unchanged)', () => {
    const g = world(undefined, false);
    const { partisan, tank } = scene(g);
    g.run(120);
    expect(partisan.slots.disguise).toBeUndefined();
    expect(shots(tank)).toBeGreaterThan(0);
  });

  it("a covered Jack's Override ends its cover as a shot does: it stays uncovered for 3 s and is covered again after", () => {
    const edit = (files: RulesFiles): void => {
      const objects = files['objects']!.entries as unknown as { id: string; kinds: string[]; components: unknown[] }[];
      objects.find((e) => e.id === 'u2050.Flint')!.kinds.push('machine'); // the Jack turns machines only
      objects.find((e) => e.id === 'u2050.Bandit')!.components.push({ key: 'mirage', type: 'mirage', config: MIRAGE, unmapped: [] });
    };
    const g = u2050World(1, edit);
    g.make('u2050.Bandit', FRAY, 500, 500);
    const jack = g.make('u2050.Jack', FRAY, 560, 500);
    const tank = g.make('u2050.Flint', KILN, 660, 500);
    g.run(90);
    expect(guised(jack)).toBe(true);
    const slot = g.world.powers.slotsOf(jack).find((p) => p.def.id === 'u2050.Ability_JackJackOverride')!;
    slot.setReadyTick(g.world.tick);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [jack.id], power: 'u2050.Ability_JackJackOverride', target: tank.id } as never);
    g.run(2);
    expect(tank.owner).toBe(FRAY); // the Override landed
    expect(guised(jack)).toBe(false);
    g.run(60); // 2 s after: still inside the 3 s quiet time
    expect(guised(jack)).toBe(false);
    g.run(90); // 3.5 s after: still and quiet, the Mirage covers it again
    expect(guised(jack)).toBe(true);
  });

  it('a covered Partisan capturing an enemy-held objective is uncovered for the whole capture, and covered again once it has finished and kept still for 3 s', () => {
    const edit = (files: RulesFiles): void => {
      const rows = files['objects']!.entries as unknown as { id: string; kinds: string[]; components: { type: string }[] }[];
      rows.find((e) => e.id === 'u2050.Bandit')!.components.push({ key: 'mirage', type: 'mirage', config: MIRAGE, unmapped: [] } as never);
      const objective = JSON.parse(JSON.stringify(rows.find((r) => r.id === 'u2050.SupplyDock'))) as (typeof rows)[number]; // the smallest capturable stand-in (tests/objectives/capture.test.ts)
      objective.id = 'test.Objective';
      objective.kinds = ['structure', 'selectable', 'immobile', 'capturable', 'objective', 'unattackable'];
      objective.components = objective.components.filter((c) => c.type === 'body.structure' || c.type === 'death.destroy');
      rows.push(objective);
    };
    const g = u2050World(1, edit);
    g.make('u2050.Bandit', FRAY, 500, 500);
    const partisan = g.make('u2050.Partisan', FRAY, 540, 500);
    const objective = g.make('test.Objective', KILN, 580, 500);
    g.run(200); // past the button's opening 6 s charge
    expect(guised(partisan)).toBe(true);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [partisan.id], power: 'u2050.Ability_PartisanCapture', target: objective.id } as never);
    let working = 0;
    let coveredWhileWorking = 0;
    for (let i = 0; i < 600 && objective.owner !== FRAY; i++) {
      g.run(1);
      if (hasStatus(partisan.status, 'usingAbility')) {
        working++;
        if (guised(partisan)) coveredWhileWorking++;
      }
    }
    expect(objective.owner).toBe(FRAY);
    expect(working).toBeGreaterThan(100); // well past the 90-tick quiet time, so a cover renewed mid-capture would show
    expect(coveredWhileWorking).toBe(0);
    g.run(150);
    expect(guised(partisan)).toBe(true);
  });
});
