// The 2050 map structures as the player is told about them (objectives slice O11): what the selection panel says about a capturable structure, the notices when one changes hands
// or a held War Factory sends its group, and which of them the minimap marks. Pure: the facts come from the rules (`objectiveFactsOf`, read once per template by the sim worker into the
// catalog), the holder from the snapshot, the names from the caller. Nothing here names a template: the role, the money, the heal and the factory's group are the rule data's.

/** What the client needs to know of a template's `objective` component and the parts that make it useful to its holder. Absent from every template without the component. */
export interface ObjectiveFacts {
  /** The component's `role` (`cannon`, `droneTower`, `factory`, `solar`; another role reads as a plain structure). */
  role: string;
  /** The Levy's claim time on it, when the structure sets its own (seconds). */
  claimSeconds?: number;
  /** `autoDeposit`: what it pays its holder and how often. */
  pays?: { amount: number; everyMs: number };
  /** `autoHeal`: what it heals the holder's side by, how often and how far. */
  heals?: { amount: number; everyMs: number; radius: number };
  /** The factory's period (seconds). */
  periodSeconds?: number;
  /** Every template a factory can send (any faction's group, any general's), so its notice counts only those. */
  spawnTemplates?: string[];
}

type Comp = { type: string; config: unknown };
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
/** The sim's tick rate: a loaded world's configs carry periods in ticks (`depositTimingTicks`), the rules files in milliseconds (`depositTimingMs`). */
const MS_PER_TICK = 1000 / 30;
/** A period in milliseconds from a config that says it either way (`<name>Ms`, or `<name>Ticks` once the sim has loaded it). */
const periodMs = (c: Record<string, unknown>, name: string): number | undefined => num(c[`${name}Ms`]) ?? (num(c[`${name}Ticks`]) === undefined ? undefined : Math.round((c[`${name}Ticks`] as number) * MS_PER_TICK));

/** The facts of a template from its components; undefined for a template without `objective`. */
export function objectiveFactsOf(components: readonly Comp[]): ObjectiveFacts | undefined {
  const obj = components.find((c) => c.type === 'objective');
  if (obj === undefined) return undefined;
  const cfg = (obj.config ?? {}) as { role?: unknown; claimSeconds?: unknown; periodSeconds?: unknown; spawns?: unknown };
  const out: ObjectiveFacts = { role: typeof cfg.role === 'string' ? cfg.role : '' };
  const claim = num(cfg.claimSeconds);
  if (claim !== undefined) out.claimSeconds = claim;
  const dep = components.find((c) => c.type === 'autoDeposit')?.config as Record<string, unknown> | undefined;
  const depEvery = dep === undefined ? undefined : periodMs(dep, 'depositTiming');
  if (dep !== undefined && num(dep.depositAmount) !== undefined && depEvery !== undefined) out.pays = { amount: dep.depositAmount as number, everyMs: depEvery };
  const heal = components.find((c) => c.type === 'autoHeal')?.config as Record<string, unknown> | undefined;
  const healEvery = heal === undefined ? undefined : periodMs(heal, 'healingDelay');
  if (heal !== undefined && num(heal.healingAmount) !== undefined && healEvery !== undefined) out.heals = { amount: heal.healingAmount as number, everyMs: healEvery, radius: num(heal.radius) ?? 0 };
  if (out.role === 'factory') {
    out.periodSeconds = num(cfg.periodSeconds) ?? 60;
    const t = new Set<string>();
    const addGroup = (g: unknown): void => { if (Array.isArray(g)) for (const u of g) if (typeof (u as { template?: unknown }).template === 'string') t.add((u as { template: string }).template); };
    if (Array.isArray(cfg.spawns)) {
      for (const row of cfg.spawns as { default?: unknown; byGeneral?: unknown }[]) {
        addGroup(row.default);
        if (Array.isArray(row.byGeneral)) for (const g of row.byGeneral as { groups?: unknown }[]) addGroup(g.groups);
      }
    }
    out.spawnTemplates = [...t].sort();
  }
  return out;
}

/** How the structure's holder stands to the person looking: `unheld` while player 0 holds it. */
export type HolderStanding = 'unheld' | 'own' | 'ally' | 'enemy' | 'neutral';

export function holderStanding(owner: number, viewer: number, relation: (a: number, b: number) => 'allies' | 'enemies' | 'neutral'): HolderStanding {
  if (owner === 0) return 'unheld';
  if (owner === viewer) return 'own';
  const r = relation(viewer, owner);
  return r === 'allies' ? 'ally' : r === 'enemies' ? 'enemy' : 'neutral';
}

const secs = (ms: number): string => { const s = Math.round(ms / 100) / 10; return `${s} s`; };

