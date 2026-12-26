# Component: `power.dropSite` and Relay Drop (`docs/components/drop-site.md`)

FI-7 slice A1. Argent's level 1 card Relay Drop (`docs/plans/2050-fi7-powers.md` section 4, A1; question 1, built on the recommended answer).

## The power

A point power on the Command Hub, bought with the card `u2050.Science_RelayDrop` (it excludes Blind). Its creation list (`power.spawn`, `u2050.OCL_RelayDrop`) makes, at the target point and for the caster's owner:

| What | Count | Note |
|---|---|---|
| `u2050.RelayPylon` | 1 | at the point exactly |
| `u2050.Kite` | 2 | spread 30 to 70 around the point |
| `u2050.RelayDropAnchor` | 1 | an eye object (no model, untargetable, no collision) with a 90 second `lifetime` |

Reload 120 s (placeholder; G retunes it).

## Why the pylon is a Mesh node for 90 seconds

The Mesh's `aura` (Hub, Kite, Relay Pylon, Forward Relay) joins a node while a live object of an anchor template of the same owner stands within `reach` (400) of it (`docs/components/aura.md`). The Mesh aura lists two anchor templates: `u2050.CommandHub` and `u2050.RelayDropAnchor`. The anchor stands at the drop point for 90 seconds, so the dropped pylon and Kites join for 90 seconds, however far from the Hub, and the units within 250 of them have the Mesh range. When the anchor lapses the nodes fall back to the ordinary rule: a pylon more than 400 from a Hub joins nothing. The reach rule for everything the player builds is unchanged. No sim code was needed for the anchor: it is the `anchors` list that `aura` already had, and an object with a `lifetime`.

(Deviation from the plan, which says "an anchor flag with a lifetime" on the aura: the lifetime lives on the anchor object, so no aura state or save field is added and Zero Hour is untouched.)

## `power.dropSite` (the target condition)

A 2050 component, `{ specialPower, template }`, in the Hub's `specialPowerUpdate` slot beside the power. It makes nothing. Its `targetVerdict` (asked by `powerTargetVerdict` for the control bar, the sim and the AI alike) is:

- `invalidTarget` when the Hub is dead, finished-not, disabled, the template is unknown, the target is an object, or the point is missing or not two finite numbers (read before any lookup);
- `illegalLocation` when `isLegalToBuild(template, point, ['terrain', 'noOverlap'])` is not `ok` (the pylon would not fit: a structure, a cliff, water). The build radius and the shroud are not asked, since the power lands anywhere.

`power.spawn` keeps `adjustPositionToPassable` false, so the pylon lands on the checked point. A refused press starts nothing and spends nothing. No state, nothing saved or hashed.

## The AI

`aiplayer/doctrine/relayDrop.ts`, the pass `relayDrop`: an own wave of at least 3 armed units within 250 of each other, none with the Mesh range, one of them engaged, gets the drop at the legal spot nearest the wave's middle (the middle, then eight directions out to 180, nearest ring first). One press per 20 s. A wave inside the Mesh, a pair, an idle group and a side without the card get nothing. Test: `packages/sim/tests/aiplayer/relayDropAbilities.test.ts`.

## Tests

- `packages/sim/tests/u2050/relayDrop.test.ts`: the verdict (open ground, on the Hub, on an enemy structure, object and non-finite targets), the objects a press makes and the 90 second lapse, a refused press making nothing.
- `tools/content/tests/fi7-a1.scenario.test.ts` with `packages/sim/scenarios/u2050/powers/argent/relay-drop.json`: a Longbow 1000 from the Hub fires from where it stands after the drop (`Mesh range at the front`) and has to drive after 90 seconds (`range lost at 90 s`); it fails with the Mesh's `anchors` row removed and with an anchor that never lapses; a checkpoint inside the 90 seconds, at the lapse and after it restores.
