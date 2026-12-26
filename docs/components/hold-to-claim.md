# Component: `holdToClaim` (`docs/components/hold-to-claim.md`)

**Owner:** 2050 faction identity plan task FI-6b-2 (`docs/plans/2050-faction-identity.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What it does

The Kiln Levy's capture. The Levy is ordered at a neutral, finished structure with the button "Claim building" (the special power `u2050.Ability_LevyCapture`, power kind `holdToClaim`). It goes inside
when the structure takes a garrison, or to a point just off its edge, and stays. A claim fills while own Levies stand still there and no enemy infantry is near; when it is full the structure is
Kiln's for good. It replaces the Levy's old capture (`infantryCaptureBuilding`: walk up, 6 s of preparation, the building changes hands); Warden, Partisan and Stalker keep that one.

The **Claim Crews** upgrade (Drill Yard, `u2050.Upgrade_ClaimCrews`) doubles the speed of every claim of its owner, so the armed structures take 5 s with it.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves |
| `seconds` | s | the claim finishes after this much progress (30), unless the structure says its own: the `objective` component's `claimSeconds` (10 on the cannon and the drone tower) replaces it when the claim opens |
| `standRange` | world units | how close to the structure's edge a claimer must stand (30); the Levy is sent to a point `standRange / 3` off the edge |
| `contestRange` | world units | enemy infantry within this of the edge pauses the claim (120) |
| `scanTicks` | ticks | the beat: a look every `scanTicks` ticks, each adding (or taking) this much progress (15) |
| `crewsUpgrade`, `crewsFactor` | upgrade id, factor | with the upgrade, a gain is `crewsFactor` times as much (2); read at each beat |
| `excludeKinds` | kinds | never claimable: `defensiveWall`, `fsSuperweapon` |

"Edge" is the bounding circle of the structure (as the Tap measures it), so a long building is claimed from a little farther than its flat side.

## State

The claims service is the `ClaimBoard` on the combat runtime (`runtime.claims`, `combat/claims.ts`), saved with it. One record per structure being claimed: the structure, the claiming player, the Levy
that was sent and the point it was sent to, the progress in ticks, the goal, the beat, the ranges, the upgrade, and whether a claimer has arrived. `writeHash` writes the count and the records in
ascending structure id, and nothing while the board is empty, so a world that never claims hashes as before. The component holds no state.

## Behaviour

1. **Verdict** (`invalidTarget` otherwise; the control bar, the sim and the AI share it through `powerTargetVerdict`): the Levy is alive, free and finished; the target is a finished structure that is
   visible to the Levy's owner, without an excluded kind (and never a `prop`, `wreck` or `supplySource`, nor a structure of kind `immuneToCapture`: a 2050 town building is taken only by entering it), and **neutral to the owner by its base owner** (the owner it has when nobody is inside: a garrison makes it the first occupant's meanwhile), or an **enemy's `capturable` structure** (an objective another player holds; no other enemy structure);
   and no other player has a claim on it. One claim per structure: an own second Levy may press too and is sent there without a second record; another player's press is refused.
2. **The press** opens the record (progress 0, the goal the structure's `claimSeconds` if its `objective` component has one, else `seconds`: 10 s on the cannon and the drone tower, 30 s elsewhere; merge-owner ruling of 2026-12-12 in `docs/plans/2050-objectives-build.md`) and starts the power's 6 s reload. The Levy is sent: into the garrison (`ai.enter`) when the structure's garrison takes it, else to a point `standRange / 3`
   off the edge on the Levy's side (`ai.moveTo`); one already beside the structure is stopped only if it is moving. While a claim is open the garrison takes its claimer in though the structure is
   neutral to it (`GarrisonControls`/`claimerOf`; no other rider is admitted).
3. **The beat.** The board looks at each claim on every tick that is a multiple of `scanTicks` (a function of the tick alone, so a save cannot move it). A claim is looked at in the same tick it is opened, so a
   Levy beside the structure at the press gains its first 15 ticks at once and the claim finishes 885 ticks later (a press at a tick that is not a multiple of 15 finishes `seconds` less one beat later).
   - **Present** = an own Levy (any Levy with the component, not only the one sent) inside the structure, or within `standRange` of its edge and not moving.
   - **Contested** = enemy infantry inside, or within `contestRange` of the edge (inside a transport elsewhere does not count), or a claimer of another player who is not an ally standing there.
   - Present and not contested: progress `+= scanTicks` (`× crewsFactor` with the upgrade). Present and contested: unchanged. Nobody present: `-= scanTicks`.
   - The claim is **closed** (no change of owner) when: the structure is gone or its base owner is no longer neutral to the claimer (or, for a `capturable` structure, an enemy of it); or a claimer has been there and the progress is back to 0; or no claimer has
     been there yet and the Levy that was sent is dead, inside something else, or no longer going there (it was given another order), and no other own claimer is walking to the structure. If one is (Levies sent together), the claim passes to it. The same hand-over applies when a claim that was reached drains to 0 while another claimer is still walking there.
4. **At the goal** the structure changes hands (`World.changeOwner`, reason `capture`), foreign occupants are put out, production is cancelled, the garrison's remembered owner is set to the claimer
   (`settleOwner`), so **emptying the garrison does not give it back**, and the Mesh is swept. A garrisoned structure is the claimer's from the moment the Levy is inside (the garrison rule); it goes back
   to neutral if the Levy leaves before the claim is full.
5. A Levy that dies does not end the claim; its other claimers carry it, and it drains away when none is left. No random draw anywhere: the board is in ascending structure id, scans run in the world's
   id order, distances are compared squared (one square root places the stand point).

## Vectors and proofs

- Scenarios `u2050.units.claim.levy-claim` (30 s), `levy-claim-crews` (15 s), `levy-claim-contest` (a Warden arrives 15 s in and stops 150 from the centre: out of range, no shot fired; the claim stops and runs on
  when it walks away) and `levy-claim-garrison` (a finished claim stays Kiln's when the Compound empties; one emptied early goes back and drains), in `packages/sim/scenarios/u2050/units/claim/`, with checkpoints at
  tick 400, 796 and 1090 and a replay (`tools/content/tests/levyClaim.scenario.test.ts`, which also removes the component, the upgrade factor and the contest range in turn and requires a named check to fail).
- Unit tests `packages/sim/tests/combat/holdToClaim.test.ts`: exact clock, Claim Crews read live, verdict table, one claim per structure, who counts, drain, a dead or redirected Levy, the garrison, the empty
  board's hash, the RNG stream, and a save in the middle of a claim (with a checkpoint that leaves the records out failing).

## AI

A doctrine pass (`doctrine/claim.ts`, class `ClaimPass`, with the `abilities` feature on) is the rule and the claim mission. A Levy that is free, in no fight and has its power ready presses on the nearest neutral structure
(or one an enemy holds) that the power's own verdict takes and that no armed enemy it perceives stands within 300 of (700 away for a Levy in no team or in an idle team, 350 for one marching with its team; never from a team that is in a fight, and one
claimer of a team at a time). The Levy is held (no team order reaches it) until the structure is the AI's, the structure is gone or taken, 90 s have passed, an armed enemy comes within 300 of the structure, the Levy has stood idle
beside it for 40 s, or the sim refuses the press; a Levy inside the claimed structure is ordered out, and then it goes back to its team's order. The AI's `capture` rule (keyed by the power kind `infantryCaptureBuilding`) does
not apply to the Levy.

A structure that fires on the Levy (an unheld or enemy-held cannon or drone tower, `objectiveThreat`) is not claimed by a lone Levy: `capturersNeeded` (`doctrine/objectives.ts`) counts, from the structure's weapon against
the Levy's health and the claim time, how many Levies must press together, and the pass presses all of them in the same tick (those within 60 of the first, as many as it says) or none. A Levy standing inside the cannon's
minimum range is not fired on and claims it alone; a cannon's shell has a blast, so a crew that has to cross its ring is never sent.

## Known limits

- Stealthed enemy infantry counts as a contest whether or not the claimer's owner can see it.
- A claimer that is shot at and chases its attacker leaves the structure (it is moving), and the claim drains.
- The progress ring on the structure is a client visual and is not built.
