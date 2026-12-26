// The last buildings a destroy-all objective still needs (`playerDefeated`, or `teamDestroyed` on a team of buildings), so the page can mark them on the ground and the
// radar once they are few. Read from the mission's compiled triggers and the world; it writes nothing, so it is in no hash, save or replay.
import { TICKS_PER_SECOND, hasStatus } from '@threat-command/sim';
import type { ObjectView, World } from '@threat-command/sim';
import type { CompiledMission } from '@threat-command/packs/sim';

/** Marked once this many buildings (or fewer) are still to destroy. */
export const LAST_FEW = 3;

export interface MissionTarget { id: number; x: number; y: number; r: number }

/** The smallest ring (world units), and the margin over a building's own footprint. */
const MIN_RADIUS = 90;
const MARGIN = 1.4;
/** A computer base starts as a building or two: it is not "the last few" until it has had this long to grow. */
export const BASE_GROWS_SECONDS = 180;

type Condition = CompiledMission['triggers'][number]['when'][number];
/**
 * What a condition still needs destroyed: `need` of `of` must go (0: it holds already). Null: it is not about destroying buildings. `begun`: some of it has fallen, so what
 * stands is what is left and not the whole of a small target the mission wants found (Deep Bore's three cores). A computer base is judged by its age instead: it loses and builds all match.
 */
interface Need { need: number; of: ObjectView[]; begun: boolean }
type Source = Pick<World, 'tick' | 'objectsOf' | 'missionState' | 'get'>;

const down = (o: ObjectView): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');
/** As the victory service counts them (`countsForVictory`). */
const keepsPlayerIn = (o: ObjectView): boolean => (o.template.kinds.includes('structure') || o.template.kinds.includes('caravan')) && o.template.kinds.includes('mpCountForVictory');

const every = (needs: (Need | null)[]): Need | null => {
  const some = needs.filter((n): n is Need => n !== null);
  return some.length === 0 ? null : { need: some.reduce((s, n) => s + n.need, 0), of: some.flatMap((n) => n.of), begun: some.some((n) => n.begun) };
};

function needOf(c: Condition, world: Source): Need | null {
  switch (c.type) {
    case 'playerDefeated': {
      if (world.tick < BASE_GROWS_SECONDS * TICKS_PER_SECOND) return null;
      const of = world.objectsOf(c.player).filter((o) => !down(o) && keepsPlayerIn(o));
      return { need: of.length, of, begun: true };
    }
    case 'teamDestroyed': {
      const members = world.missionState?.teams.find((t) => t.id === c.team)?.members ?? [];
      if (members.length === 0) return null; // not spawned yet
      const live = members.flatMap((id) => { const o = world.get(id); return o === undefined || down(o) ? [] : [o]; });
      const need = Math.max(0, live.length - (c.left ?? 0));
      const of = need === 0 ? [] : live.filter((o) => o.template.kinds.includes('structure'));
      return need > 0 && of.length === 0 ? null : { need, of, begun: live.length < members.length };
    }
    case 'all': return every(c.of.map((x) => needOf(x, world)));
    case 'any': {
      const needs = c.of.map((x) => needOf(x, world)).filter((n): n is Need => n !== null);
      if (needs.length === 0) return null;
      const need = Math.min(...needs.map((n) => n.need));
      return { need, of: needs.filter((n) => n.need <= Math.max(need, LAST_FEW)).flatMap((n) => n.of), begun: needs.some((n) => n.begun) };
    }
    case 'atLeast': {
      const needs = c.of.map((x) => needOf(x, world)).filter((n): n is Need => n !== null);
      const still = needs.filter((n) => n.need > 0).sort((a, b) => a.need - b.need);
      const short = c.count - (needs.length - still.length);
      if (needs.length === 0) return null;
      return { need: still.slice(0, Math.max(0, short)).reduce((s, n) => s + n.need, 0), of: short > 0 ? still.flatMap((n) => n.of) : [], begun: needs.some((n) => n.begun) };
    }
    default: return null;
  }
}

/** The buildings to mark now, ascending id: for every trigger that completes an open objective, what it still needs destroyed, once that is `LAST_FEW` or fewer. */
export function missionTargets(spec: Pick<CompiledMission, 'triggers'>, world: World): MissionTarget[] {
  const states = new Map((world.mission?.()?.objectives ?? []).map((o) => [o.id, o.state]));
  const found = new Map<number, MissionTarget>();
  for (const t of spec.triggers) {
    const completes = t.do.flatMap((a) => (a.type === 'objective' && a.state === 'complete' ? [states.get(a.id)] : []));
    // a trigger that also completes an objective not yet shown belongs to a later step
    if (!completes.includes('active') || completes.includes('hidden')) continue;
    const n = every(t.when.map((c) => needOf(c, world)));
    if (n === null || !n.begun || n.need === 0 || n.need > LAST_FEW) continue;
    for (const o of n.of) found.set(o.id, { id: o.id, x: o.pos.x, y: o.pos.y, r: Math.max(MIN_RADIUS, Math.round(o.geometry.majorRadius * MARGIN)) });
  }
  return [...found.values()].sort((a, b) => a.id - b.id);
}
