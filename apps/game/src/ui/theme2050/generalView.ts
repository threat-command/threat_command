// What the 2050 screens say about a player's general (docs/plans/2050-generals-build.md section 5, G2): the setup's General picks and the card under them, the load screen's line under a
// side's faction, and the HUD's label. The words for each general are the game's own strings (`general.<key>.name`, `.tagline`, `.desc`); this file only splits the description into what the
// general adds, what it gives up and how it tilts, and holds the few lines the screens add (Standard, Random, unknown). Who may see a general is modeView.ts `publicSlots`. Pure.
import type { GeneralEntry } from '@threat-command/client/content/contentSet';
import type { SkirmishSlotSetup } from '../../sim/protocol';
import { GENERAL_RANDOM, GENERAL_STANDARD } from './setupModel';

/** A general as the setup shows it: its name, its one-line tagline, and its description split into the three things a pick changes. */
export interface GeneralCard {
  key: string;
  name: string;
  tagline: string;
  /** What it adds (units, or an ability on a unit the faction already has); empty when the description says nothing. */
  adds: string;
  /** What it gives up ("The Vigil and the Longbow"); empty when it gives up nothing. */
  loses: string;
  /** How it tilts the faction: one line per sentence ("Aircraft have 15% more health and rearm a third faster"). */
  tilt: string[];
}

/** Standard's line (solar.io, 2026-12-12: Standard is a real choice). */
export const standardLine = (faction: string): string => `The full ${faction} roster, no tilt.`;
/** Random's line, for an AI slot: drawn from the faction's generals when the game starts, never Standard, and kept from you. */
export const randomGeneralLine = (names: readonly string[]): string => `One of ${listOf(names)}, drawn when the game starts. You are not told which.`;
/** The load screen's line for a general drawn at random (`generalHidden`). */
export const GENERAL_UNKNOWN = 'General unknown';

function listOf(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1] as string}`;
}

const upperFirst = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const stripStop = (t: string): string => t.trim().replace(/\.$/, '');

/**
 * A general's description split at its "Gives up …" sentence: the sentences before it are what it adds, the ones after it how it tilts. "Adds the Talon …" reads as "The Talon …" under an
 * Adds heading; a first sentence that does not start with "Adds" (Hardlight's armed pylons) is kept whole. A description with no "Gives up" sentence is all adds.
 */
export function splitGeneralDesc(desc: string): { adds: string; loses: string; tilt: string[] } {
  // a sentence ends at a full stop followed by a capital; "(by card)." and "20%" stay inside theirs
  const sentences = desc.trim().split(/(?<=\.)\s+(?=[A-Z])/).map((s) => s.trim()).filter((s) => s !== '');
  const at = sentences.findIndex((s) => /^Gives up\b/i.test(s));
  const before = at < 0 ? sentences : sentences.slice(0, at);
  const adds = before.map((s) => upperFirst(stripStop(s.replace(/^Adds\s+/i, '')))).join('. ');
  const loses = at < 0 ? '' : upperFirst(stripStop((sentences[at] as string).replace(/^Gives up\s+/i, '')));
  const tilt = at < 0 ? [] : sentences.slice(at + 1).map(stripStop);
  return { adds, loses, tilt };
}

/** Each general's card from the game's strings; a general whose strings are missing (the help still loading) shows its label and nothing else. */
export function generalCard(g: GeneralEntry, strings: (key: string) => string | undefined): GeneralCard {
  const name = strings(`general.${g.key}.name`) ?? g.label;
  const tagline = strings(`general.${g.key}.tagline`) ?? '';
  const desc = strings(`general.${g.key}.desc`) ?? '';
  return { key: g.key, name, tagline, ...splitGeneralDesc(desc) };
}

/**
 * The line a load screen card shows under a side's faction: the general's name, "Standard", or "General unknown" for one drawn at random (the slot has been through `publicSlots`). Null for a
 * slot with no general (a faction without generals: its mode stays hidden, as before).
 */
export function loadGeneralLine(slot: Pick<SkirmishSlotSetup, 'general' | 'generalHidden'>, generals: readonly GeneralEntry[], name?: (key: string) => string | undefined): string | null {
  if (slot.generalHidden === true && (slot.general === undefined || slot.general === GENERAL_RANDOM)) return GENERAL_UNKNOWN;
  if (slot.general === undefined) return null;
  if (slot.general === GENERAL_STANDARD) return 'Standard';
  return name?.(slot.general) ?? generals.find((g) => g.key === slot.general)?.label ?? slot.general;
}

/**
 * The HUD's label for the person's own general, beside the clock where a mode is named: "Skyward general", or "Standard Argent" for no general. Null when the person's slot has no general
 * (a faction without generals: the HUD names the mode instead). Reads the viewer's slot only.
 */
export function ownGeneralLabel(slots: readonly SkirmishSlotSetup[], generals: readonly GeneralEntry[], faction: string, name?: (key: string) => string | undefined, viewer = 1): string | null {
  const g = slots[viewer - 1]?.general;
  if (g === undefined) return null;
  if (g === GENERAL_STANDARD) return `Standard ${faction}`;
  return `${name?.(g) ?? generals.find((e) => e.key === g)?.label ?? g} general`;
}
