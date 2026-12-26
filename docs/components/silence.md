# Component: `silence` (`docs/components/silence.md`)

The Argent Hush's pulse: pressed, it silences every enemy object within 200 of the Hush for 5 seconds. Code: `packages/sim/src/combat/silence.ts`. Owner: the 2050 Argent unit pass.
**Status:** ported (2050 content only; no Zero Hour module) · **Phase:** normal

## What it does

A silenced object cannot start one of its unit abilities, and every aura or field it is the source of gives nothing. Running abilities finish. Weapons, movement, production, stealth, point defence and the player's own powers from a building's bar are not touched.

## Configuration (2050 content)

The `silence` component's default in `tools/content/archetypes/components.json` has `specialPower` `null`, `radius` 200 and `seconds` 5. The Hush gets its values from the `hushPulse` ability archetype (`tools/content/archetypes/abilities.json`), which binds `specialPower` to its own power with `$power` (`u2050.Ability_HushPulse` once built) and sets `radius` and `seconds` there.

| Field | Unit | Value for the Hush | Meaning |
|---|---|---|---|
| `specialPower` | power id | `u2050.Ability_HushPulse` | the power the component serves (no target) |
| `radius` | world units | 200 | reach from the Hush, 2D |
| `seconds` | seconds | 5 | duration; 150 ticks at 30 ticks a second |

The power's reload is 60 s (`specialPowers`, `reloadMs` 60000).

## State

- Component: none. `SilenceBody` holds only its config; `writeHash` writes nothing.
- Ledger (`SilenceLedger`, held on the combat runtime): one mark per silenced object, `{ target: ObjectId, until: tick }`, in the order they were made. `writeHash` writes the mark count, then `target` and `until` (`u32` each), and writes nothing while the ledger is empty. Saved with the runtime (`persistClasses`).

## Behaviour

- **R1 (press).** The caster must be contained by nothing, alive, and finished (not under construction). A refused press starts nothing and does not start the reload.
- **R2 (reach).** The silence reaches every object whose owner is an enemy of the caster's owner, not dead, whose squared 2D distance from the caster is at most `radius` squared. Own, allied and neutral objects are never reached.
- **R3 (duration).** `until = press tick + round(seconds × 30)`. The object is silenced from the press tick and is free again on tick `until`: 1810 pressed gives silenced on 1810 to 1959 and free on 1960.
- **R4 (what it stops, immediately).** `buttonStatus` (commands/availability.ts) refuses a unit-ability start (a `specialPower` of an `Ability_` power) with `sourceDisabled`. A silenced aura source projects nothing: the aura sweep, `auraCovers` and `statusAuraCovers` skip it. A silenced Herald's field is off: the shelter is rescanned at once.
- **R5 (what it stops, at its next look).** These components read the silenced status when they next run, so they stop or resume within the stated lag:
  - a Kiln defence's scorch (`scorchField`) stops at its next weapon wake (up to one fire period) and resumes within 15 ticks of the silence ending;
  - a heal field (`autoHeal` with a radius, or over the whole player) gives nothing and looks again after one heal period;
  - a Sentinel's lattice neither shares nor takes a share from a silenced Sentinel (read on each hit: at once).
- **R6 (what it does not stop).** Abilities already running finish. Weapons, movement, production, stealth, point defence, the `Power_` player powers (the Guard order is not an `Ability_` power and stays active), and a self-only heal (`autoHeal` with radius 0: it heals only the unit that carries it, so it is not a field).
- **R7 (ending).** The combat step (scheduler step 6) clears `silenced` on the tick `until` and sweeps the auras and rescans the Herald fields at once. A mark whose target is gone or dead is dropped.
- **R8 (re-press).** A silence on an object already silenced keeps the later end. No random draw.

## The lists

