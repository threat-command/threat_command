// `__game.debug`: what a browser test needs to prove a gameplay change in a real match (money, health, a damaged structure on demand).
// Dev server only, like the rest of `__game`: main.ts builds it inside its `import.meta.env.DEV` block, so a production bundle holds none of this
// (apps/game/tests/buildBundle.test.ts looks for the marker below in every shipped chunk).
import type { App } from '../app';

export const QA_DEBUG_MARKER = 'gen-qa-debug-surface';

export function debugHooks(app: App) {
  const store = app.client.store;
  /** Exact max health of the objects the panel is looking at (the sim's `inspect`). */
  const inspected = { get: (id: number): number | undefined => (app.client.ui?.inspect ?? []).find((v) => v.id === id && v.maxHealth > 0)?.maxHealth };
  let byTemplate: Map<string, number> | null = null;
  /** Body max health of every template in the match's ruleset, read once the ruleset is there. */
  const rulesMax = (): Map<string, number> => {
    if (byTemplate !== null) return byTemplate;
    const entries = (app as unknown as { rulesFiles: { objects?: { entries?: { id: string; components?: { key?: string; config?: { maxHealth?: number } }[] }[] } } | null }).rulesFiles?.objects?.entries;
    const m = new Map<string, number>();
    for (const e of entries ?? []) { const hp = e.components?.find((c) => c.key === 'body')?.config?.maxHealth; if (typeof hp === 'number' && hp > 0) m.set(e.id, hp); }
    if (m.size > 0) byTemplate = m; // not cached while the ruleset is absent
    return m;
  };
  return {
    marker: QA_DEBUG_MARKER,
    /** Money of every player the snapshot carries, by player index. */
    money: (): Record<number, number> => Object.fromEntries(store.players.map((p, i) => [i, p.money])),
    /** Money of one player. */
    moneyOf: (player: number): number | null => store.players[player]?.money ?? null,
    /**
     * Health, owner and template of every object (or of one `id`). `health` is the snapshot's value (a FRACTION of full, 0..1), `dead` its death flag; `maxHealth` and `hp` (= health x maxHealth)
     * are in hit points, the unit `damage()` takes. `maxHealth` is the sim's exact figure while the object is selected or inspected, else the ruleset's body figure for its template
     * (a veterancy or upgrade bonus to max health is then not in it); null when neither is known, and `hp` with it.
     */
    health: (id?: number): { id: number; owner: number; template: string; health: number; dead: boolean; maxHealth: number | null; hp: number | null }[] =>
      [...store.cur.values()].filter((p) => id === undefined || p.id === id).map((p) => {
        const maxHealth = inspected.get(p.id) ?? rulesMax().get(p.template) ?? null;
        return { id: p.id, owner: p.owner, template: p.template, health: p.health, dead: p.dead, maxHealth, hp: maxHealth === null ? null : p.health * maxHealth };
      }),
    /**
     * `debug.damage <objectId> <amount>`: sent as an ordinary command, so it is recorded and replayed like any other. By default unresistable (no armour, no assist). With a `damageType`
     * ('armorPiercing', 'smallArms' ...) it is a real hit from `player`: the victim's armour of that type, the attacker's assist damage factor and the victim owner's assist armor factor apply.
     */
    damage: (objectId: number, amount: number, player = 1, damageType?: string): void =>
      app.client.command({ type: 'debug.damage', player, objects: [objectId], amount, ...(damageType === undefined ? {} : { damageType }) }),
    /** `debug.giveMoney`: `amount` (negative takes) to `player`, an ordinary command; read it back with `moneyOf`. */
    giveMoney: (player: number, amount: number): void => app.client.command({ type: 'debug.giveMoney', player, to: player, amount }),
  };
}
