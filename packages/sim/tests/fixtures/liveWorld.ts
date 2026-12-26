// A world with LIVE content over a ruleset (Milestone 7): the real engine parts over a private compile, the way the scenario runner and the sim host build one.
import type { OverlayV1 } from '@threat-command/packs/sim';
import type { MapSource, PlayerSetup, RulesetInput, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, overlayRuleset, realParts } from '../../src';
import { miniRuleset } from './mini';

export const LIVE_PLAYERS: readonly PlayerSetup[] = [
  { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' }], money: 5000 },
  { index: 2, faction: 'fx.B', color: 2, relations: [{ with: 1, relation: 'enemies' }], money: 5000 },
];

export interface LiveWorld {
  world: World;
  /** The stock ruleset the world was built from (before the start stack). */
  input: RulesetInput;
  spawn(template: string, owner: number, x: number, y: number): SimObject;
  /** Every event of every step so far. */
  events: SimEvent[];
  step(n?: number): void;
  /** Enqueues an `overlay.apply` for player 1 and steps once; returns the events of that step. */
  apply(stack: readonly OverlayV1[], source?: 'player' | 'ai'): SimEvent[];
  /** Health of an object over time: one entry per tick it changes in `[tick, delta]`. */
  watch(id: number): { tick: number; delta: number }[];
}

export interface LiveWorldOptions {
  ruleset?: RulesetInput;
  startStack?: readonly OverlayV1[];
  map?: MapSource;
  seed?: number;
  players?: readonly PlayerSetup[];
  /** Hand the world the content compiled by someone else (the sharing test). */
  content?: ReturnType<typeof compileContent>;
  live?: boolean;
}

export function liveWorld(opts: LiveWorldOptions = {}): LiveWorld {
  const input = opts.ruleset ?? miniRuleset();
  const started = overlayRuleset(input, opts.startStack ?? []);
  if (!started.ok) throw new Error(JSON.stringify(started.errors));
  const content = opts.content ?? compileContent(started.input);
  const map = opts.map ?? flat(120, 80);
  const parts = realParts(map, content);
  const world = createSim({
    seed: opts.seed ?? 1,
    content: parts.content ?? content,
    map,
    players: opts.players ?? LIVE_PLAYERS,
    factories: parts.factories,
    services: parts.services,
    debugCommands: true,
    ...(opts.live === false ? {} : { live: { ruleset: input, startStack: opts.startStack ?? [], prepare: parts.prepare as NonNullable<typeof parts.prepare> } }),
  });
  parts.bind?.(world);
  // persist: transient - the test harness's own records
  const watched = new Map<number, { tick: number; delta: number }[]>();
  const events: SimEvent[] = [];
  const last = new Map<number, number>();
  const lw: LiveWorld = {
    world,
    input,
    events,
    spawn: (template, owner, x, y) => world.create(template, owner, { x, y, z: 0 }, 0),
    apply(stack, source = 'player') {
      world.enqueue({ type: 'overlay.apply', player: 1, stack }, source);
      const before = events.length;
      lw.step(1);
      return events.slice(before);
    },
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        events.push(...world.step().events);
        for (const [id, log] of watched) {
          const body = world.get(id)?.slots.body;
          if (body === undefined) continue;
          const prev = last.get(id) ?? body.maxHealth;
          if (body.health !== prev) log.push({ tick: world.tick, delta: body.health - prev });
          last.set(id, body.health);
        }
      }
    },
    watch(id) {
      const log: { tick: number; delta: number }[] = [];
      watched.set(id, log);
      return log;
    },
  };
  return lw;
}

/**
 * `fixture:mini` with what the registry rows need to be addressable: the Overlord's gun carries scatter, a bonus, an idle auto-reload and a pre-attack delay,
 * the Crusader has a cost, a second armour exists, and every locomotor carries the damaged and lift fields.
 */
export function liveRuleset(): RulesetInput {
  const base = miniRuleset();
  return {
    ...base,
    objects: base.objects.map((o) => (o.id === 'fx.Crusader' ? { ...o, cost: { money: 900, buildTimeSec: 10, refund: 450 }, vision: { range: 150, shroudClearRange: 150 } } : o)),
    weapons: (base.weapons ?? []).map((w) => (w.id === 'fx.OverlordGun'
      ? {
        ...w, scatter: { radius: 3, vsInfantry: 2, targetScalar: 1, targets: [] }, bonuses: [{ condition: 'veteran', field: 'damage', percent: 125 }],
        autoReloadWhenIdleMs: 1000, preAttackDelayMs: 300,
      }
      : w)),
    // GLA milestone: the row 'gameData maxTunnelCapacity' needs a game data entry that carries the field (a gen.rules/5 pack always writes it)
    gameData: { ...(base.gameData ?? {}), maxTunnelCapacity: 10 },
    armors: [...(base.armors ?? []), { id: 'fx.HeavyArmor', damagePercent: { armorPiercing: 50, normal: 50, unresistable: 100 } }],
    // Milestone 6b: one science and one power for the registry rows 'sciences purchaseCost' and 'specialPowers reloadMs'
    sciences: [{ id: 'fx.SciStrike', prerequisites: [], purchaseCost: 1, grantable: true }],
    specialPowers: [{ id: 'fx.PowerStrike', power: 'strike', reloadMs: 30000, requiredScience: 'fx.SciStrike', publicTimer: false, sharedSyncedTimer: false }],
    locomotors: (base.locomotors ?? []).map((l) => (l.id === 'fx.TreadLoco' ? { ...l, speedDamaged: 40, minSpeed: 0, lift: 0, liftDamaged: 0, accelerationDamaged: 400, turnRateDamagedDegPerSec: 90 } : l)),
  };
}

export const overlay = (id: string, patches: OverlayV1['patches']): OverlayV1 => ({
  schema: 'gen.overlay/1', id, label: id, targets: { pack: 'fixture:mini', schema: '^3' }, patches,
});