Silenced (an aura or field the pulse stops):
- Aura nodes (10): Mesh on Command Hub, Mesh on Forward Relay, Kite, Relay Pylon, Stratos, Sensor Stake (Argent); the Hush jam (Argent); Blind range and sight helpers; Kiln's Static Faraday field.
- Null Directive: the Herald's field (`heraldField`) and the Sentinel's Lattice (`lattice`).
- Kiln: the Rotary Turret's and Blockhouse's scorch (`scorchField`).
- Heal fields (`autoHeal` with radius 120 or 200): Mender and Forward Relay (Argent), Forge Crawler, War Rig, Drone Tower.
- Mesh reload bonus (`meshReload`, the Shrike's reload in the Mesh): stops through the Mesh aura, since the reload counts only while the Mesh's condition is set.
- Unit abilities: every `Ability_*` power a unit or building hosts.

Left out, on purpose:
- Shields that absorb damage: `coverShield` (Phalanx), `domeShield` (Canopy). A shield takes hits; it does not project a field.
- `hackInternet`: a player power, not a unit ability.
- Self-only heal (`autoHeal` with radius 0: Hail, Magpie, Rattler).
- Weapon actions, the player's `Power_` powers.

## Interactions

- Slots: the Hush's own `power.ability` (the pulse button) and this component, both from the Hush's bar.
- Status bit: `silenced` (`STATUS_NAMES`, 2050 append-only). Set and cleared only by the ledger.
- Aura sweep: `combat/aura.ts`, `sweepAllAuras` on a silence's start and end.
- Herald shelter: `upkeep/heraldField.ts`, `rescanHeraldFields` skips a silenced Herald. `upkeepOf(o).isSheltered` reads the flag.
- Command gating: `commands/availability.ts` (`SILENCED_ACTIONS`, `startsUnitAbility`).
- AI: `aiplayer/doctrine/hush.ts` presses when the enemy unit-ability holders and aura sources within 200 are worth 400 credits or more (`SILENCE_VALUE`, not measured in play). `aiplayer/doctrine/hushForward.ts` is what puts the Hush in reach: it holds every own Hush against team orders and stands it level with the front of the army's main body, 140 short of the enemy ability holders the army is fighting (the body's middle when there are none worth a pulse), or at the base edge when the enemy's guns there are worth more than twice the body. Why it is needed (measured on `d7ae29e71`, five whole matches, map S): before the pass the computer's Hush stood within 200 of a silenceable enemy in 32 of 4,093 samples (nearest 11 to 1,274 away) and pressed 3 times in 10 Hushes; the plans put it in a team that waits for two Vigils, or sends it alone to the map's attack point. After it: 792 of 5,352 samples, 15 pulses of 14 Hushes, each worth 400 to 3,550 credits of enemy ability holders and aura sources.
- Scenario fields: `silenced` and `faraday` on `object` checks (`packages/sim/src/scenario/run.ts`).
- What the player sees (client, view data only, outside the hash):
  - Snapshot v12 `silence` byte per object: 0, or the whole seconds left rounded up (`silenceSecondsLeft`, from `SilenceLedger.untilByTarget`). Sent to every viewer that sees the object.
  - Silence mark: a muted speaker on a dark disc with Argent's rim (#6fd3ec) over each silenced object, its owner's view and the pulser's alike (`render/units.ts` `syncSilenceMark`, rule `packages/client/src/ui/silenceModel.ts`). Same size and place as the hidden cue; one step above it when a unit wears both.
  - Pulse ring: on the Hush where the viewer sees it, swept out to the real reach read from the ruleset (`render/pulseRules.ts`, `render/effects.ts` `pulse`). The `specialPowerFired` event is unchanged (no point).
  - Greyed ability: the tooltip and the refusal read "Silenced: 4 s left" (`simHost.ts` `silencedWhy`).
  - Sound: borrows `Ability_SplicerDisableBuilding` (the pack's "shutdown") through `REUSED_INITIATE` in `packages/client/src/audio/realCatalog.ts`.

## Tests

| Test | Pins | Fails when |
|---|---|---|
| `packages/sim/tests/combat/silence.test.ts` | R2 (own and allied units not reached), R3 (150 ticks; a second pulse renews, does not stack), R4 (Flashover `sourceDisabled`, Guard active), R6 (weapons still fire), save mid-silence, the Null Directive Herald's field off for exactly the silence | the radius, the duration, the gate, the Herald rescan or the ledger's save is broken |
| `packages/sim/scenarios/u2050/argent/hush-pulse.json` | the pulse on real rules: checks at 1805, 1812, 1959, 1960 | `tools/content/tests/hushPulse.scenario.test.ts` breaks each named check (radius 100 and 250, 3 s and 6 s, no component) |
| `packages/sim/tests/aiplayer/hushAbilities.test.ts` | the AI presses with an enemy Static and Vesper in reach, and not for a Sabre alone | the doctrine's reach or its value gate changes |
| `packages/sim/tests/aiplayer/hushForward.test.ts` | a Hush at home with an army 900 out walks to it, stays level with its front and presses on the enemy Static and Vesper the army meets; stays home with no army out; is held at the base edge when outgunned; does not run ahead to holders the army is not fighting | the Hush goes back to a team's order, leads the army, or the pass stops holding it |

| `packages/sim/tests/snapshot/silenceByte.test.ts` | the v12 byte for owner, pulser and omniscient views, its countdown against the status, and no effect on the world hash | the byte, its rounding or its viewers change |
| `apps/game/tests/hushPulseLook.test.ts` | the ring's centre and 200 reach from the committed rules, the mark on silenced objects only, the pose field, the reason words, the borrowed sound | the client stops drawing or wording the silence |

Not tested: the scorch, lattice and heal gates have no test of their own yet.

## Not covered

- Art: the button reuses the Vigil's projector icon (`argent/ability-projector`); the mark and the ring are drawn in code. Wanted: a Hush pulse icon, a pulse particle effect, a sound of its own.
- `SILENCE_VALUE` (400) is a design guess. Single enemy holders cost 650 to 935 at build cost, so in practice any one holder in reach triggers a press.
- A silence that lands on a unit mid-ability does not cut that ability short (R6 by design).
