// Scenario expectation checks (plan 10.1). Each check reads facts about a finished run and reports pass or fail with the
// measured value, so a failure message says what the run actually did. Expectations are inputs from the scenario file;
// nothing here derives an expected value from the sim.

import type { ScenarioCheck, ScenarioWhere } from '@threat-command/packs/sim';
import type { SimEvent } from '../contracts';

export interface Point { x: number; y: number }

/** An event the runner kept for the `event` (with `where`), `interval`, `order`, `victory` and `aiEvent` checks. `seq` numbers every event of the run in emission order. */
export interface RecordedEvent { tick: number; event: SimEvent; seq: number }

/** Index of `ObjectSight` / `CellShroud` words in a series (`sight` and `cell` checks read these codes). */
export const SIGHT_CODES = ['visible', 'fogged', 'hidden', 'obscured'] as const;
export const CELL_CODES = ['clear', 'fogged', 'shrouded'] as const;
/** Index of the `stealth` check's states in a series (v4). */
export const STEALTH_CODES = ['visible', 'stealthed', 'detected'] as const;

/**
 * The per-tick series keys a check reads (`RunFacts.seriesAt`): the runner records exactly these. Formats:
 * `player:<id>:<field>` (`money` is a field), `count:<owner>:<template>:<any|true|false>`, `object:<ref>:<field>`;
 * Milestone 6b: `power:<player>:<power>` (1 when some module is ready), `science:<player>:<science>`, `upgrade:<player>:<upgrade>` (1 when the player owns the completed player upgrade), `rank:<player>:<field>`, `object:<ref>:owner` (the owner's player index) and `object:<ref>:garrison`,
 * `stealth:<viewer>:<ref>` (an index into `STEALTH_CODES`); a ref may be `@name`.
 * GLA milestone: `contained:<ref>:<ref | tunnels>`, `disguise:<viewer>:<ref>:<template | empty>` (1 when the viewer perceives exactly that), `setFlag:<ref>:<weapon|armor>:<flag>`,
 * `rider:<ref>:<template | empty>` (1 when the rider has that template, or the container is empty for empty), all 1 / 0; `tunnel:<player>:<count|max>` and `exists:<player>:<template>` are counts.
 * Milestone 6: `aiState:<player>:<counter|flag>:<name>`, `sight:<viewer>:<ref>` (an index into `SIGHT_CODES`), `cell:<viewer>:<x>:<y>` (world position; an index into `CELL_CODES`).
 */
export function seriesKeys(c: ScenarioCheck): string[] {
  switch (c.check) {
    case 'money': return [`player:${c.player}:money`];
    case 'player': return [`player:${c.player}:${c.field}`];
    case 'templateCount': return [`count:${c.owner}:${c.template}:${c.complete === undefined ? 'any' : String(c.complete)}`];
    case 'object': return [`object:${c.ref}:${c.field}`];
    case 'aiState': return [`aiState:${c.player}:${c.counter === undefined ? 'flag' : 'counter'}:${c.counter ?? c.flag}`];
    case 'sight': return [`sight:${c.viewer}:${c.ref}`];
    case 'cell': return [`cell:${c.viewer}:${c.pos[0]}:${c.pos[1]}`];
    // Milestone 6b
    case 'power': return c.fired === undefined ? [`power:${c.player}:${c.power}`] : [];
    case 'science': return [`science:${c.player}:${c.science}`];
    case 'upgrade': return [`upgrade:${c.player}:${c.upgrade}`];
    case 'rank': return [`rank:${c.player}:${c.field ?? 'level'}`];
    case 'owner': return [`object:${c.ref}:owner`];
    case 'garrison': return [`object:${c.ref}:garrison`];
    case 'stealth': return [`stealth:${c.viewer}:${c.ref}`];
    // GLA milestone (gen.scenario/5): 1 / 0 series, except `tunnel` and `exists` (a count)
    case 'contained': return [`contained:${c.ref}:${c.in}`];
    case 'tunnel': return [`tunnel:${c.player}:${c.count !== undefined ? 'count' : 'max'}`];
    case 'disguise': return [`disguise:${c.viewer}:${c.ref}:${c.as ?? ''}`];
    case 'setFlag': return [`setFlag:${c.ref}:${c.set}:${c.flag}`];
    case 'rider': return [`rider:${c.ref}:${c.template ?? ''}`];
    case 'exists': return [`exists:${c.player}:${c.template}`];
    case 'facing': return [`facing:${c.ref}:${c.at[0]}:${c.at[1]}`];
    default: return [];
  }
}

