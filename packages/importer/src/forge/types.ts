// The Generals Forge bridge API (Milestone 7, plan section 10.1; docs/formats/forge-bridge.md). FROZEN by phase 0: WP-C implements
// `map.ts`, `references.ts` and `export.ts` against exactly these types, the game panel (WP-B) uses `ReferenceIndex` and
// `referenceIndexFromRuleset`, and the Forge branch (WP-C, other repo) consumes them through the vendored bundle. A change goes
// through the orchestrator. Zero Hour knowledge (Forge attribute names, INI keys, contexts) stays in this directory (principle 2);
// the overlay it produces speaks engine paths only.
//
// Pure types: browser- and Node-safe, no `fs`.

import type { OverlayV1 } from '@threat-command/packs';

/**
 * One row of Forge's `profile_changes` joined to `unit_attributes` and `units` (docs/formats/forge-bridge.md "Input"): the changed value as
 * Forge stores it. Values are INI units, which are the ruleset's units (decision M2-D2), as text.
 */
export interface ForgeChange {
  /** Forge `units.object_name`, without a namespace: `AmericaTankCrusader`. */
  objectName: string;
  /** Forge's attribute name (one of its `EDITABLE_ATTRIBUTES`): `buildCost`, `primaryDamage`, `speed` ... */
  attribute: string;
  /** The INI key the attribute came from (`PrimaryDamage`, `AutoReloadWhenIdle` ...). */
  iniKey: string;
  /** Forge's `source_context`: `object`, `body:<class>:<tag>`, `behavior:<class>:<tag>`, `locomotor:<name>:<SET_cond>`, `weapon:<name>:<SLOT>:Conditions=<expr>` (`Conditions=None` for none). */
  context: string;
  /** The profile's new value (`profile_changes.value`). */
  value: string;
  /** The value in the base data (`unit_attributes.default_value`), or null when Forge has none. */
  defaultValue: string | null;
}

export interface ForgeProfileInput {
  /** Forge's profile id. */
  id: string;
  /** The profile's name; the overlay's `label`, slugged for its `id`. */
  name: string;
  description?: string | null;
  changes: readonly ForgeChange[];
  /**
   * OPTIONAL (added by WP-C, additive): attributes the unit's INI does not set, i.e. Forge has NO `unit_attributes` row for them.
   * The game then derives them from the attribute they depend on (`ShroudClearingRange` from `VisionRange`, `SpeedDamaged` from `Speed`,
   * `TurnRateDamaged` from `TurnRate`, `AccelerationDamaged` from `Acceleration`), so Forge's `.big` export, which writes only the
   * edited key, moves them too. The bridge reproduces that: an edit of the base attribute with the dependent listed here and not
   * edited itself also sets the dependent to the same value. Absent or empty: no derived field follows.
   */
  unset?: readonly { objectName: string; attribute: string }[];
  /** ISO 8601 time string for `source.exportedAt`. The bridge reads no clock, so the same input gives the same bytes. */
  exportedAt: string;
}

/**
 * One place that references a weapon, armour or locomotor.
 * `weaponSet`: `object` (ruleset id) has the entry in its weapon set `key` (`""` for none) at `slot`.
 * `armorSet`: `object` has it in its armour set `key`. `locomotorSet`: `object` has it in its locomotor set named `key` (`normal` ...).
 * `other`: any use that is not a set slot of an object (a projectile, an object creation list that fires a weapon, a death or crash
 * weapon ...): `from` is `<kind>:<id>` of the referencing entry and `field` its field. Any `other` use forces a clone (decision M7-D6).
 */
export type RefUse =
  | { via: 'weaponSet' | 'armorSet' | 'locomotorSet'; object: string; key: string; slot?: string }
  | { via: 'other'; from: string; field: string };

/** Who uses each shared definition, by ruleset id (`zh.CrusaderTankGun`). Lists are sorted by (`via`, `object`/`from`, `key`, `slot`/`field`). */
export interface ReferenceIndex {
  schema: 'gen.ref-index/0';
  weapons: Record<string, RefUse[]>;
  armors: Record<string, RefUse[]>;
  locomotors: Record<string, RefUse[]>;
}

/** What `forgeProfileToOverlay` did, for Forge's export dialog. Nothing is dropped silently. */
export interface ForgeExportReport {
  /** Changes that became patches. */
  mapped: number;
  /** Weapon and locomotor ids patched in place because every user changed identically and nothing else references them. */
  shared: string[];
  /** Clone ids written (`ov.<Name>_MOD_<Object>`). */
  cloned: string[];
  /** Changes with no engine field yet, or that could not be placed, with the reason. */
  skipped: { objectName: string; attribute: string; reason: string }[];
}

export interface ForgeExportResult {
  overlay: OverlayV1;
  report: ForgeExportReport;
}
