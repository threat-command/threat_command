// Sim events to sound cues (Milestone 6 plan 7.4 item 7, decision M6-D6): the minimal audio of the gate. A cue is a logical name ("fire", "death.unit",
// "eva.baseUnderAttack") with an optional place in the world and an optional variant (the weapon or template it belongs to). The player resolves a cue to a sound
// from the skin's audio catalog, or to a synthesised stand-in. Pure: events and lookups in, cues out, plus the throttle that keeps a firefight from becoming noise.
import type { SimEvent } from '@threat-command/sim';
import type { LoopFeed, LoopState } from './loops';
import { isFirewallUpgrade, isModeGrant, asHackEnded } from './hacking';
import { asMunitionEvent, impactKindOf } from './munitions';

export interface AudioCue {
  /** Logical name: `fire`, `hit`, `detonation`, `munition.shotDown`, `munition.jammed`, `death.unit`, `death.structure`, `ack.select`, `ack.move`, `ack.attack`, `eva.*`, `loop.start`, `loop.stop`, `loop.move`. */
  name: string;
  /** The weapon or template id the sound may be specific to. */
  variant?: string;
  /** The template of the object that makes the sound when that is not the variant (a weapon's shooter); for a `hit`, the struck object's class. */
  by?: string;
  /** World position for panning and distance; absent for UI and EVA sounds. */
  at?: { x: number; y: number };
  /** Higher plays first when too many compete (EVA above fire). */
  priority: number;
  /** A selection cue of a structure: the sound of a building, not of a unit. Also set on `loop.start`, which looks up the structure's `<Stem>Ambient`. */
  structure?: true;
  /** The object a loop belongs to (`loop.start`, `loop.stop`, `loop.move`): the key a stop finds the voice by. No other cue carries one. */
  object?: number;
  /** A locomotion loop, keyed separately from the object's ambient loop. */
  movement?: true;
  /** Locomotion playback rate, derived from applied snapshot speed. */
  rate?: number;
  /** `loop.start` only: how the structure is doing, when its hum has a variant for it (`damaged`: `<Stem>AmbientDamaged`). Absent is the plain hum. */
  state?: LoopState;
  /** A death sound that plays only when the object's FX list made none (EA plays a death once, through the FX list's Sound nugget). */
  fallback?: true;
}

export interface CueContext {
  viewer: number;
  ownerOf(id: number): number | undefined;
  kindsOf(id: number): readonly string[] | undefined;
  templateOf(id: number): string | undefined;
  posOf(id: number): { x: number; y: number } | undefined;
  relation(a: number, b: number): 'allies' | 'enemies' | 'neutral';
  /** True while the FX subsystem is live: EA plays a death sound once, through the object's FX list (its Sound nugget), so the cue path stays silent for deaths. */
  fxLive?: boolean;
  /** True when nothing else plays the end of the game (the music subsystem's `MultiplayerScripts` timers): the cues say victory and defeat themselves. */
  endSounds?: boolean;
  /** The players known to be browned out, kept by the caller between ticks: `cuesFor` adds and removes them as `powerChanged` reports, and announces low power on the edge only. Absent: every report is announced. */
  brownOuts?: Set<number>;
  /** The 2050 game's structure hums (`loops.ts`): present, `cuesFor` raises `loop.start` and `loop.stop` from the events; absent (the Zero Hour game), no loop cue is ever made. */
  loops?: LoopFeed;
}

const UNIT_KINDS = ['infantry', 'vehicle', 'aircraft', 'hero', 'boat'];
const isStructure = (kinds: readonly string[] | undefined): boolean => kinds?.includes('structure') === true;
const isUnit = (kinds: readonly string[] | undefined): boolean => kinds?.some((k) => UNIT_KINDS.includes(k)) === true;

/**
 * Damage that is a blow landing (a round, a shell, a blade, a blast) and so sounds on the struck object. Damage over time (fire, poison, radiation), healing, and the
 * rules' bookkeeping damage (penalties, hacks, surrender, falling, crushing an infantryman) make no hit sound. ZH's DamageType names, camel-cased as the sim emits them.
 */
const SILENT_DAMAGE = new Set(['healing', 'poison', 'radiation', 'flame', 'water', 'deploy', 'surrender', 'hack', 'killpilot', 'penalty', 'falling', 'disarm',
  'hazardcleanup', 'toppling', 'status', 'microwave', 'killgarrisoned', 'unresistable', 'crush', 'subdualmissile', 'subdualvehicle', 'subdualbuilding', 'subdualunresistable']);

