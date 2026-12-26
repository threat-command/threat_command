// The doctrine pass seam (docs/plans/fi-6c-ai.md, A0; how a slice adds a pass: docs/components/ai-doctrine-passes.md).
//
// A pass is one doctrine rule that owns its own state in its own file: a class with a zero-argument constructor, registered for checkpoints with `persistClasses`, and listed once in
// `PASS_CLASSES` below. `Abilities` (abilities.ts) constructs one of each, and then, every tick, after its own built-in passes:
//   - `update` runs the pass;
//   - `writeHash` hashes it, in list order;
//   - `holds` tells the team orders which units the pass has reserved (a mission's unit gets no team order: `Abilities.screen`);
//   - `missions` lists its open missions, which the balance harness reads for its mission-time and stranded invariants.
//
// The seam moves nothing by itself: with `PASS_CLASSES` empty, `Abilities` runs no pass, hashes none, and reserves no unit beyond its own, so every hash and save is as it was.
// A pass writes nothing to the hash while it is idle, so a game in which it never fires hashes as it did before the pass existed.

import type { Command, HashWriter, ObjectId } from '../../contracts';
import type { AiPlayer } from '../player';
import { TickLatch } from './latch';
import { RazorPass } from './razor';
import { JackOverridePass } from './jack';
import { ResurrectPass } from './resurrect';
import { EatWreckPass } from './eatWreck';
import { SalvagePass } from './salvage';
import { HopPass } from './hop';
import { TrojanDetonate } from './trojan';
import { ScrapSale } from './scrapSale';
import { CaravanPass } from './caravan';
import { DroneCloudPass } from './droneCloud';
import { RelayDropPass } from './relayDrop';
import { HardlinePass } from './hardline';
import { RecallPass } from './recallUnits';
import { VisionPowers } from './visionPowers';
import { ConscriptionPass } from './conscription';
import { ScrapRainPass } from './scrapRain';
import { NullCardsPass } from './nullCards';
import { LeasePass } from './lease';
import { Overdrive } from './overdrive';
import { RamChargePass } from './ramCharge';
import { ClaimPass } from './claim';
import { ScrapKitPass } from './scrapKits';
import { StrikeCorridorPass } from './strikeCorridor';
import { StandFastPass } from './standFast';
import { TotalNetworkPass } from './totalNetwork';
import { ObjectivePass } from './objectives';
import { KiteForwardPass } from './kiteForward';
import { HushForwardPass } from './hushForward';
import { SlingBusterPass } from './slingBuster';
import { RapidPrintSurgePass } from './rapidPrintSurge';
import { FinalNoticePass } from './finalNotice';
import { ForeclosurePass } from './foreclosure';
import { LienPass } from './lien';
import { UnbrokenPass } from './unbroken';
import { TotalMobilisationPass } from './totalMobilisation';
import { FirebreakPass } from './firebreak';
import { ScrapDetonationPass } from './scrapDetonation';
import { TurncoatPass } from './turncoat';
import { HomeDefencePass } from './homeDefence';

/** What a pass reads and does, handed to it each tick by `Abilities`. */
export interface PassContext {
  /** The controller the pass acts for. */
  readonly ai: AiPlayer;
  /** The current tick. */
  readonly tick: number;
  /** Gives an order for one of the pass's own units. It passes the reservation and is not a team order (`noteOrder` ignores it). */
  issue(cmd: Command): void;
  /** Whether the sim refused a doctrine order of this unit last tick (the refusal the built-in rules back off on). */
  refused(id: ObjectId): boolean;
  /**
   * Whether a pass that scans on its own cadence should leave this unit alone: the sim refused a doctrine order of it last tick, or it is inside the backoff that refusal started (150 ticks, then
   * 300 ... 3600; the same `retryAt` the built-in rules wait on). `refused` is the one-tick signal a mission ends on; a scan that picks sources uses this.
   */
  backedOff(id: ObjectId): boolean;
  /** Whether a Tap or flush mission, or another pass, has reserved this unit (a pass that picks units from the army leaves these alone). */
  reserved(id: ObjectId): boolean;
  /** Sends a unit back to its team's current order (what a mission does when it ends). Nothing if the unit is in no team or the team has no order. */
  rejoin(id: ObjectId): void;
}

/** One open mission of a pass, as the balance harness reads it. */
export interface PassMission {
  /** The pass's name (`DoctrinePass.name`). */
  readonly pass: string;
  /** The unit the mission reserves. */
  readonly unit: ObjectId;
  /** The tick the mission started. */
  readonly start: number;
}

export interface DoctrinePass {
  /** A short name for the harness and the logs, e.g. `latch`. Unique among the passes. */
  readonly name: string;
  /** Once per tick. A pass with nothing to decide returns at once and draws nothing from `ai.rng`. */
  update(ctx: PassContext): void;
  /** Hashed in list order. Writes nothing while the pass is idle. */
  writeHash(h: HashWriter): void;
  /** Whether the pass has reserved this unit now: team orders do not reach it while it holds. */
  holds(id: ObjectId): boolean;
  /** Optional: true when a unit the pass holds still gets its own special power pressed by the unit rules (the Hush's pulse). The press is not a team order, so the unit is not sent back to one after it. */
  keepsPowers?(id: ObjectId): boolean;
  /** The pass's open missions (none when it runs no mission). */
  missions(): readonly PassMission[];
}

/** A pass class: constructed with no arguments, and registered for checkpoints (`persistClasses`) in its own file. */
export type DoctrinePassClass = new () => DoctrinePass;

/**
 * The passes, in the order they run and hash. A rule slice adds its class here (one line, append-only).
 */
export const PASS_CLASSES: readonly DoctrinePassClass[] = [TickLatch, RazorPass, JackOverridePass, ResurrectPass, SalvagePass, HopPass, TrojanDetonate, ScrapSale, CaravanPass, DroneCloudPass, RelayDropPass, HardlinePass, RecallPass, VisionPowers, ConscriptionPass, ScrapRainPass, NullCardsPass, Overdrive, LeasePass, RamChargePass, ClaimPass, ScrapKitPass, StrikeCorridorPass, StandFastPass, TotalNetworkPass, ObjectivePass, KiteForwardPass, HushForwardPass, EatWreckPass, SlingBusterPass, RapidPrintSurgePass, FinalNoticePass, ForeclosurePass, LienPass, UnbrokenPass, TotalMobilisationPass, FirebreakPass, ScrapDetonationPass, TurncoatPass, HomeDefencePass];