/** Event types a check needs the runner to record in full (the others only need counts). */
export function recordedEventTypes(c: ScenarioCheck): string[] {
  if (c.check === 'event' && (c.where !== undefined || c.minTick !== undefined || c.maxTick !== undefined)) return [c.type];
  if (c.check === 'interval') return [c.from.event, c.to.event];
  if (c.check === 'aiEvent') return [c.type];
  if (c.check === 'victory') return ['gameOver', 'playerDefeated'];
  if (c.check === 'order') return c.events.map((e) => e.event);
  if (c.check === 'power' && c.fired !== undefined) return ['specialPowerFired'];
  return [];
}

/** What a finished run exposes to the checks. Implemented by the runner. */
export interface RunFacts {
  readonly endTick: number;
  /** Player id of the only player with live units, else null. */
  readonly winner: string | null;
  readonly eventCounts: ReadonlyMap<string, number>;
  /** Live units (not structures) of a player at the end of the run. */
  liveUnits(owner: string): number;
  /** Units of a player that existed at the start and are dead at the end. */
  deadUnits(owner: string): number;
  isAlive(ref: string): boolean;
  /** Hit points at the end of the run (0 when dead). */
  health(ref: string): number;
  /** Position of `ref` after `tick` (its last position once dead); null before the run or for an unknown ref. */
  positionAt(ref: string, tick: number): Point | null;
  /** Tick at which `ref` died (left the world), or null if it survived. */
  deathTick(ref: string): number | null;
  /** Height of `ref` above the ground under it after `tick` (0 when no terrain service is present). */
  altitudeAt(ref: string, tick: number): number | null;
  /** All refs owned by a player. */
  refsOf(owner: string): readonly string[];
  /** Refs that were ordered to move or attack-move, with the last goal they were given. */
  readonly movers: ReadonlyMap<string, Point>;
  /** True when `ref`'s AI sits in `idle` at the end of the run. */
  isIdle(ref: string): boolean;
  // Milestone 5
  /** Events of one type, in order (recorded for types named by `event`-with-`where` and `interval` checks only). */
  recorded(type: string): readonly RecordedEvent[];
  /** Id of an object ref, for `where` fields that name an object. */
  refId(ref: string): number | undefined;
  /** The value of a series after `tick` (clamped to the end of the run); null when the object is gone or the key was not recorded. Booleans are 1 / 0. */
  seriesAt(key: string, tick: number): number | null;
  // Milestone 6
  /** Player index of a scenario player id (events carry indexes). */
  playerIndex(id: string): number | undefined;
  /** Scenario player id of a player index (empty for the neutral player). */
  playerId(index: number): string;
}

