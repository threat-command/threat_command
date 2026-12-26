# `launchPassenger`

The Fray Razor's Launch (plan `docs/plans/fi-6c-fray.md` slice 6c-9). Code: `packages/sim/src/launch/index.ts`. Registered only for 2050 content that configures it (`parts/u2050.ts`).

The Razor carries one Tick. The transport is an ordinary `container.transport` with `containMax` 4 (the Tick's own four slots, so one Tick fits) and `allowInsideKindOf: ["latcher"]`, the kind the Tick's latch ability gives it. A Tick ordered onto its Razor (the `enter` command, as for any own transport) rides inside. No rider swap: the Razor keeps its bike gun.

## Config

| Field | Meaning |
|---|---|
| `specialPower` | the power Launch (`u2050.Ability_RazorLaunch`, token `razorLaunch`, no reload) |

The Launch button takes a point (`needTargetPos`).

## Verdict

`targetVerdict` is `invalidTarget` unless the Razor carries a Tick that has a jet pack and a latch and `JetPack.canLaunch(point)` holds: the point is within the Tick's `maxRange` (250) and on the map, and a free spot is found near it. With no passenger, or a point the Tick cannot reach, the order is refused and the power is not spent. The control bar, the order and the AI share this verdict.

## Launch

`initiate` takes the Tick out of the Razor at the Razor's place (`ContainSlot.remove`), starts the Tick's jet pack at the point (`JetPack.initiate`, the Tick's own flight: lift, cruise at 400 a second, descent; `docs/components/jet-pack.md`), arms the Tick's latch (`LatchBody.armLanding`), and marks the Razor's power triggered. The Razor's power has no reload, so a Razor can throw its next Tick as soon as one is inside again.

## Landing

Touchdown is decided by the Tick's latch, not by this component: it clamps onto the nearest enemy ground vehicle within `landRange` (25) of the Tick, or lands free. See `docs/components/latch.md`, Landing.

## State

None of its own. The Tick's flight is in the jet pack's hash and its landing in the latch's (`thrown`). The component's `writeHash` is empty.

## Interactions

- Slots: `obj.slots.contain` (the transport), `obj.slots.specialPowerUpdate`; `world.powers.slotsOf(obj)` for the Razor's power slot.
- Content: `tools/content/archetypes/abilities.json` `launch` (token `razorLaunch`, button `Launch`), the Razor's `transport` entry in `assignments.json` (`slots` 4, `inside` `latcher`), and the Tick's `latch` ability (kind `latcher`, the buttonless jet pack carrying `maxRange` 250).
- The Razor's kind now includes `transport`: the transport AI and the hijack check see it. Its container refuses everything but a Tick, so an infantry order to it is refused, not loaded.

## AI

The Fray AI's Razor is a doctrine pass (`packages/sim/src/aiplayer/doctrine/razor.ts`, FI-6c-AI R2; `doctrine/mechanics.ts` rows `razorLaunch` and `launchPassenger`, both `existing`).

- **Load:** a Razor with no Tick aboard orders the nearest free Tick of its own team within 300 to enter it. The Tick takes no team order while it is on the way. The load ends when the Tick is aboard, when either has died, after 600 ticks, or when the sim refuses the order (the Tick then waits 150 ticks).
- **Launch:** a loaded Razor with its Launch ready throws the Tick at the most costly enemy ground vehicle within 250 that is worth at least 500, that is not an aircraft or a boat, not inside anything, not under construction and not already disabled (a vehicle held by a latch is disabled). The point must pass the Launch's own verdict. Ties go to the lower id.
- **Why the landing check is not the latch's own refusal:** `LatchBody.refusal` refuses a Tick that is inside something, and the Tick is inside the Razor, so the AI cannot ask it through `enterVerdict`. The AI checks the vehicle the way that refusal checks it instead. A vehicle in a Faraday field is not excluded, so a throw at one lands the Tick free, as it would at any vehicle the latch refuses.

Proof of the AI rule: `packages/sim/tests/aiplayer/razorAbilities.test.ts` (fixed layouts and a mid-load checkpoint).

## Proof

`packages/sim/scenarios/u2050/units/fray/razor-launch.json`, run by `tools/content/tests/razorLaunch.scenario.test.ts`. Its three parts: a Launch with no Tick inside is refused (one `commandRejected`); a Tick thrown 200 at a Ram latches on landing (the Ram is disabled by tick 200); a Tick thrown to empty ground lands free, with a Ram 70 beyond it not latched. Each mutation (the component removed, `landRange` 0, `landRange` 100) fails a named check, and checkpoints in the flight (135) and in the hold (170) restore to the same hashes.

## Not covered

- The Razor's rider swap (the rider's own weapon replacing the bike gun, `fray.json` concept): not in 6c-9.
- The button's icon is a render of the Razor flinging a Tick at a tank (`fray/ability-launch` in `tools/skin-art/ability-renders.json`).
