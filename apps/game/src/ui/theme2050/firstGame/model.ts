// The guided first game's step model (docs/plans/first-game.md section 3). Pure: no DOM, no sim. The coach reads the game as `CoachFacts` (facts.ts), the nine steps say when each is
// done and what to mark, and `FirstGameRun` keeps the latched progress. Template and command ids of the 2050 ruleset the steps name are listed once here.

/** The ruleset templates the steps read. */
export const TEMPLATE = {
  hub: 'u2050.CommandHub', mason: 'u2050.Mason', fusionPlant: 'u2050.FusionPlant', depot: 'u2050.Depot', ferry: 'u2050.Ferry',
  musterPoint: 'u2050.MusterPoint', warden: 'u2050.Warden', lancer: 'u2050.Lancer',
} as const;

/** The control-bar commands the steps mark (`data-command` of a button). */
export const COMMAND = {
  fusionPlant: 'u2050.Cmd_BuildFusionPlant', depot: 'u2050.Cmd_BuildDepot', musterPoint: 'u2050.Cmd_BuildMusterPoint',
  trainWarden: 'u2050.Cmd_TrainWarden', trainLancer: 'u2050.Cmd_TrainLancer',
} as const;

/** Soldiers the `train` step waits for (a QA run lost 2 of 5 and stalled; 8 leaves a force that clears the defenders and goes on to the buildings). */
export const ARMY_SIZE = 8;

export interface Pt { x: number; y: number }

/** What the coach knows of the game: counters are latched by `FactsTracker`; the rest is read from the current frame. */
export interface CoachFacts {
  /** The player clicked Start on the welcome card. */
  welcomed: boolean;
  /** Templates of the local player's live objects in the selection. */
  selected: ReadonlySet<string>;
  /** The local player's finished (not under construction) buildings. */
  fusionPlants: number;
  depots: number;
  musterPoints: number;
  /** Deliveries of supplies to one of the local player's centres, ever. */
  deliveries: number;
  /** The local player's live Wardens and Lancers. */
  soldiers: number;
  /** Enemy objects the local player's objects have destroyed, ever. */
  kills: number;
  outcome: 'victory' | 'defeat' | null;
  /** Where to mark things on the map; null where the thing does not exist (or cannot be seen). */
  /** `at.enemy` is a surviving enemy building that counts for victory (not the enemy start, which is only the guess before any is known). */
  enemyTarget: boolean;
  at: { mason: Pt | null; ferry: Pt | null; musterPoint: Pt | null; dock: Pt | null; enemy: Pt | null };
}

/** The map things a step may ring. */
export type RingKind = 'mason' | 'ferry' | 'musterPoint' | 'dock' | 'enemy';

export interface CoachStep {
  id: string;
  /** The card in content/help/u2050/first-game.md. */
  card: string;
  done(f: CoachFacts): boolean;
  /** Commands to mark when the step's `needs` is selected (or there is none). */
  commands: readonly string[];
  /** Map rings; drawn when the step's `needs` is met, or when there is no `needs`. */
  rings: readonly RingKind[];
  /** The Cash readout is marked. */
  cash?: boolean;
  /** The template that must be selected for the commands to be there; until it is, the panel asks for it and the map rings it instead. */
  needs?: { template: string; label: string; ring: RingKind };
}

const MASON = { template: TEMPLATE.mason, label: 'Mason', ring: 'mason' } as const;

export const FIRST_GAME_STEPS: readonly CoachStep[] = [
  { id: 'welcome', card: 'first.welcome', done: (f) => f.welcomed, commands: [], rings: [] },
  { id: 'select', card: 'first.select', done: (f) => f.selected.has(TEMPLATE.mason), commands: [], rings: ['mason'] },
  { id: 'power', card: 'first.power', done: (f) => f.fusionPlants > 0, commands: [COMMAND.fusionPlant], rings: [], needs: MASON },
  { id: 'depot', card: 'first.depot', done: (f) => f.depots > 0, commands: [COMMAND.depot], rings: ['dock'], needs: MASON },
  { id: 'harvest', card: 'first.harvest', done: (f) => f.deliveries > 0, commands: [], rings: ['ferry'], cash: true },
  { id: 'barracks', card: 'first.barracks', done: (f) => f.musterPoints > 0, commands: [COMMAND.musterPoint], rings: [], needs: MASON },
  { id: 'train', card: 'first.train', done: (f) => f.soldiers >= ARMY_SIZE, commands: [COMMAND.trainWarden, COMMAND.trainLancer], rings: [], needs: { template: TEMPLATE.musterPoint, label: 'Muster Point', ring: 'musterPoint' } },
  { id: 'attack', card: 'first.attack', done: (f) => f.kills > 0, commands: [], rings: ['enemy'] },
  { id: 'win', card: 'first.win', done: (f) => f.outcome === 'victory', commands: [], rings: ['enemy'] },
];

/** Where a ring goes and how big it is (world units): small round things, and a wide one for the enemy base. */
export interface CoachRing { x: number; y: number; radius: number }
const RING_RADIUS: Record<RingKind, number> = { mason: 45, ferry: 45, musterPoint: 60, dock: 70, enemy: 160 };
/** The ring on one enemy building. */
const TARGET_RADIUS = 80;

export interface CoachMarks {
  commands: string[];
  rings: CoachRing[];
  cash: boolean;
  /** The label of the object to select first ("Mason"), or null. */
  selectFirst: string | null;
}

/** What a step marks right now: its buttons when the object it needs is selected, else a ring on that object and a request to select it. */
export function coachMarks(step: CoachStep, f: CoachFacts): CoachMarks {
  const ring = (k: RingKind): CoachRing[] => { const p = f.at[k]; return p === null ? [] : [{ x: p.x, y: p.y, radius: k === 'enemy' && f.enemyTarget ? TARGET_RADIUS : RING_RADIUS[k] }]; };
  const need = step.needs;
  if (need !== undefined && !f.selected.has(need.template)) return { commands: [], rings: ring(need.ring), cash: false, selectFirst: need.label };
  return { commands: [...step.commands], rings: step.rings.flatMap(ring), cash: step.cash === true, selectFirst: null };
}

export interface RunState {
  /** The first step not yet done; null when the game is won. */
  active: CoachStep | null;
  /** Zero-based index of `active` (the panel says "Step n of 9" with n = index + 1). */
  index: number;
  doneIds: string[];
  finished: boolean;
  selectFirst: string | null;
}

/**
 * The player's progress. A step's condition is latched: once true it stays done, and every step is checked each update, so playing out of order skips ahead. The active step is the
 * first not done. `finished` is true once the outcome has been a victory.
 */
export class FirstGameRun {
  private readonly done = new Set<string>();
  private won = false;

  update(f: CoachFacts): RunState {
    for (const s of FIRST_GAME_STEPS) if (!this.done.has(s.id) && s.done(f)) this.done.add(s.id);
    if (f.outcome === 'victory') this.won = true;
    const index = FIRST_GAME_STEPS.findIndex((s) => !this.done.has(s.id));
    const active = index < 0 ? null : FIRST_GAME_STEPS[index] as CoachStep;
    const need = active?.needs;
    return {
      active, index: index < 0 ? FIRST_GAME_STEPS.length : index, doneIds: FIRST_GAME_STEPS.filter((s) => this.done.has(s.id)).map((s) => s.id),
      finished: this.won, selectFirst: need !== undefined && !f.selected.has(need.template) ? need.label : null,
    };
  }
}