export interface CheckResult {
  check: ScenarioCheck['check'];
  ok: boolean;
  /** What was measured, human readable. */
  detail: string;
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const dist = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
const within = (v: number, min: number, max: number): boolean => v >= min && v <= max;

export function evaluateCheck(c: ScenarioCheck, f: RunFacts): CheckResult {
  switch (c.check) {
    case 'winner':
      return { check: 'winner', ok: f.winner === c.is, detail: `winner ${f.winner ?? 'none'}, expected ${c.is}` };
    case 'count': {
      const n = c.alive === false ? f.deadUnits(c.owner) : f.liveUnits(c.owner);
      return { check: 'count', ok: within(n, c.min, c.max), detail: `${c.owner} ${c.alive === false ? 'dead' : 'alive'} units ${n}, expected ${c.min}..${c.max}` };
    }
    case 'alive': {
      const want = c.is !== false;
      return { check: 'alive', ok: f.isAlive(c.ref) === want, detail: `${c.ref} ${f.isAlive(c.ref) ? 'alive' : 'dead'}, expected ${want ? 'alive' : 'dead'}` };
    }
    case 'health': {
      const hp = f.health(c.ref);
      return { check: 'health', ok: within(hp, c.min, c.max), detail: `${c.ref} health ${fmt(hp)}, expected ${c.min}..${c.max}` };
    }
    case 'position': {
      const near: Point = { x: c.near[0], y: c.near[1] };
      if (c.byTick === undefined) {
        const p = f.positionAt(c.ref, f.endTick);
        const d = p === null ? Infinity : dist(p, near);
        return { check: 'position', ok: d <= c.within, detail: `${c.ref} ends ${fmt(d)} from (${c.near[0]}, ${c.near[1]}), expected within ${c.within}` };
      }
      let best = Infinity;
      let at = -1;
      const last = Math.min(c.byTick, f.endTick);
      for (let t = 0; t <= last; t++) {
        const p = f.positionAt(c.ref, t);
        if (p === null) continue;
        const d = dist(p, near);
        if (d < best) {
          best = d;
          at = t;
        }
      }
      const ok = best <= c.within;
      return { check: 'position', ok, detail: `${c.ref} closest to (${c.near[0]}, ${c.near[1]}) by tick ${c.byTick}: ${fmt(best)} at tick ${at}, expected within ${c.within}` };
    }
    case 'endTick':
      return { check: 'endTick', ok: within(f.endTick, c.min, c.max), detail: `ended at tick ${f.endTick}, expected ${c.min}..${c.max}` };
    case 'event': {
      const windowed = c.minTick !== undefined || c.maxTick !== undefined;
      const n = c.where === undefined && !windowed
        ? (f.eventCounts.get(c.type) ?? 0)
        : f.recorded(c.type).filter((r) => (c.where === undefined || matchesWhere(r.event, c.where as ScenarioWhere, f)) && (c.minTick === undefined || r.tick >= c.minTick) && (c.maxTick === undefined || r.tick <= c.maxTick)).length;
      const ok = c.count !== undefined ? n === c.count : n >= (c.min ?? 0) && n <= (c.max ?? Infinity);
      const want = c.count !== undefined ? `${c.count}` : `${c.min ?? 0}..${c.max ?? '*'}`;
      return { check: 'event', ok, detail: `${n} ${c.type} events${c.where === undefined ? '' : ` where ${JSON.stringify(c.where)}`}${windowed ? ` in ticks ${c.minTick ?? 0}..${c.maxTick ?? '*'}` : ''}, expected ${want}` };
    }
    case 'pathVia': {
      const missing: string[] = [];
      for (const [cx, cy] of c.cells) {
        let hit = false;
        for (let t = 0; t <= f.endTick && !hit; t++) {
          const p = f.positionAt(c.ref, t);
          if (p !== null && Math.floor(p.x / 10) === cx && Math.floor(p.y / 10) === cy) hit = true;
        }
        if (!hit) missing.push(`(${cx}, ${cy})`);
      }
      return { check: 'pathVia', ok: missing.length === 0, detail: missing.length === 0 ? `${c.ref} passed through all ${c.cells.length} cells` : `${c.ref} never entered cell ${missing.join(', ')}` };
    }
    case 'minSeparation': {
      const refs = f.refsOf(c.owner);
      let min = Infinity;
      let at = -1;
      for (let t = c.fromTick; t <= f.endTick; t++) {
        for (let i = 0; i < refs.length; i++) {
          const dead = f.deathTick(refs[i] as string);
          if (dead !== null && t >= dead) continue;
          const a = f.positionAt(refs[i] as string, t);
          if (a === null) continue;
          for (let j = i + 1; j < refs.length; j++) {
            const deadJ = f.deathTick(refs[j] as string);
            if (deadJ !== null && t >= deadJ) continue;
            const b = f.positionAt(refs[j] as string, t);
            if (b === null) continue;
            const d = dist(a, b);
            if (d < min) {
              min = d;
              at = t;
            }
          }
        }
      }
      return { check: 'minSeparation', ok: min >= c.distance, detail: `${c.owner} closest pair ${fmt(min)} apart (tick ${at}) from tick ${c.fromTick}, expected >= ${c.distance}` };
    }
    case 'noIdleStuck': {
      const tol = c.within ?? 50;
      const stuck: string[] = [];
      for (const [ref, goal] of f.movers) {
        if (!f.isAlive(ref) || !f.isIdle(ref)) continue;
        const p = f.positionAt(ref, f.endTick);
        if (p !== null && dist(p, goal) > tol) stuck.push(`${ref} idle ${fmt(dist(p, goal))} from its goal`);
      }
      return { check: 'noIdleStuck', ok: stuck.length === 0, detail: stuck.length === 0 ? `no idle unit farther than ${tol} from its goal` : stuck.join('; ') };
    }
    case 'altitude': {
      let lo = Infinity;
      let hi = -Infinity;
      const last = Math.min(c.toTick ?? f.endTick, f.endTick);
      for (let t = c.fromTick; t <= last; t++) {
        const a = f.altitudeAt(c.ref, t);
        if (a === null) continue;
        lo = Math.min(lo, a);
        hi = Math.max(hi, a);
      }
      const ok = lo >= c.min && hi <= c.max;
      return { check: 'altitude', ok, detail: `${c.ref} altitude ${fmt(lo)}..${fmt(hi)} over ticks ${c.fromTick}..${last}, expected within ${c.min}..${c.max}` };
    }
    case 'facing': {
      // The series holds the heading error in degrees on the ticks the worker is working, and NaN on the others.
      const key = seriesKeys(c)[0] as string;
      let worked = 0;
      let worst = 0;
      let at = 0;
      for (let t = 0; t <= f.endTick; t++) {
        const v = f.seriesAt(key, t);
        if (v === null) continue;
        worked++;
        if (v > worst) {
          worst = v;
          at = t;
        }
      }
      const ok = worked >= c.minTicks && worst <= c.withinDegrees;
      return { check: 'facing', ok, detail: `${c.ref} worked ${worked} ticks (expected at least ${c.minTicks}) facing (${c.at[0]}, ${c.at[1]}) within ${fmt(worst)} degrees at worst (tick ${at}), expected at most ${c.withinDegrees}` };
    }
    case 'spread': {
      const tick = Math.min(c.atTick ?? f.endTick, f.endTick);
      const ps = c.refs.flatMap((r) => { const p = f.positionAt(r, tick); return p === null ? [] : [p]; });
      let sum = 0;
      let pairs = 0;
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { sum += dist(ps[i] as Point, ps[j] as Point); pairs++; }
      const mean = pairs === 0 ? 0 : sum / pairs;
      return { check: 'spread', ok: pairs > 0 && mean >= c.min, detail: `${c.refs.length} units were ${fmt(mean)} apart on average at tick ${tick}, expected at least ${c.min}` };
    }
    case 'travel': {
      const last = Math.min(c.toTick ?? f.endTick, f.endTick);
      let walked = 0;
      let prev: Point | null = null;
      for (let t = c.fromTick ?? 0; t <= last; t++) {
        const p = f.positionAt(c.ref, t);
        if (p === null) continue;
        if (prev !== null) walked += dist(prev, p);
        prev = p;
      }
      return { check: 'travel', ok: walked >= c.atLeast, detail: `${c.ref} walked ${fmt(walked)} over ticks ${c.fromTick ?? 0}..${last}, expected at least ${c.atLeast}` };
    }
    case 'maxExcursion': {
      const from: Point = { x: c.from[0], y: c.from[1] };
      let worst = 0;
      let at = 0;
      for (let t = c.fromTick ?? 0; t <= f.endTick; t++) {
        const p = f.positionAt(c.ref, t);
        if (p === null) continue;
        const d = dist(p, from);
        if (d > worst) {
          worst = d;
          at = t;
        }
      }
      return { check: 'maxExcursion', ok: worst <= c.atMost, detail: `${c.ref} got ${fmt(worst)} from (${c.from[0]}, ${c.from[1]}) at tick ${at}, expected at most ${c.atMost}` };
    }
    case 'money':
    case 'player':
    case 'object': {
      const key = seriesKeys(c)[0] as string;
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(key, tick);
      const what = c.check === 'money' ? `${c.player} money` : c.check === 'player' ? `${c.player} ${c.field}` : `${c.ref} ${c.field}`;
      return { check: c.check, ok: v !== null && holds(v, c), detail: `${what} ${v === null ? 'unavailable' : fmt(v)} at tick ${Math.min(tick, f.endTick)}, expected ${boundsText(c)}` };
    }
    case 'templateCount': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const kind = c.complete === undefined ? '' : c.complete ? ' complete' : ' under construction';
      return { check: 'templateCount', ok: v !== null && within(v, c.min, c.max), detail: `${c.owner} has ${v === null ? 'unknown' : fmt(v)}${kind} ${c.template} at tick ${Math.min(tick, f.endTick)}, expected ${c.min}..${c.max}` };
    }
    case 'victory': {
      const parts: string[] = [];
      let ok = true;
      const tickOk = (t: number): boolean => (c.minTick === undefined || t >= c.minTick) && (c.maxTick === undefined || t <= c.maxTick);
      const same = (got: readonly string[], want: readonly string[]): boolean => {
        const a = [...got].sort();
        const b = [...want].sort();
        return a.length === b.length && a.every((x, i) => x === b[i]);
      };
      if (c.winners !== undefined) {
        const over = f.recorded('gameOver')[0];
        const winners = over === undefined ? null : (over.event as Extract<SimEvent, { type: 'gameOver' }>).winners.map((i) => f.playerId(i));
        const good = winners !== null && same(winners, c.winners) && tickOk((over as RecordedEvent).tick);
        ok &&= good;
        parts.push(over === undefined ? `no gameOver event, expected winners [${c.winners.join(', ')}]` : `gameOver at tick ${over.tick} with winners [${(winners as string[]).join(', ')}], expected [${c.winners.join(', ')}]${c.minTick === undefined && c.maxTick === undefined ? '' : ` within ${c.minTick ?? 0}..${c.maxTick ?? '*'}`}`);
      }
      if (c.defeated !== undefined) {
        const defeats = f.recorded('playerDefeated').map((r) => ({ id: f.playerId((r.event as Extract<SimEvent, { type: 'playerDefeated' }>).player), tick: r.tick }));
        const last = defeats.reduce((m, d) => Math.max(m, d.tick), 0);
        const good = same(defeats.map((d) => d.id), c.defeated) && (c.winners !== undefined || tickOk(last));
        ok &&= good;
        parts.push(`defeated [${defeats.map((d) => `${d.id}@${d.tick}`).join(', ')}], expected [${c.defeated.join(', ')}]${c.winners === undefined && (c.minTick !== undefined || c.maxTick !== undefined) ? ` with the last at ${c.minTick ?? 0}..${c.maxTick ?? '*'}` : ''}`);
      }
      if (c.cause !== undefined) {
        const over = f.recorded('gameOver')[0];
        const got = over === undefined ? null : ((over.event as Extract<SimEvent, { type: 'gameOver' }>).cause ?? 'annihilation');
        ok &&= got === c.cause;
        parts.push(`gameOver cause ${got ?? 'none'}, expected ${c.cause}`);
      }
      return { check: 'victory', ok, detail: parts.join('; ') };
    }
    case 'aiEvent': {
      const index = f.playerIndex(c.player);
      const all = f.recorded(c.type).filter((r) => (r.event as unknown as { player?: number }).player === index && matchesWhere(r.event, c.where, f));
      const nth = c.nth ?? 1;
      const hit = all[nth - 1];
      const where = `${c.player} ${c.type}${c.where === undefined ? '' : ` ${JSON.stringify(c.where)}`} #${nth}`;
      const range = `${c.minTick ?? 0}..${c.maxTick ?? '*'}`;
      if (hit === undefined) return { check: 'aiEvent', ok: false, detail: `${where}: only ${all.length} such events, expected tick ${range}` };
      const ok = (c.minTick === undefined || hit.tick >= c.minTick) && (c.maxTick === undefined || hit.tick <= c.maxTick);
      return { check: 'aiEvent', ok, detail: `${where} at tick ${hit.tick}, expected ${range}` };
    }
    case 'aiState': {
      const v = f.seriesAt(seriesKeys(c)[0] as string, c.atTick);
      const what = `${c.player} ${c.counter ?? c.flag}`;
      if (c.flag !== undefined) return { check: 'aiState', ok: v !== null && (v === 1) === c.is, detail: `${what} ${v === null ? 'unavailable' : v === 1 ? 'true' : 'false'} at tick ${Math.min(c.atTick, f.endTick)}, expected ${String(c.is)}` };
      return { check: 'aiState', ok: v !== null && holds(v, c), detail: `${what} ${v === null ? 'unavailable' : fmt(v)} at tick ${Math.min(c.atTick, f.endTick)}, expected ${boundsText(c)}` };
    }
    case 'sight': {
      const v = f.seriesAt(seriesKeys(c)[0] as string, c.atTick);
      const got = v === null ? null : SIGHT_CODES[v];
      return { check: 'sight', ok: got === c.is, detail: `${c.viewer} sees ${c.ref} as ${got ?? 'unavailable'} at tick ${Math.min(c.atTick, f.endTick)}, expected ${c.is}` };
    }
    case 'cell': {
      const v = f.seriesAt(seriesKeys(c)[0] as string, c.atTick);
      const got = v === null ? null : CELL_CODES[v];
      return { check: 'cell', ok: got === c.is, detail: `${c.viewer}'s cell at (${c.pos[0]}, ${c.pos[1]}) is ${got ?? 'unavailable'} at tick ${Math.min(c.atTick, f.endTick)}, expected ${c.is}` };
    }
    case 'order': {
      let after = -1;
      const seen: string[] = [];
      for (const sel of c.events) {
        const hit = f.recorded(sel.event).find((r) => r.seq > after && matchesWhere(r.event, sel.where, f));
        if (hit === undefined) {
          return { check: 'order', ok: false, detail: `${seen.length === 0 ? `no ${sel.event} event` : `no ${sel.event} event after ${seen.join(', then ')}`}; expected ${c.events.map((e) => e.event).join(' then ')}` };
        }
        after = hit.seq;
        seen.push(`${sel.event} (tick ${hit.tick})`);
      }
      return { check: 'order', ok: true, detail: seen.join(', then ') };
    }
    case 'power': {
      const key = seriesKeys(c)[0];
      if (c.fired !== undefined) {
        const tick = c.atTick ?? f.endTick;
        const index = f.playerIndex(c.player);
        const n = f.recorded('specialPowerFired').filter((r) => {
          const e = r.event as Extract<SimEvent, { type: 'specialPowerFired' }>;
          return e.player === index && e.power === c.power && r.tick <= tick;
        }).length;
        return { check: 'power', ok: n === c.fired, detail: `${c.player} fired ${c.power} ${n} times by tick ${Math.min(tick, f.endTick)}, expected ${c.fired}` };
      }
      if (c.readyAtTick !== undefined) {
        let first = -1;
        const after = c.after ?? -1;
        for (let t = after + 1; t <= f.endTick && first < 0; t++) if (f.seriesAt(key as string, t) === 1 && (t === 0 || f.seriesAt(key as string, t - 1) !== 1)) first = t;
        return { check: 'power', ok: first === c.readyAtTick, detail: `${c.player}'s ${c.power} ready (rising edge) at tick ${first < 0 ? 'never' : first}, expected ${c.readyAtTick}` };
      }
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(key as string, tick);
      const want = c.ready !== false;
      return { check: 'power', ok: v !== null && (v === 1) === want, detail: `${c.player}'s ${c.power} ${v === null ? 'unavailable' : v === 1 ? 'ready' : 'not ready'} at tick ${Math.min(tick, f.endTick)}, expected ${want ? 'ready' : 'not ready'}` };
    }
    case 'science': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const want = c.owns !== false;
      return { check: 'science', ok: v !== null && (v === 1) === want, detail: `${c.player} ${v === null ? 'unavailable' : v === 1 ? 'owns' : 'lacks'} ${c.science} at tick ${Math.min(tick, f.endTick)}, expected ${want ? 'owned' : 'not owned'}` };
    }
    case 'upgrade': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const want = c.owns !== false;
      return { check: 'upgrade', ok: v !== null && (v === 1) === want, detail: `${c.player} ${v === null ? 'unavailable' : v === 1 ? 'owns' : 'lacks'} ${c.upgrade} at tick ${Math.min(tick, f.endTick)}, expected ${want ? 'owned' : 'not owned'}` };
    }
    case 'rank': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      return { check: 'rank', ok: v !== null && holds(v, c), detail: `${c.player} ${c.field ?? 'level'} ${v === null ? 'unavailable' : fmt(v)} at tick ${Math.min(tick, f.endTick)}, expected ${boundsText(c)}` };
    }
    case 'owner': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const got = v === null ? null : v === 0 ? 'neutral' : f.playerId(v);
      return { check: 'owner', ok: got === c.is, detail: `${c.ref} is owned by ${got ?? 'unavailable'} at tick ${Math.min(tick, f.endTick)}, expected ${c.is}` };
    }
    case 'garrison': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      return { check: 'garrison', ok: v === c.count, detail: `${c.ref} holds ${v === null ? 'unavailable' : fmt(v)} occupants at tick ${Math.min(tick, f.endTick)}, expected ${c.count}` };
    }
    case 'stealth': {
      const v = f.seriesAt(seriesKeys(c)[0] as string, c.atTick);
      const got = v === null ? null : STEALTH_CODES[v];
      return { check: 'stealth', ok: got === c.is, detail: `${c.viewer} perceives ${c.ref} as ${got ?? 'unavailable'} at tick ${Math.min(c.atTick, f.endTick)}, expected ${c.is}` };
    }
    case 'contained': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const want = c.is !== false;
      return { check: 'contained', ok: v !== null && (v === 1) === want, detail: `${c.ref} is ${v === null ? 'unavailable' : v === 1 ? 'inside' : 'not inside'} ${c.in} at tick ${Math.min(tick, f.endTick)}, expected ${want ? 'inside' : 'not inside'}` };
    }
    case 'tunnel': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const want = c.count ?? c.max;
      const what = c.count !== undefined ? 'occupants' : 'capacity';
      return { check: 'tunnel', ok: v !== null && v === want, detail: `${c.player}'s tunnel network has ${what} ${v === null ? 'unavailable' : fmt(v)} at tick ${Math.min(tick, f.endTick)}, expected ${String(want)}` };
    }
    case 'disguise': {
      const v = f.seriesAt(seriesKeys(c)[0] as string, c.atTick);
      return { check: 'disguise', ok: v === 1, detail: `${c.viewer} ${v === 1 ? 'perceives' : 'does not perceive'} ${c.ref} as ${c.as ?? 'itself'} at tick ${Math.min(c.atTick, f.endTick)}, expected it to` };
    }
    case 'setFlag': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      return { check: 'setFlag', ok: v !== null && (v === 1) === c.is, detail: `${c.ref} ${c.set} flag ${c.flag} is ${v === null ? 'unavailable' : v === 1 ? 'on' : 'off'} at tick ${Math.min(tick, f.endTick)}, expected ${c.is ? 'on' : 'off'}` };
    }
    case 'rider': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      return { check: 'rider', ok: v === 1, detail: `${c.ref} ${v === 1 ? 'has' : 'does not have'} ${c.template === null ? 'no rider' : `rider ${c.template}`} at tick ${Math.min(tick, f.endTick)}, expected it to` };
    }
    case 'exists': {
      const tick = c.atTick ?? f.endTick;
      const v = f.seriesAt(seriesKeys(c)[0] as string, tick);
      const bounds: Bounded = c.count !== undefined ? { is: c.count } : { ...(c.min === undefined ? {} : { min: c.min }), ...(c.max === undefined ? {} : { max: c.max }) };
      return { check: 'exists', ok: v !== null && holds(v, bounds), detail: `${c.player} has ${v === null ? 'unknown' : fmt(v)} ${c.template} at tick ${Math.min(tick, f.endTick)}, expected ${boundsText(bounds)}` };
    }
    case 'interval': {
      const from = f.recorded(c.from.event).find((r) => matchesWhere(r.event, c.from.where, f));
      const to = from === undefined ? undefined : f.recorded(c.to.event).find((r) => r.tick >= from.tick && matchesWhere(r.event, c.to.where, f));
      const d = from === undefined || to === undefined ? null : to.tick - from.tick;
      return {
        check: 'interval',
        ok: d !== null && within(d, c.min, c.max),
        detail: d === null
          ? `${from === undefined ? `no ${c.from.event} event` : `${c.to.event} never followed ${c.from.event} (tick ${from.tick})`}, expected ${c.min}..${c.max} ticks between them`
          : `${d} ticks from ${c.from.event} (tick ${(from as RecordedEvent).tick}) to ${c.to.event} (tick ${(to as RecordedEvent).tick}), expected ${c.min}..${c.max}`,
      };
    }
  }
}

/** `where`: every listed field of the event equals the value; a string naming a scenario ref equals that object's id. */
export function matchesWhere(event: SimEvent, where: ScenarioWhere | undefined, f: Pick<RunFacts, 'refId'>): boolean {
  if (where === undefined) return true;
  const rec = event as unknown as Record<string, unknown>;
  for (const [field, want] of Object.entries(where)) {
    const have = rec[field];
    if (typeof want === 'string' && typeof have === 'number') {
      const id = f.refId(want);
      if (id === undefined || id !== have) return false;
    } else if (have !== want) return false;
  }
  return true;
}

type Bounded = { is?: number | boolean; min?: number; max?: number };
const holds = (v: number, c: Bounded): boolean => {
  if (c.is !== undefined) return v === Number(c.is);
  return (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max);
};
const boundsText = (c: Bounded): string => (c.is !== undefined ? `${String(c.is)}` : `${c.min ?? '*'}..${c.max ?? '*'}`);
