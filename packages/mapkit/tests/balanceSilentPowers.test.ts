// The balance harness counts the presses the sim accepts but does not announce: the Tick's Detonate and the pack and unpack of a mobile base never emit `specialPowerFired` (their modules do not call
// `markTriggered`), for a player's press as for the AI's. The harness reads them from the command log (useTrack.ts `acceptedPresses`). The first test plays a real short Fray v Kiln game on the
// real 2050 rules and presses each one; the rest feed hand-written steps, with numbers written here.
import { beforeAll, describe, expect, it } from 'vitest';
import type { LoggedCommand, SimEvent, SimObject, World } from '@threat-command/sim';
import { loadMap, playMatch } from '../cli/balance/match';
import type { MatchResult, MatchSpec } from '../cli/balance/match';
import { useEnvOf } from '../cli/balance/rosterUse';
import { acceptedPresses } from '../cli/balance/useTrack';
import type { UseEnv } from '../cli/balance/useTrack';
import { setupAiMatch } from '../cli/mapAi';
import { U2050_FACTIONS } from '../cli/u2050Host';

const TICK = 'u2050.Ability_TickLatch';
const ARK_UNPACK = 'u2050.Ability_ArkUnpack';
const CAMP_PACK = 'u2050.Ability_CampPack';
const HIDEOUT_PACK = 'u2050.Ability_HideoutPack';
const HIVE_UNPACK = 'u2050.Ability_HiveUnpack';
const YARD_PACK = 'u2050.Ability_DrillYardPack';

describe('a real short game: every press the sim accepts is counted, and a refused one is not', () => {
  let fray: MatchResult['recording']['sides'][number];
  let kiln: MatchResult['recording']['sides'][number];
  const fired = (s: typeof fray, power: string): number => s.use.powers[power]?.fired ?? 0;

  beforeAll(async () => {
    const spec: MatchSpec = { factions: ['Fray', 'Kiln'], difficulties: ['normal', 'normal'], map: { kind: 'gen', seed: 1, size: 'S' }, simSeed: 1, minutes: 1, noRushMinutes: 0 };
    let firstSpawned = Infinity;
    const own = (w: World, owner: number, template: string): SimObject | undefined => [...w.objects()].filter((o) => o.owner === owner && o.template.id === template && o.id >= firstSpawned).sort((a, b) => a.id - b.id)[0];
    const press = (w: World, o: SimObject | undefined, power: string, source: 'player' | 'ai'): void => {
      if (o === undefined) throw new Error(`no object to press ${power}`);
      w.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power } as never, source);
    };
    const r = await playMatch(spec, {
      onTick(w, t) {
        const hq = [...w.objects()].find((o) => o.owner === 1 && o.template.id === 'u2050.Hideout');
        if (hq === undefined) return;
        if (t === 20) {
          firstSpawned = Math.max(...[...w.objects()].map((o) => o.id)) + 1;
          const spawn = (owner: number, template: string, dx: number, dy: number): void => w.enqueue({ type: 'debug.spawn', player: owner, template, owner, pos: { x: hq.pos.x + dx, y: hq.pos.y + dy, z: 0 }, yaw: 0 } as never);
          spawn(1, 'u2050.Tick', 300, 300);
          spawn(2, 'u2050.Rigger', 400, 300);
          spawn(1, 'u2050.Ark', 300, 0);
          spawn(1, 'u2050.Hideout', -300, 0);
          spawn(2, 'u2050.Hive', 0, -500);
        }
        if (t === 40) own(w, 1, 'u2050.Tick')?.slots.infiltrate?.execute('latch', own(w, 2, 'u2050.Rigger') as SimObject);
        if (t === 60) {
          press(w, own(w, 1, 'u2050.Tick'), TICK, 'ai');
          press(w, own(w, 1, 'u2050.Ark'), ARK_UNPACK, 'player');
          press(w, own(w, 1, 'u2050.Hideout'), HIDEOUT_PACK, 'ai');
          press(w, own(w, 2, 'u2050.Hive'), HIVE_UNPACK, 'player');
        }
        if (t === 100) press(w, own(w, 1, 'u2050.Ark'), ARK_UNPACK, 'ai'); // the change is under way: refused (invalidTarget), not counted
        if (t === 300) {
          press(w, own(w, 1, 'u2050.Camp'), CAMP_PACK, 'ai');
          press(w, own(w, 2, 'u2050.DrillYard'), YARD_PACK, 'player');
        }
      },
    });
    fray = r.recording.sides[0]!;
    kiln = r.recording.sides[1]!;
  }, 180000);

  it('the sides are Fray and Kiln', () => expect([fray.faction, kiln.faction]).toEqual(['u2050.FactionFray', 'u2050.FactionKiln']));
  it('a latched Tick that is told to detonate counts as one use of the Tick and of its power (an AI press)', () => {
    expect(fired(fray, TICK)).toBe(1);
    expect(fray.use.firedBy['u2050.Tick']).toBe(1);
    expect(fray.powerList[TICK]).toBe(1);
  });
  it('an Ark unpacking counts once, the second press while it changes (refused) not at all (a player press)', () => {
    expect(fired(fray, ARK_UNPACK)).toBe(1);
    expect(fray.use.firedBy['u2050.Ark']).toBe(1);
  });
  it('the Camp it became packing up counts once (an AI press)', () => {
    expect(fired(fray, CAMP_PACK)).toBe(1);
    expect(fray.use.firedBy['u2050.Camp']).toBe(1);
  });
  it('a Hideout packing counts once (an AI press)', () => {
    expect(fired(fray, HIDEOUT_PACK)).toBe(1);
    expect(fray.use.firedBy['u2050.Hideout']).toBe(1);
  });
  it('a Hive unpacking counts (a player press; Kiln\'s own AI also unpacks the Hive it starts with in this game, so at least the one pressed here)', () => {
    expect(fired(kiln, HIVE_UNPACK)).toBeGreaterThanOrEqual(1);
    expect(kiln.use.firedBy['u2050.Hive']).toBeGreaterThanOrEqual(1);
  });
  it('the Drill Yard it became packing up counts once (a player press)', () => {
    expect(fired(kiln, YARD_PACK)).toBe(1);
    expect(kiln.use.firedBy['u2050.DrillYard']).toBe(1);
  });
});