/** The class a hit sounds as when a template has no hit of its own: a building, an aircraft, a vehicle or a soldier. */
export function hitClass(kinds: readonly string[] | undefined): 'structure' | 'aircraft' | 'vehicle' | 'infantry' | null {
  if (kinds === undefined) return null;
  if (isStructure(kinds)) return 'structure';
  if (kinds.includes('aircraft')) return 'aircraft';
  if (kinds.includes('vehicle')) return 'vehicle';
  if (kinds.includes('infantry') || kinds.includes('hero')) return 'infantry';
  return null;
}

/** The cues of one tick's events, in event order. */
export function cuesFor(events: readonly SimEvent[], ctx: CueContext): AudioCue[] {
  const out: AudioCue[] = [];
  const mine = (id: number): boolean => ctx.ownerOf(id) === ctx.viewer;
  for (const e of events) {
    ctx.loops?.tracker.event(e, ctx.loops, out);
    // a munition shot down or lost to jamming (`munitions.ts`: read by shape until the sim's union carries them); the place is the sim's, else the munition's
    const munition = asMunitionEvent(e);
    if (munition !== null) {
      const at = munition.pos ?? ctx.posOf(munition.projectile);
      out.push({ name: munition.type === 'projectileIntercepted' ? 'munition.shotDown' : 'munition.jammed', ...(at ? { at } : {}), priority: 3 });
      continue;
    }
    // `hackEnded`: the target hears its systems return (the sim decides when, the client never works out a restore time). A cash hack takes its money at
    // once and ends on the same tick: nothing went down, so nothing is restored.
    const ended = asHackEnded(e);
    if (ended !== null) {
      if (ended.target === ctx.viewer && ended.category !== 'cash') {
        out.push({ name: 'hack.restored', variant: ended.category, priority: 6 });
        out.push({ name: 'eva.systemsRestored', variant: ended.category, priority: 6 });
      }
      continue;
    }
    switch (e.type) {
      case 'weaponFired': {
        const at = ctx.posOf(e.source);
        const by = ctx.templateOf(e.source);
        out.push({ name: 'fire', variant: e.weapon, ...(by === undefined ? {} : { by }), ...(at ? { at } : {}), priority: 1 });
        break;
      }
      case 'weaponDetonated': {
        // a munition's warhead went off where it landed (`munitions.ts`): the impact of its kind. Zero Hour's rockets detonate too; their catalogue names no detonation, so they stay silent
        const kind = impactKindOf(e.weapon);
        if (kind !== null) out.push({ name: 'detonation', variant: kind, at: { x: e.pos.x, y: e.pos.y }, priority: 2 });
        break;
      }
      case 'objectDied': {
        // With the FX subsystem live the death sound is the FX list's; the cue stays as a fallback for the objects whose list names none (the player drops it when an FX sound sounded there)
        const fb = ctx.fxLive === true ? { fallback: true as const } : {};
        const kinds = ctx.kindsOf(e.victim);
        const at = ctx.posOf(e.victim);
        if (isStructure(kinds)) out.push({ name: 'death.structure', variant: ctx.templateOf(e.victim) ?? '', ...(at ? { at } : {}), ...fb, priority: 2 });
        else if (isUnit(kinds)) out.push({ name: 'death.unit', variant: ctx.templateOf(e.victim) ?? '', ...(at ? { at } : {}), ...fb, priority: 2 });
        break;
      }
      case 'unitProduced':
        if (mine(e.id)) out.push({ name: 'eva.unitReady', variant: e.template, priority: 5 });
        break;
      case 'constructionCompleted':
        // the sound is the builder's own VoiceTaskComplete (the dozer says it), so the variant is the builder and `by` the building
        if (mine(e.id) && e.builder !== null) out.push({ name: 'eva.buildingComplete', variant: ctx.templateOf(e.builder) ?? '', by: ctx.templateOf(e.id) ?? '', priority: 5 });
        break;
      case 'upgradeCompleted':
        if (e.player === ctx.viewer && !isModeGrant(e.upgrade)) {
          // the announcer's "upgrade complete" stays for every upgrade (a Firewall's own line replaces it in the catalogue's lookup); a Firewall also gets its shield sting
          out.push({ name: 'eva.upgradeComplete', variant: e.upgrade, priority: 5 });
          if (isFirewallUpgrade(e.upgrade)) out.push({ name: 'hack.firewall', variant: e.upgrade, priority: 5 });
        }
        break;
      case 'hackIncoming':
        // the two players in a hack hear it, and the sim sends it to no one else (ui/events.ts); the viewer test here keeps a bystander silent if a feed ever carried it.
        // The target gets the warning sting and the announcer's line for the category; the hacker gets the launch sound and "launched". The hack's category is never
        // hidden from either; the hacker's identity is not in the cue.
        if (e.target === ctx.viewer) {
          out.push({ name: 'hack.incoming', variant: e.category, priority: 8 });
          out.push({ name: 'eva.hackIncoming', variant: e.category, priority: 8 });
        } else if (e.by === ctx.viewer) {
          out.push({ name: 'hack.launch', variant: e.category, priority: 6 });
          out.push({ name: 'eva.hackLaunched', variant: e.category, priority: 6 });
        }
        break;
      case 'blackoutStarted':
        // the Null Directive's Blackout (docs/components/blackout.md; public: every viewer gets the event). A victim hears the warning sting and the announcer's "incoming"; the launcher the
        // launch sound and "launched"; everyone else nothing. `victims` is the sim's own list of the players whose power is cut.
        if (e.victims.includes(ctx.viewer)) {
          out.push({ name: 'blackout.incoming', priority: 8 });
          out.push({ name: 'eva.blackoutIncoming', priority: 8 });
        } else if (e.by === ctx.viewer) {
          out.push({ name: 'blackout.launch', priority: 6 });
          out.push({ name: 'eva.blackoutLaunched', priority: 6 });
        }
        break;
      case 'blackoutEnded':
        // the sim says when a victim's power returns (it extends when a second Blackout lands, so the client never works out a time)
        if (e.target === ctx.viewer) {
          out.push({ name: 'blackout.restored', priority: 6 });
          out.push({ name: 'eva.blackoutRestored', priority: 6 });
        }
        break;
      case 'brownoutTierChanged':
        // Null Directive's tiered brown-out (the sim emits this only for a faction whose data gives `brownoutTiers`). Only the viewer's own grid is announced: rising to tier 2
        // (weapons slowing), rising to tier 3 (defences offline), and back to full power. Tier 1 keeps `eva.lowPower` (the `powerChanged` edge); a fall from 3 to 2 or 1 is silent.
        if (e.player === ctx.viewer) {
          if (e.tier === 3 && e.previous < 3) out.push({ name: 'eva.brownoutTier3', priority: 6 });
          else if (e.tier === 2 && e.previous < 2) out.push({ name: 'eva.brownoutTier2', priority: 5 });
          else if (e.tier === 0 && e.previous > 0) out.push({ name: 'eva.brownoutRecovered', priority: 4 });
        }
        break;
      case 'damaged': {
        // the blow sounds on what it struck: a tank clangs, a soldier thuds, a wall cracks (the projectile's own impact is the FX list's)
        const cls = e.amount > 0 && !SILENT_DAMAGE.has(e.damageType.replace(/_/g, '').toLowerCase()) ? hitClass(ctx.kindsOf(e.victim)) : null;
        if (cls !== null) {
          const at = ctx.posOf(e.victim);
          out.push({ name: 'hit', variant: ctx.templateOf(e.victim) ?? '', by: cls, ...(at ? { at } : {}), priority: 1 });
        }
        if (!mine(e.victim) || e.source === null) break;
        const so = ctx.ownerOf(e.source);
        if (so === undefined || ctx.relation(ctx.viewer, so) !== 'enemies') break;
        const at = ctx.posOf(e.victim);
        out.push({ name: isStructure(ctx.kindsOf(e.victim)) ? 'eva.baseUnderAttack' : 'eva.unitUnderAttack', ...(at ? { at } : {}), priority: 6 });
        break;
      }
      case 'powerChanged': {
        if (e.player !== ctx.viewer) break;
        // The sim reports power on every change of a plant or a consumer, browned out or not. With `brownOuts` the announcer is asked for only when the brown-out BEGINS
        // (Zero Hour's `onPowerBrownOutChange` fires on the edge); without it every report while short of power is a request (the Zero Hour game, unchanged).
        const was = ctx.brownOuts?.has(e.player) === true;
        if (ctx.brownOuts !== undefined) { if (e.brownOut) ctx.brownOuts.add(e.player); else ctx.brownOuts.delete(e.player); }
        if (e.brownOut && !was) out.push({ name: 'eva.lowPower', priority: 6 });
        break;
      }
      case 'cashReceived':
        // income paid to the viewer (a Drop Pad's crate, a Bazaar's period; also a Zero Hour crate, which has no sound of its own in the install's catalogue). Heard anywhere, not placed:
        // the floating +$N says where it came from
        if (e.player === ctx.viewer) out.push({ name: 'cash', priority: 1 });
        break;
      case 'payloadDelivered': {
        // a delivery aircraft let go of its load and is leaving: the Drop Pad's cargo drone has a fly-by for that moment (`<Template>Flyby`); other aircraft have none
        const at = ctx.posOf(e.aircraft);
        if (at !== undefined) out.push({ name: 'flyby', variant: ctx.templateOf(e.aircraft) ?? '', at, priority: 1 });
        break;
      }
      case 'specialPowerFired': {
        // PLAY the power's InitiateSound where it is launched
        const at = e.pos ?? ctx.posOf(e.source);
        out.push({ name: 'power.initiate', variant: e.power, ...(at ? { at } : {}), priority: 7 });
        break;
      }
      case 'jetPackLanded':
        // the Nomad's touchdown (the launch is the power's own `power.initiate`): the skin's `Ability_NomadJetPackLand`
        out.push({ name: 'power.land', variant: 'u2050.Ability_NomadJetPack', at: e.at, priority: 7 });
        break;
      case 'productionQueued':
        if (mine(e.producer)) out.push({ name: 'ui.queueAdd', priority: 4 });
        break;
      case 'productionCancelled':
        if (mine(e.producer)) out.push({ name: 'ui.queueCancel', priority: 4 });
        break;
      case 'constructionPlaced':
        if (mine(e.builder)) out.push({ name: 'ui.placeOk', priority: 4 });
        break;
      case 'commandRejected':
        // the viewer's own refusals: no money for it (the announcer), a place it cannot go (a short buzz)
        if (e.player !== ctx.viewer) break;
        if (e.reason === 'cannotAfford') out.push({ name: 'eva.insufficientFunds', priority: 5 });
        else if (e.reason === 'illegalLocation') out.push({ name: 'ui.placeInvalid', priority: 4 });
        break;
      // victory and defeat: with the music subsystem live, MultiplayerScripts.scb plays the music and the speech on timers after the game is decided
      // (`apps/game/src/audio/music.ts`: End_<Side> and the Eva<Side>_Victory dialog four seconds later, the cheer at five); without it (the 2050 game) the cue says it
      case 'gameOver':
        if (ctx.endSounds === true) out.push({ name: e.winners.includes(ctx.viewer) ? 'eva.victory' : 'eva.defeat', priority: 9 });
        break;
      default:
        break;
    }
  }
  return out;
}

