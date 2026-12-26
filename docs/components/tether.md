# Component: `tether` (`docs/components/tether.md`)

**Owner:** 2050 faction identity plan task FI-6b-3 (`docs/plans/2050-faction-identity.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

A link from a source object to an enemy target for a while. The Kiln **Breaker's harpoon** uses mode `pin`; the **Vesper's Yank** (6b-4) uses mode `pull`, and the Fray Snare Post (6c-11) reuses the
ledger with no power at all (`auto`, below). Each of the first two is a special power (`power.ability` plus a `SpecialPowerUpdate`) with an object target; its reload starts only on an accepted press.

| Link mode | Target | Effect |
|---|---|---|
| `pin` | a ground object (a vehicle, a landed helicopter) | every locomotor is pinned (top speed 0): it cannot move, and its weapons are untouched (it is not `held`, so it still fires) |
| `dragDown` | a helicopter (an `ai.jet` that needs no runway) in the air | held down: the jet controller drops every order (`holdDown`), and `landAt(spot, force)` brings it down at the nearest legal spot within 60. When the link ends it takes off again if this link landed it |
| `pull` | an infantry unit | moved toward the source at `pullSpeed` a second, no faster than it is far, until it stands against the source or the next point is one it cannot stand on (`legalSpot`); capped like a pin meanwhile and its orders are cleared each tick |

A `pin` power picks `dragDown` for a target in the air. An aircraft that needs a runway (a Shade, a Comet) is refused.

The link breaks at the first of: the source is dead, disabled, contained or no longer an enemy of the target; the target is dead or contained; the target is more than `leash` from the source (squared
compare); the end tick. Its effect ends with it: the pin goes, the hold goes.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves |
| `mode` | `pin` or `pull` | what a press links (see above) |
| `range` | world units | farthest target, centre to centre (175 for the harpoon) |
| `seconds` | s | how long the link lasts (8) |
| `leash` | world units | the link breaks when source and target are farther apart than this (250); at least `range` |
| `pullSpeed` | units a second | the pull's speed (300); unused by `pin` |
| `anyKinds` | kinds | the target carries at least one (`vehicle`); empty: any |
| `excludeKinds` | kinds | the target carries none (`hero` for the Yank) |
| `auto` | ticks | optional. A scan period: with it, `specialPower` is `null` and the object itself links (see below). Absent for a power |
| `reloadSeconds` | s | optional, with `auto`: how long after a link it may link again |

The Yank (FI-6b-4): mode `pull`, range 250, up to 4 s, leash 350, pull speed 300, targets `infantry` that are not `hero`, reload 20 s (`tools/content/archetypes/abilities.json` `yank`). Proof `vesper-yank.json` and `packages/sim/tests/combat/vesper.test.ts`.

The harpoon: range 175, 8 s, leash 250, reload 25 s (`tools/content/archetypes/abilities.json` `harpoon`). A new Breaker starts the reload, so its first harpoon is ready 25 s after it appears, as for
every other ability.

The Snare Post (FI-6c-11, a structure): `auto` 15, mode `pin`, range 120, 5 s, leash 150, `reloadSeconds` 15, `anyKinds` `vehicle` (`abilities.json` `snarePin`), with the stealth of `stealthAlways`. Every 15 ticks, once finished, not disabled and past
its reload, `update` takes the visible enemy object of the kinds within 120 that passes the same verdict, is not in the air (a post cannot drag a helicopter down), and is nearest (squared distance, lower id on a tie), links it as a `pin`
and starts the reload. It deals no damage; a pinned vehicle can still fire. Proof `snare-post.json`, run with a named-check mutation by `tools/content/tests/snarePost.scenario.test.ts`.

## State

Held by the combat runtime (`runtime.tethers`, `combat/tether.ts`), saved with it: per link `source`, `target`, `mode`, `until`, `leash`, `grounded` (this link landed the helicopter) and `pull` (units a
tick). `writeHash` writes the count and the links in order, and nothing while there are none, so a world that never tethers hashes as before. Two more pieces of state sit with their owners and are
saved with them: an `auto` tether's `readyAt` (the tick its reload ends, hashed only for an `auto` tether that has linked); the locomotor's pin (bit 64 of its override byte, hashed while set) and the jet controller's `fieldHold` (bit 4 of the field-landing byte, written only while set or while a field landing is on).

## Behaviour

1. **Verdict** (`targetVerdict`, asked by `powerTargetVerdict` for the control bar, the sim and the AI; `invalidTarget` otherwise): the caster is free (not contained, dead, under construction or
   disabled); the target is a finished, alive, enemy (not neutral) object, outside any container, with one of `anyKinds` and none of `excludeKinds`, within `range`, visible to the caster's owner, not
   already tethered; a target in the air is a helicopter with a legal landing spot within 60 (or already down).
2. **Press.** `startTether` records the link and applies its first tick; the power's `markTriggered` starts the reload. A refused press starts nothing.
3. **Each tick** (the combat step, scheduler step 6, links in the order they were made): the break tests above, then the effect. A `dragDown` retries `landAt` each tick while the helicopter is
   taking off or lifting and cannot land yet.
4. **The caster dies:** its component ends every link it holds in the same tick (`onDie`).

## Determinism

No random draw. Links keep their order of making; every scan runs in the world's ascending id order; distances are compared squared (the one square root is the length of a pull step). Zero Hour is
untouched: the factory is registered only when a template configures `tether`, the ledger is empty and writes nothing, `landAt`'s `force` and `holdDown` are reached only from the tether, and
`canFieldLand` is unchanged for every caller that does not pass `force`.

## Known limits

- The pin is its own flag on the locomotor (`pinSpeed`), apart from the wreck tow's speed cap, so a towing Tinker stays pinned while the tow re-applies its cap every tick, and is still slowed by the tow when the link ends.
- The Fray AI places two Snare Posts on the front of its base after escalation 4, next to the Flak Nest (`build-orders/fray.json`, `defense` list, FI-6c-AI B); the post itself pins on its own.
- The AI presses the harpoon (`doctrine/harpoon.ts`): the most costly perceived enemy aircraft the verdict takes, else a ground vehicle that is moving and costs 400 or more, or costs 1000 or more.
- The AI presses the Yank (`doctrine/vesper.ts`): the most costly perceived enemy infantry unit worth 150 or more that stands beyond the caster's weapon range, when another armed own unit stands within 200 of the caster.

## Proof

`packages/sim/scenarios/u2050/units/kiln/breaker-pin.json` and `breaker-drag-down.json`, run with named-check mutations by `tools/content/tests/breakerHarpoon.scenario.test.ts`; unit tests in
`packages/sim/tests/combat/tether.test.ts`. The Snare Post: `packages/sim/scenarios/u2050/units/fray/snare-post.json`.
