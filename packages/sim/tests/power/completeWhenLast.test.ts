// `death.powerCompletion` with `completeWhenLast` (an addition for the 2050 rules; docs/components/special-powers.md S2b): the objects a power's creation list makes carry the
// completion tag and the power is reported done ONCE, when the last of them is gone. Without the flag (all of Zero Hour's) nothing is tagged by a creation list, as in EA.
import { describe, expect, it } from 'vitest';
import type { DeathInfo, SimEvent, SimObject } from '../../src';
import { finishTrackedByPower } from '../../src/power/creator';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const KILL: DeathInfo = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null };

type Obj = { id: string; components: { key: string; type: string; config: Record<string, unknown> }[] } & Record<string, unknown>;
type Ruleset = { specialPowers: unknown[]; objectCreationLists: unknown[]; objects: Obj[]; commandSets: unknown[]; commands: unknown[] } & Record<string, unknown>;

/** Three shells made by a power's creation list: `Tracked` carries `completeWhenLast`, `Plain` is the Zero Hour kind of completion die. */
function shellRules(r: unknown): unknown {
  const rules = r as Ruleset;
  const bomb = rules.objects.find((o) => o.id === 'fxa.Bomb') as Obj;
  const center = rules.objects.find((o) => o.id === 'fxa.StrikeCenter') as Obj;
  const power = (id: string): unknown => ({ id, power: id.replace('fxa.', ''), reloadMs: 1000, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 75, shortcutPower: false });
  const command = (powerId: string): unknown => ({ id: `${powerId}Cmd`, action: 'specialPower', object: null, upgrade: null, specialPower: powerId, sciences: [], weaponSlot: null, options: ['needTargetPos'] });
  const step = (object: string): unknown => ({
    kind: 'createObject', objects: [object], count: 3, disposition: [], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 }, minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0,
    maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false, skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: false, invulnerableTimeMs: 0, spreadFormation: false,
  });
  const shell = (id: string, powerId: string, flag: boolean): Obj => ({
    ...bomb, id,
    // a shell that stays up where it is made: only the test ends it
    components: bomb.components.filter((c) => c.key !== 'height' && c.key !== 'blast').map((c) => (c.key === 'done' ? { ...c, config: { ...c.config, specialPower: powerId, ...(flag ? { completeWhenLast: true } : {}) } } : c)),
  });
  const centerFor = (id: string, powerId: string, ocl: string): Obj => ({
    ...center, id, commandSet: `${id}Set`,
    components: center.components.map((c) => (c.key === 'strike' ? { ...c, config: { ...c.config, specialPower: powerId, ocl, upgradeOcls: [], createLocation: 'createAboveLocation' } } : c)),
  });
  return {
    ...rules,
    specialPowers: [...rules.specialPowers, power('fxa.PowerTracked'), power('fxa.PowerPlain')],
    commands: [...rules.commands, command('fxa.PowerTracked'), command('fxa.PowerPlain')],
    commandSets: [...rules.commandSets, { id: 'fxa.TrackedCenterSet', slots: [{ slot: 1, command: 'fxa.PowerTrackedCmd' }] }, { id: 'fxa.PlainCenterSet', slots: [{ slot: 1, command: 'fxa.PowerPlainCmd' }] }],
    objectCreationLists: [...rules.objectCreationLists, { id: 'fxa.OclTracked', steps: [step('fxa.TrackedShell')] }, { id: 'fxa.OclPlain', steps: [step('fxa.PlainShell')] }],
    objects: [...rules.objects, shell('fxa.TrackedShell', 'fxa.PowerTracked', true), shell('fxa.PlainShell', 'fxa.PowerPlain', false), centerFor('fxa.TrackedCenter', 'fxa.PowerTracked', 'fxa.OclTracked'), centerFor('fxa.PlainCenter', 'fxa.PowerPlain', 'fxa.OclPlain')],
  };
}

function fire(template: string, power: string) {
  const w = m6bAWorld({ extend: shellRules as never });
  const center = w.spawn(template, 1, 300, 300);
  w.step(40);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [center.id], power, pos: { x: 1000, y: 1000 } });
  w.step(1);
  return { w, center };
}

/** Kills one object and steps one tick (the world's events reach `w.events` when a tick ends). */
function kill(w: ReturnType<typeof m6bAWorld>, o: SimObject): void {
  w.world.kill(o.id, KILL);
  w.step(1);
}
const completed = (events: readonly SimEvent[]): SimEvent[] => events.filter((e) => e.type === 'specialPowerCompleted');
const shellsOf = (w: ReturnType<typeof m6bAWorld>, template: string): SimObject[] => w.world.objects().filter((o) => o.template.id === template);

describe('completeWhenLast', () => {
  it('a firing of three tracked shells reports the power done once, when the last one dies, with the structure as its creator', () => {
    const { w, center } = fire('fxa.TrackedCenter', 'fxa.PowerTracked');
    const shells = shellsOf(w, 'fxa.TrackedShell');
    expect(shells).toHaveLength(3);
    kill(w, shells[0]!);
    kill(w, shells[1]!);
    expect(completed(w.events)).toHaveLength(0);
    kill(w, shells[2]!);
    const done = completed(w.events);
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ type: 'specialPowerCompleted', player: 1, power: 'fxa.PowerTracked', creator: center.id, object: shells[2]!.id });
  });

  it('the order of the deaths does not matter: the last one to die completes it', () => {
    const { w } = fire('fxa.TrackedCenter', 'fxa.PowerTracked');
    const shells = shellsOf(w, 'fxa.TrackedShell');
    for (const s of [shells[2]!, shells[0]!]) kill(w, s);
    expect(completed(w.events)).toHaveLength(0);
    kill(w, shells[1]!);
    expect(completed(w.events)).toHaveLength(1);
  });

  it('two firings are tracked apart: the first completes while the second is still in the air', () => {
    const { w, center } = fire('fxa.TrackedCenter', 'fxa.PowerTracked');
    const second = w.spawn('fxa.TrackedCenter', 1, 600, 300);
    w.step(40);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [second.id], power: 'fxa.PowerTracked', pos: { x: 1400, y: 1000 } });
    w.step(1);
    const all = shellsOf(w, 'fxa.TrackedShell');
    expect(all).toHaveLength(6);
    // the shells are made firing by firing: ids ascend, the first three are the first structure's
    const firstFiring = all.slice(0, 3);
    for (const s of firstFiring) kill(w, s);
    const done = completed(w.events);
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ creator: center.id });
  });

  it('an object that leaves without dying ends its part through finishTrackedByPower (a gunship flying off the map), once', () => {
    const { w } = fire('fxa.TrackedCenter', 'fxa.PowerTracked');
    const shells = shellsOf(w, 'fxa.TrackedShell');
    kill(w, shells[0]!);
    kill(w, shells[1]!);
    finishTrackedByPower(shells[2]!);
    finishTrackedByPower(shells[2]!);
    w.step(1);
    expect(completed(w.events)).toHaveLength(1);
    kill(w, shells[2]!); // dying afterwards adds nothing: it had already ended its part
    expect(completed(w.events)).toHaveLength(1);
  });

  it('without the flag a creation list tags nothing (EA): the same three shells complete nothing', () => {
    const { w } = fire('fxa.PlainCenter', 'fxa.PowerPlain');
    const shells = shellsOf(w, 'fxa.PlainShell');
    expect(shells).toHaveLength(3);
    for (const s of shells) kill(w, s);
    expect(completed(w.events)).toHaveLength(0);
  });
});
