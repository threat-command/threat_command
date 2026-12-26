import type { ReplayEntry } from '../replay/port';
import type { ProfileMatch, ProfileTotal } from './port';

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const knownTeam = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function validPlayer(p: unknown): boolean {
  return object(p) && typeof p.player === 'number' && Number.isSafeInteger(p.player) && p.player > 0 && text(p.faction) &&
    (p.general === undefined || text(p.general)) && (p.difficulty === undefined || text(p.difficulty));
}

/** D9 validates the index envelope, not the presentation fields in its persisted JSON. */
function validEntry(entry: unknown): entry is ReplayEntry {
  return object(entry) && text(entry.id) && text(entry.finishedAt) && Number.isFinite(Date.parse(entry.finishedAt)) &&
    typeof entry.mapLabel === 'string' && typeof entry.tick === 'number' && Number.isSafeInteger(entry.tick) && entry.tick > 0 &&
    (entry.result === 'victory' || entry.result === 'defeat' || entry.result === 'draw') &&
    Array.isArray(entry.players) && entry.players.every(validPlayer);
}

type Player = ReplayEntry['players'][number];

function opponentsOf(players: readonly Player[], local: Player): Player[] | null {
  const others = players.filter((p) => p.player !== local.player);
  const team = local.team;
  if (!knownTeam(team)) return null;
  if (team === 0) return others;
  if (others.some((p) => !knownTeam(p.team))) return null;
  return others.filter((p) => p.team !== team);
}

/** Project from completed metadata only. A retired tape must not retire its match. */
export function projectProfile(rows: readonly Pick<ProfileMatch, 'entry' | 'replayId'>[], localPlayer: number): {
  history: ProfileMatch[]; factions: ProfileTotal[]; generals: ProfileTotal[];
} {
  const history: ProfileMatch[] = [];
  const seen = new Set<string>();
  const totals = new Map<string, ProfileTotal>();
  for (const { entry, replayId } of rows) {
    if (!validEntry(entry) || seen.has(entry.id)) continue;
    const local = entry.players.find((p) => p.player === localPlayer);
    if (!local) continue;
    seen.add(entry.id);
    history.push({ entry, replayId: replayId === entry.id ? replayId : null, opponents: opponentsOf(entry.players, local) });
    const { faction } = local;
    for (const general of [null, local.general ?? 'standard']) {
      const key = JSON.stringify([faction, general]);
      const total = totals.get(key);
      totals.set(key, { faction, general, played: (total?.played ?? 0) + 1,
        won: (total?.won ?? 0) + (entry.result === 'victory' ? 1 : 0) });
    }
  }
  history.sort((a, b) => Date.parse(b.entry.finishedAt) - Date.parse(a.entry.finishedAt) || a.entry.id.localeCompare(b.entry.id));
  const sorted = [...totals.values()].sort((a, b) => a.faction.localeCompare(b.faction) || (a.general ?? '').localeCompare(b.general ?? ''));
  return { history, factions: sorted.filter((t) => t.general === null), generals: sorted.filter((t) => t.general !== null) };
}