/** Cues for the player's own orders: the unit's voice on select, move and attack (the sim has no event for these, the UI makes them). */
export const ackCue = (kind: 'select' | 'move' | 'attack', template: string, structure = false): AudioCue => ({ name: `ack.${kind}`, variant: template, ...(structure ? { structure: true as const } : {}), priority: 4 });

/** A dimmed bar button pressed (the UI refuses it; the sim never hears of it): the same short buzz as a place the sim refuses. EA plays `GUIClickDisabled` here. */
export const refusedButtonCue = (): AudioCue => ({ name: 'ui.placeInvalid', priority: 4 });

/**
 * The local player's own mode choice, heard once when the match starts (the 2050 game; `ModePickDefensive` / `ModePickAggressive`). Made from the local slot's setup mode and
 * from nothing else: a mode is hidden from opponents, so no snapshot or event about another player may ever raise it. The mode is a tick-0 grant with no `upgradeCompleted`.
 */
export const modePickCue = (mode: 'defensive' | 'aggressive'): AudioCue => ({ name: 'ui.modePick', variant: mode, priority: 4 });

/**
 * The promotion cards arriving (the 2050 game, generals P1; `UiRankUp`): the local player reached a rank with a card to buy. Raised by the cards themselves
 * (`ui/theme2050/promotionCards.ts`), which read only the local player's own rank and points, so no other player's rank can sound it.
 */
export const rankUpCue = (): AudioCue => ({ name: 'ui.rankUp', priority: 5 });

/** The cue for the local slot of a new match's setup (`SkirmishSlotSetup.mode`, case-insensitive): none when the slot has no mode, or one that is neither. */
export function ownModeCue(slot: { mode?: unknown } | undefined): AudioCue | null {
  const m = typeof slot?.mode === 'string' ? slot.mode.toLowerCase() : '';
  return m === 'defensive' || m === 'aggressive' ? modePickCue(m) : null;
}

/** Pan (-1..1) and gain (0..1) of a cue heard from `listener`: linear pan over 700 units, gain falling to a fifth at 2,400 units. */
export function spatialize(cue: Pick<AudioCue, 'at'>, listener: { x: number; y: number }): { pan: number; gain: number } {
  if (cue.at === undefined) return { pan: 0, gain: 1 };
  const dx = cue.at.x - listener.x;
  const dy = cue.at.y - listener.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  return { pan: Math.max(-1, Math.min(1, dx / 700)), gain: Math.max(0.2, 1 - d / 3000) };
}
