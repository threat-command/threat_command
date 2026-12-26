# Component: `aura`, the generalised weapon-condition aura

**Owner:** 2050 faction identity plan tasks FI-3 (Mesh) and FI-6a-3 (generalised) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/aura.ts`; config `AuraConfig` (`packages/packs/src/simComponents2050.ts`); data `tools/content/archetypes/components.json` (`aura`, `aura.jam`, `aura.stake`, `aura.faraday`) and `abilities.json` (`mesh`, `jam`, `sensorStake`, `faraday`). Tests `packages/sim/tests/combat/aura.test.ts`, `auraSides.test.ts`; scenarios `u2050/mesh/*`, `u2050/abilities/hush-jams-defence.json`, `dart-sensor-stake.json`. The Mesh itself is in `mesh.md`.

## What it does

A node with an `aura` sets one weapon bonus condition (`condition`) on the weapon objects within `radius` of it, and the game-data row of that condition changes their weapons. The sweep is one pure function of the world: on for what a joined node reaches, off for the rest.

## Config

| Field | Meaning |
|---|---|
| `condition` | The weapon bonus condition to set (`mesh`, `jammed`). Exactly one of `condition` and `status` |
| `status` | An object status to set instead (`faraday`); see "Status aura" |
| `radius` | Reach of the node, centre to centre |
| `anchor`, `anchors` | Templates the node joins through; with a `reach`, a live one of the node's owner within `reach` joins it. Neither: the node is always joined |
| `via` | Optional, on a node that has anchors (the Kite). Templates of nodes it may also join through: a live one of the owner within `reach`, itself joined through an anchor. One hop: the node it joins through is tested by its anchors alone, so a node reached through `via` is never a way in for another |
| `reach` | Join distance (needed with an anchor) |
| `side` | `own` (default): the owner's weapon objects. `enemy`: objects of players the owner is at war with |
| `affectKinds` | When present, an object must carry every listed kind (the Hush: `structure` and `canAttack`) |
| `reachFactor` | A Mesh (`condition: mesh`) aura only: a second per-player factor this node opts into, multiplying its `reach` and `radius` on top of `mesh.reach` (the Stratos reads `mesh.reach.stratos`, so Overwatch widens it alone) |


## The three users

- **Mesh** (Hub, Kite, Relay Pylon, Forward Relay): `anchor` Command Hub, `anchors` [`u2050.RelayDropAnchor`] (FI-7 A1: the 90 second eye object Relay Drop leaves at the drop point, `docs/components/drop-site.md`), `reach` 400, `radius` 250, `mesh` = +25 percent range. A node joins through a Hub or a live anchor object within 400; nothing else changed. The Stratos (Skyward's flying node) is its own anchor, so it is joined wherever it flies, and its aura alone names `reachFactor: mesh.reach.stratos` (see the config row above).
- **Hush**: no anchor, `radius` 200, `side: enemy`, `affectKinds` structure and canAttack, `jammed` = 70 percent range (a 30 percent loss). Bonuses add, so a jammed defence that also has the Mesh has 95 percent.
- **Sensor stake** (a helper object the Dart's `sensorStake` power creates at a spot): no anchor, `radius` 150, own side, `mesh`; a 20 second `lifetime`. The stake is its own node, so it gives the Mesh range only where it stands, with no Hub near.

## Status aura: the Drone Cloud's strip (FI-7 S1)

(Since 2026-11-25 the cloud, now the Nanite Cloud, no longer carries this aura: it does damage instead, `drone-cloud.md`; `aura.cloud` stays in the archetype library, used by nothing.) The Drone Cloud object (`aura.cloud`: `status: stripped`, `radius: 150`, `side: enemy`, no `affectKinds`) sets the status `stripped` on every enemy object within 150 of it, units and structures alike. `ActiveBody` reads the status: a hit on an object that has it takes at least its full damage, so armour never lowers it (a weakness above 100 percent stays). Only this aura sets it, so no Zero Hour object has it. Details: `drone-cloud.md`.

## Status aura: the Static's Faraday field (FI-6b-6)

A node with `status` in place of `condition` sets that object status on every object it reaches (any object, armed or not; `affectKinds` filters) and clears it on the rest, in the same one-sweep-per-key function (the key is `status:<name>`, so the sweep still clears it when the last node is gone). The Static carries `status: faraday`, `radius` 150, `affectKinds: [vehicle]`, own side, no anchor. The status trails an object by at most one sweep (5 ticks).

What `faraday` does:
- `World.setDisabled` (`core/world.ts`) sets no `hacked`, `emp`, `paralyzed` or `subdued` on an object that has the status. That covers every writer: `disableUntil`, a Spike, hacks and the Blackout, the Surge and EMP Strike, a Latch. `underpowered`, `scriptUnderpowered`, `held` and the rest are untouched, clearing is always allowed, and a disable that was already on when the field arrived runs to its own end (only new ones are refused). Only this aura sets the status, so no Zero Hour object has it and no Zero Hour hash moves.
- An Override (`override.ts`: the Wraith's verdict and the shared `startOverride` the Jack uses) is refused on an object inside its owner's field.
- A Tap (`tap/index.ts`, `refusal`) is refused on a structure inside its owner's field, at the order, the cursor and the contact (solar.io, 2026-11-14: "buildings inside are safe"). A Tap already placed keeps working.
- For the last two the test is `inFaradayField(world, obj)`: the status, or a joined `faraday` node of the object's owner within its `radius` of the object's place (`statusAuraCovers`). The second part is what covers structures, which do not carry the status: the Wraith's Override takes structures only, so the status on vehicles alone would never have refused it.

Proof: `packages/sim/scenarios/u2050/units/kiln/static-faraday.json` (a Null Directive Surge covers two Rams and the Static; the one inside the field keeps driving), `static-faraday-override.json`, `static-faraday-tap.json`; `tools/content/tests/staticFaraday.scenario.test.ts` removes the Static's aura and requires a named check of each to fail. Unit tests `packages/sim/tests/combat/faraday.test.ts`.

## Rules of the sweep

- One sweep per condition for all players: every node of a condition runs the same function, so the order of nodes does not matter and two sides' nodes cannot clear each other's flag.
- A node's death runs the sweep once more, so its flag clears the same tick.
- Objects are visited in id order, distances are compared squared, and the sweep draws nothing from the logic RNG (`auraSides.test.ts` pins the stream).
- No state of its own: the flags are the weapons component's (saved with it). A Zero Hour ruleset registers no `aura` factory.

## The AI

- **Hush**: capability `jammer` (an `aura` with `side: enemy`). A wave sent at a defended base (enemy defence value at least `DEFENCE_THRESHOLD`) takes one as a support line, and it rides with the wave as an escort (`doctrine/composition.ts`, `support.ts`).
- **Sensor stake**: the `sensorStake` unit rule (`doctrine/abilities.ts`). The Dart's wave is engaged, at least three own weapon units (the Dart counts) stand within 250, and none of them has the `mesh` condition: the stake is dropped at the Dart's feet. The power reloads 60 seconds from the Dart's creation.
