// The doctrine layer of the skirmish AI (docs/plans/2050-ai-roster.md, task R3): the skeleton the later tasks fill. It runs inside the same controller as the plan engine and decides
// what the plan engine cannot express (which unit fills a team slot, when to press an ability, which upgrade or power is worth it, who garrisons or rides).
//
// It is on only when the compiled plan carries a `doctrine` block that lists at least one feature. The 2050 compiler writes a block (all features off for now); the Zero Hour importer
// never does. Off, the three shared files (`player.ts`, `teams/index.ts`, `economy.ts`) each make one call that returns at once, and nothing of the doctrine is hashed, so the AI runs
// and hashes exactly as before. On, its state goes into the controller hash and is saved with the player (persistClasses).
//
// Determinism: draw only from `ai.rng`, iterate in sorted order, integer arithmetic (docs/components/dmath.md).

import type { AiTeamDef, DoctrineFeature, HashWriter, SkirmishAiDef, TemplateDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import type { AiPlayer } from '../player';
import { Abilities } from './abilities';
import { Ledger } from './ledger';
import type { Line, PassInput } from './composition';
import { chooseDefence, composeTeam, producibleUnits } from './composition';
import type { ThreatPicture } from './threat';
import { stealthEvidenceIn, stealthInPlay, takeThreatPicture, writeThreatHash } from './threat';
import { firePowers } from './powers';
import { runSupport, SupportState } from './support';
import { buySciences, buyUpgrade, UPGRADE_EVERY } from './purchases';

export { Abilities, SCAN_TICKS } from './abilities';

export { Ledger } from './ledger';
export type { Claim, ClaimKind } from './ledger';

/** The six switches, in the order they are hashed. */
export const DOCTRINE_FEATURES: readonly DoctrineFeature[] = ['ledger', 'composition', 'abilities', 'powers', 'purchases', 'support'];

/** The same plan with exactly these doctrine features on (none: a block that switches nothing). For tests and the harness; a compiled plan names its features itself. */
export function withDoctrine(def: SkirmishAiDef, features: readonly DoctrineFeature[]): SkirmishAiDef {
  return { ...def, doctrine: { features: DOCTRINE_FEATURES.filter((f) => features.includes(f)) } };
}

/** Ticks between two doctrine passes (the plan's "spread intervals"; the later features read it). */
export const DOCTRINE_INTERVAL_TICKS = 15;
/** Ticks between two threat pictures ("every few seconds"). */
export const THREAT_INTERVAL_TICKS = 60;

export class Doctrine {
  /** The features that are on, in `DOCTRINE_FEATURES` order. Empty: the doctrine is off. */
  readonly features: readonly DoctrineFeature[];
  readonly ledger = new Ledger();
  /** The unit-ability registry (abilities.ts, task R5): on with the `abilities` feature; its state is hashed only then. */
  readonly abilities: Abilities;
  /** Tick of the last doctrine pass. */
  lastPass = -DOCTRINE_INTERVAL_TICKS;
  // composition (R4): the threat picture, the latest sign of stealth (-1: none), and the lines each team prototype is built with now (null: the plan's own). Written only with the feature on.
  threat: ThreatPicture | null = null;
  stealthTick = -1;
  lineSets: (Line[] | null)[] = [];
  /** The battle plan the `powers` feature last asked for (1 bombardment, 2 hold the line, 3 search and destroy), 0 none: it asks again only when the posture changes. Hashed only with `powers` on. */
  battlePlan = 0;
  /** `support` (R7): the garrisons and healing transports it filled, the riders it unloaded, the last attack on the base. Hashed only with `support` on. */
  support = new SupportState();

  constructor(private readonly ai: AiPlayer) {
    const listed = ai.def.doctrine?.features ?? [];
    this.features = DOCTRINE_FEATURES.filter((f) => listed.includes(f));
    this.abilities = new Abilities(ai);
  }

  /** Whether any feature is on. The gate of every hook in the shared files. */
  get on(): boolean {
    return this.features.length > 0;
  }
  has(feature: DoctrineFeature): boolean {
    return this.features.includes(feature);
  }

  /** Called once per tick by `AiPlayer.update`; does its work every `DOCTRINE_INTERVAL_TICKS`. */
  update(): void {
    if (!this.on) return;
    const tick = this.ai.tick;
    if (this.has('composition')) this.stealthTick = stealthEvidenceIn(this.ai, this.ai.ctx.events ?? [], this.stealthTick); // every tick: an event is seen once
    if (this.has('abilities')) this.abilities.update(); // every tick: each source is checked at its own offset in the interval
    if (tick - this.lastPass < DOCTRINE_INTERVAL_TICKS) return;
    this.lastPass = tick;
    if (this.has('ledger')) this.ledger.expire(tick);
    if (this.has('composition')) this.composePass(tick);
    const pass = Math.floor(tick / DOCTRINE_INTERVAL_TICKS);
    if (this.has('powers')) this.battlePlan = firePowers(this.ai, pass, this.battlePlan);
    if (this.has('support')) runSupport(this.ai, this.support, pass);
    if (this.has('purchases')) {
      buySciences(this.ai);
      if (pass % UPGRADE_EVERY === 0) buyUpgrade(this.ai, this.has('ledger') ? this.ledger : null);
    }
  }

  /** `composition`: a fresh threat picture every `THREAT_INTERVAL_TICKS`, then the lines of every team prototype from it. */
  private composePass(tick: number): void {
    if (this.threat === null || tick - this.threat.tick >= THREAT_INTERVAL_TICKS) this.threat = takeThreatPicture(this.ai);
    const input: PassInput = { pic: this.threat, stealth: stealthInPlay(this.threat, this.stealthTick, tick), cands: producibleUnits(this.ai) };
    const teams = this.ai.def.teams;
    this.lineSets = teams.map((def) => {
      const roster = def.units.filter((u) => this.ai.tpl(u.template) !== undefined && this.ai.w.queries.inRoster('object', u.template));
      return composeTeam(this.ai, def, roster, input);
    });
  }

  /** The hook in `Teams.lines`: the unit lines a team is built with. With `composition` on, the lines of the latest pass; before the first pass, or when nothing can fill the plan's slot, the plan's own. */
  composeLines(proto: number, _def: AiTeamDef, lines: AiTeamDef['units']): AiTeamDef['units'] {
    const composed = this.lineSets[proto];
    return composed === null || composed === undefined ? lines : composed;
  }

  /** The hook in the base planner: the defence structure to raise next (the plan's own when `composition` is off, or nothing fits). */
  defenceChoice(planned: string | null): string | null {
    if (!this.has('composition') || this.threat === null) return planned;
    return chooseDefence(this.ai, this.threat, stealthInPlay(this.threat, this.stealthTick, this.ai.tick), planned);
  }

  /** The hook in `Economy.startTraining`: true when the ledger holds this order back for a claim ahead of it. */
  holdsBack(template: TemplateDef): boolean {
    if (!this.has('ledger')) return false;
    return this.ledger.holdsBack(template.id, template.cost.money, this.ai.w.players[this.ai.player]?.money ?? 0);
  }

  /** Written only when the doctrine is on, so a plan without it hashes as before. */
  writeHash(h: HashWriter): void {
    if (!this.on) return;
    h.u8(0x7d);
    h.u8(this.features.length);
    for (const f of this.features) h.u8(DOCTRINE_FEATURES.indexOf(f));
    h.i32(this.lastPass);
    this.ledger.writeHash(h);
    if (this.has('composition')) {
      writeThreatHash(h, this.threat);
      h.i32(this.stealthTick);
      h.u32(this.lineSets.length);
      for (const set of this.lineSets) {
        if (set === null) { h.u32(0xffffffff); continue; }
        h.u32(set.length);
        for (const l of set) { h.str(l.template); h.u32(l.min); h.u32(l.max); }
      }
    }
    if (this.has('powers')) h.u8(this.battlePlan);
    if (this.has('abilities')) this.abilities.writeHash(h);
    if (this.has('support')) this.support.writeHash(h);
  }
}

persistClasses(Doctrine);
