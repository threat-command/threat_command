# Component: `eatWreck` (`docs/components/eat-wreck.md`)

**Owner:** Fray pass, item 2 (the Magpie as brawler) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

The Fray Magpie's power. Ordered onto a wreck, the Magpie drives up to it, works for `workSeconds`, and then the wreck is gone and the Magpie regains `healthFraction` of its FULL health (capped at full). The scrap that was left in the wreck is lost, not banked: a wreck is either scrap for the Tinker or health for the Magpie.

Any wreck a Tinker could strip counts: it still holds scrap, it is standing, it is visible to the Magpie's owner and it is not on a tow hitch (`usableWreck`). A Magpie at full health is refused (`invalidTarget`, the same verdict the button and the AI read). There is no range in the verdict: the order itself drives the Magpie to a point `reach` from the wreck's edge (the Tinker's stand point).

Another order, a move off the spot, a disable, the Magpie's death, a tow hitch on the wreck or the wreck going cancels it: the wreck stays, nothing is healed and the reload does not start. The walk is given up after 25 seconds. The reload starts when the wreck is eaten.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves |
| `reach` | world units | how close to the wreck's edge it works (22, as the Tinker) |
| `workSeconds` | s | how long it works at the wreck (3) |
| `healthFraction` | 0 to 1 | the share of full health regained (0.5) |

The Magpie's Eat Wreck: reach 22, 3 s, half of full health (200 of 400), reload 5 s (`tools/content/archetypes/abilities.json` `eatWreck`). The button is a target-cursor button (`needTargetNeutralObject`) like Resurrect; it wears the Tow wreck render (no new art).

## State

The wreck being eaten, the end tick (or -1 while it drives up), the spot it works at, the give-up tick and the approach point. Saved and hashed only while an order runs.

## The computer

`packages/sim/src/aiplayer/doctrine/eatWreck.ts`: a Magpie under 60% of its health presses on the nearest usable wreck within 150, unless it is shooting at something that can shoot back and is above 25% of its health. The Magpie is reserved (no team order reaches it) until the work ends.