/** What the structure does for its holder, as one short clause ("pays you $40 every 10 s"), for the holder named `whom` ("you", or a player's name). Null for an unknown role. */
function benefit(f: ObjectiveFacts, whom: string): string | null {
  switch (f.role) {
    case 'cannon': return `fires on ${whom === 'you' ? 'your' : `${whom}'s`} enemies, on target`;
    case 'droneTower': return f.heals !== undefined
      ? `heals ${whom === 'you' ? 'your' : `${whom}'s`} side within ${f.heals.radius} and attacks everyone else`
      : `attacks everyone but ${whom === 'you' ? 'your' : `${whom}'s`} side`;
    case 'factory': return `sends ${whom} a free group every ${f.periodSeconds ?? 60} s`;
    case 'solar': return f.pays !== undefined ? `pays ${whom} $${f.pays.amount} every ${secs(f.pays.everyMs)}` : null;
    default: return null;
  }
}

/** What an unheld structure does: the cannon and the drone tower fire on every side, the other two wait for a holder. */
function unheldLine(f: ObjectiveFacts): string {
  switch (f.role) {
    case 'cannon': return 'Fires on every side in range, and misfires';
    case 'droneTower': return 'Its drones attack every side nearby';
    case 'factory': return `Idle. Held, it sends free units every ${f.periodSeconds ?? 60} s`;
    case 'solar': return f.pays !== undefined ? `Pays nobody. Held, it pays $${f.pays.amount} every ${secs(f.pays.everyMs)}` : 'Pays nobody';
    default: return 'Nobody holds it';
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The selection panel's two lines for a capturable structure: who holds it (and what to do about it when it is not the person's), then what it does now. `holderName` is the holder's
 * player name (unused for `unheld` and `own`).
 */
export function objectiveInfoLines(f: ObjectiveFacts, standing: HolderStanding, holderName: string): string[] {
  if (standing === 'unheld') return ['Neutral: take it with infantry', unheldLine(f)];
  if (standing === 'own') return ['Held by you', cap(benefit(f, 'you') ?? 'works for you')];
  const who = standing === 'ally' ? `Held by ${holderName}, your ally` : `Held by ${holderName}: retake it with infantry`;
  return [who, cap(benefit(f, holderName) ?? `works for ${holderName}`)];
}

/** The claim line under the holder line while a Levy's hold-to-claim runs: who claims, and the percent done (floored, so it reads 100% only when the claim is over). */
export function claimLine(claimer: number, fraction: number, viewer: number, nameOfPlayer: (p: number) => string): string {
  const pct = Math.floor(Math.max(0, Math.min(1, fraction)) * 100);
  return claimer === viewer ? `Your claim: ${pct}%` : `${nameOfPlayer(claimer)}'s claim: ${pct}%`;
}

/** A notice for the person: its text, how long it stays, and its tag (one tag for every structure notice, so a newer one replaces an older one). */
export interface ObjectiveNotice { text: string; ms: number; tag: 'objective' }

/**
 * The notice for an owner change of a capturable structure, or null: the person took one (any reason but a debug one), or lost one to another player. Nothing for a change between other
 * players, nor for one that goes back to neutral (the holder was eliminated), so a match with many structures does not talk all the time.
 */
export function objectiveOwnerNotice(
  e: { from: number; to: number; reason: string }, f: ObjectiveFacts, label: string, viewer: number, nameOfPlayer: (p: number) => string,
): ObjectiveNotice | null {
  if (e.from === e.to) return null;
  if (e.to === viewer) {
    const b = benefit(f, 'you');
    return { text: b === null ? `You took the ${label}` : `You took the ${label}: it ${b}`, ms: 6000, tag: 'objective' };
  }
  if (e.from === viewer && e.to !== 0) return { text: `You lost the ${label} to ${nameOfPlayer(e.to)}`, ms: 6000, tag: 'objective' };
  return null;
}

/** The notice when a held War Factory sends its group: the units by name and count, in the order first made ("The War Factory sent you Warden ×2, Dart ×1"). Null for an empty group. */
export function factoryGroupNotice(label: string, unitNames: readonly string[]): ObjectiveNotice | null {
  if (unitNames.length === 0) return null;
  const counts = new Map<string, number>();
  for (const n of unitNames) counts.set(n, (counts.get(n) ?? 0) + 1);
  return { text: `The ${label} sent you ${[...counts].map(([n, c]) => `${n} ×${c}`).join(', ')}`, ms: 5000, tag: 'objective' };
}

/** The minimap glyph's size and strokes in CSS pixels (the radar is drawn at about three times the size it is shown). */
export const OBJECTIVE_GLYPH = { radiusPx: 4, ringPx: 1.1, haloPx: 2.6, halo: 'rgba(5, 7, 10, 0.7)' } as const;

/** The minimap glyph's colours: an unheld structure is hollow (the radar's dark ground inside a pale ring); a held one is filled with `holderColor`, inside the same ring. */
export function objectiveGlyphStyle(held: boolean, holderColor: string): { fill: string; ring: string } {
  return held ? { fill: holderColor, ring: '#eceae4' } : { fill: '#14171b', ring: '#eceae4' };
}
