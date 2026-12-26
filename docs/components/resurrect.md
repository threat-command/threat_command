# Component: `resurrect` (`docs/components/resurrect.md`)

**Owner:** 2050 faction identity plan task FI-6c-10 (`docs/plans/fi-6c-fray.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

The Fray Nomad's second power. A press on a ground-vehicle wreck of any faction within range starts a channel. When the channel completes, the wreck is destroyed and the vehicle that died there is made in its place: owned by the Nomad's owner, at half health, with the `junk` object status and the `junk` weapon-bonus condition (80% weapon damage). A refused press starts nothing. A broken channel spends nothing and does not start the reload; the reload starts when the vehicle is made.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves |
| `range` | world units | farthest wreck, centre to centre (100) |
| `channelSeconds` | s | how long the Nomad must stand still (5) |
| `healthFraction` | 0 to 1 | the new vehicle's share of its maximum health (0.5) |
| `refuseKinds` | template kinds | kinds that are never rebuilt (`aircraft`, `hero`, `structure`) |

A wreck of a Caravan whose template unpacks into nothing (`unpack.into` null) is refused too (`canResurrectTemplate`, used by the power and by the AI pass): the wreck remembers the vehicle, not the structure it carried, so the rebuilt Caravan had nothing to unpack and sat idle.

The Nomad's Resurrect: range 100, 5 s, half health, reload 60 s (`tools/content/archetypes/abilities.json` `resurrect`). The `junk` row of the game weapon-bonus table is `damage` 80% (`defaults.json`).

## State

`target` (the wreck, 0 while no channel runs), `endTick`, `startX`, `startY`. Saved (all fields of a registered class are) and hashed only while a channel runs, so a world that never casts hashes as before. The wreck's `deadTemplate` is logic state since this slice (see `scrap.md`).

## Behaviour

1. **Verdict** (`targetVerdict`, asked by `powerTargetVerdict` for the control bar, the sim and the AI; `invalidTarget` otherwise): the Nomad is free (not contained, dead, under construction or disabled) and not channelling already; the target is a wreck with a recorded template that is a `vehicle` and none of `refuseKinds`, not hitched (`towedBy`), within `range` and visible to the Nomad's owner. A structure wreck, a hero, an aircraft, a hitched wreck and a wreck with no recorded template are refused.
2. **Press.** `initiate` records the wreck, the end tick and where the Nomad stands, and wakes the component.
3. **Each tick of the channel:** it breaks (target cleared, no effect) when the Nomad moves (position change or a move goal), is disabled, is contained or dies, or when the wreck is gone, hitched or out of range.
4. **Completion** (`endTick`): the wreck is destroyed, the template is created at its place and yaw for the Nomad's owner, its health is set to `healthFraction` of the maximum, `junk` is set, and the power's `markTriggered` emits `specialPowerFired` and starts the reload.
5. The vehicle is an ordinary object: its power upkeep follows its owner's faction (FI-6c-3, `power-upkeep.md`), so a rebuilt Null Directive machine costs Fray nothing.

## Determinism

No random draw and no scan: the one lookup is the wreck by id. Zero Hour is untouched: the factory is registered only when a template configures `resurrect` (`parts/u2050.ts`), and the `junk` status is appended to the end of `STATUS_NAMES`.

## Known limits

- **AI** (`aiplayer/doctrine/resurrect.ts`, a doctrine pass of `docs/components/ai-doctrine-passes.md`; test `aiplayer/resurrectAbilities.test.ts`): a Nomad with the power ready, not in a jet-pack flight, picks the most costly ground-vehicle wreck within 300 that is not hitched and has no armed enemy within 250. It walks to the wreck, presses once within the power's range and only when `powerTargetVerdict` accepts, and is reserved (no team order reaches it) for the channel, then goes back to its team's order. A mission lasts 450 ticks at most; a refused press backs the Nomad off 300 ticks.
- The `junk` model condition is not drawn: there is no art for it in this slice.
- `junk` is never cleared; the vehicle keeps it for life, including after a later owner change.
- A wreck the Nomad does not see (fogged) is refused, as for every object power.
