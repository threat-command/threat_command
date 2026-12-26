// Where H looks (K3): the player's headquarters, or with none standing (a mission with no base) their force.

export interface HomeObject { id: number; x: number; y: number }

/**
 * `hq` is the player's command centres, `own` everything else of theirs that is alive and selectable. The first headquarters; else the own object nearest the middle of them all, so
 * the view lands on the army and not on the empty ground between two groups. Null when the player has nothing left.
 */
export function homeTarget(hq: readonly HomeObject[], own: readonly HomeObject[]): HomeObject | null {
  const first = [...hq].sort((a, b) => a.id - b.id)[0];
  if (first !== undefined) return first;
  const x = own.reduce((n, o) => n + o.x, 0) / own.length, y = own.reduce((n, o) => n + o.y, 0) / own.length;
  const off = (o: HomeObject): number => Math.hypot(o.x - x, o.y - y);
  return [...own].sort((a, b) => off(a) - off(b) || a.id - b.id)[0] ?? null;
}