const PRESS_ENV: UseEnv = {
  factsOf: () => ({ unit: true, structure: false, aircraft: false, infantry: false, antiAir: false, detector: false, garrison: false, transport: false }),
  costOf: () => 0,
  relation: (a, b) => (a === b ? 'allies' : 'enemies'),
  reloadTicks: () => 0,
  upgradeTargets: () => [],
  upgradeCost: () => 0,
  silentPower: (p) => p === 'Detonate' || p === 'Pack',
};
const cmd = (tick: number, player: number, objects: number[], power: string): LoggedCommand => ({ tick, source: 'ai', command: { type: 'specialPower', player, objects, power } as never });

describe('acceptedPresses', () => {
  it('turns a logged press of a silent power into one specialPowerFired per object, at the tick it ran', () => {
    expect(acceptedPresses([cmd(40, 1, [7, 8], 'Pack')], [], PRESS_ENV)).toEqual([
      { type: 'specialPowerFired', tick: 40, player: 1, power: 'Pack', source: 7 },
      { type: 'specialPowerFired', tick: 40, player: 1, power: 'Pack', source: 8 },
    ]);
  });
  it('skips a press the step refused, for the refused object only', () => {
    const refused = { type: 'commandRejected', tick: 40, player: 1, commandType: 'specialPower', objects: [7], reason: 'invalidTarget' } as SimEvent;
    expect(acceptedPresses([cmd(40, 1, [7, 8], 'Pack')], [refused], PRESS_ENV)).toEqual([{ type: 'specialPowerFired', tick: 40, player: 1, power: 'Pack', source: 8 }]);
  });
  it('leaves a power the sim announces itself alone, and a power that is not silent', () => {
    const announced = { type: 'specialPowerFired', tick: 40, player: 1, power: 'Detonate', source: 7 } as SimEvent;
    expect(acceptedPresses([cmd(40, 1, [7], 'Detonate'), cmd(40, 1, [7], 'Strike')], [announced], PRESS_ENV)).toEqual([]);
  });
  it('is empty when the environment names no silent power (a Zero Hour game)', () => {
    const { silentPower: _drop, ...zh } = PRESS_ENV;
    expect(acceptedPresses([cmd(40, 1, [7], 'Pack')], [], zh)).toEqual([]);
  });
});

describe('the silent powers of the real 2050 rules', () => {
  it('the Tick Detonate and every pack and unpack are silent; a jet pack and a Hack are not', async () => {
    const c = await loadMap({ kind: 'gen', seed: 1, size: 'S' });
    const { world } = setupAiMatch(c, { game: '2050', seed: 1, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS.Kiln] });
    const env = useEnvOf(world);
    const silent = (p: string): boolean => env.silentPower?.(p) === true;
    expect(['TickLatch', 'ArkUnpack', 'CampPack', 'HideoutPack', 'CachePack', 'CaravanUnpack', 'HiveUnpack', 'DrillYardPack'].map((p) => silent(`u2050.Ability_${p}`))).toEqual([true, true, true, true, true, true, true, true]);
    expect(['NomadJetPack', 'HackerHack'].map((p) => silent(`u2050.Ability_${p}`))).toEqual([false, false]);
  });
});
