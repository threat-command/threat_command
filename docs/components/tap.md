# `tap`

The hackers' field role (identity plan section 5, task FI-5b). Code: `packages/sim/src/tap/index.ts`. Registered only for 2050 content that configures it (`parts/u2050.ts`); a Zero Hour ruleset registers nothing of it.

A hacker (Argent Cipher, Kiln Splicer, Fray Wire, Null Directive Mite) ordered into an enemy structure goes inside and stays. That is the Tap. It lasts until the structure dies, when the hacker dies with it, or until the structure's owner flushes it. While it lasts it does its faction's work.

## Config

| Field | Meaning |
|---|---|
| `effect` | `shell` (Argent), `siphon` (Kiln), `disable` (Fray), `power` (Null Directive) |
| `limit` | Taps one player may hold (3) |
| `flushRange` | how far from a structure's edge a free hacker flushes (60) |
| `markScanTicks` | how often the owner's detectors are looked at (15) |
| `ratePerSecond` | siphon: money a second (3) |
| `disableSeconds`, `cooldownSeconds` | Fray: 60 on, 90 off |
| `periodTicks`, `radius` | Argent shell: 300 ticks, 80 |
| `percent` | Null Directive power: 50 |

## Entering

Enter-collide kind `tap` (command `enterAndCollide`, button action `tapBuilding`, option `needTargetEnemyObject`), appended to `ENTER_COLLIDE_KINDS` so the Zero Hour kinds keep their hashed index. The verdict is one function for the order, the cursor and the contact: the target is an enemy structure that is not a wall, fence, mine, bridge, `inert` or `unattackable`; the hacker is not inside already; this player holds no Tap in it; this player holds fewer than `limit` Taps (`maxSimultaneous`); a power Tap (the Mite's, `idleDraw` above 0) takes any such structure; one with `idleDraw` 0 needs a structure with power output. Contact re-asks the verdict, so a fourth hacker sent while three were still on the way arrives and is refused.

On contact the hacker is hidden as the Hijacker is (`noCollisions`, `masked`, `unselectable`, out of the partition), put on the structure, and `tapPlaced` is emitted. It cannot leave.

## While it lives

A tapped hacker updates every tick.
- **Structure gone** (destroyed, dying, sold): the hacker is killed, `tapEnded` reason `buildingLost`. If the structure still stands and no longer belongs to an enemy of the tapper (no rule does that today) the hacker comes out alive at its edge, reason `released`.
- **Siphon:** every 30 ticks `min(ratePerSecond, owner's money)` moves from the structure's owner to the tapper (`MoneyReason` `tap`).
- **Disable:** on entry the structure is disabled `hacked` for `disableSeconds` (the timed-disable table), then works for `cooldownSeconds`, then the next disable, repeating. A disable already running when the Tap ends runs out.
- **Shell (Argent):** the first shell leaves `periodTicks` (300) after the Tap is placed, then one every `periodTicks`. The tapper's lowest-id live, finished Command Hub (kind `commandCenter`) fires its Tap Cannon (`u2050.Weapon_TapCannon`, primary slot; no AI, so it never acquires a target) with `forceFire`, which ignores range, at a point drawn uniformly in the disc of `radius` (80) around the structure's centre: `rng.real(-r, r)` for x and for y, redrawn while outside the disc. No live Hub: the period passes, nothing is drawn, nothing is fired. The shell is an artillery projectile (80 explosion, radius 20, enemies of the Hub's owner only; it hits the structure's body when the aim point is inside it). Range is not part of it, so the Mesh's +25% changes nothing and no unit gains range.
- **Power (Null Directive):** every 15 ticks, `want = floor(output * percent / 100)` where `output` is the structure's template `energy.production` (plus its `energy.bonus` once the plant holds its power-plant upgrade, Plasma Injectors) while it is finished and not disabled, else 0; also 0 while a Grid Lease (Exchange `lease`, toggle on) has the plant's power, because the lease already took it off the owner's grid and a share on top would charge the owner twice and give the tapper power nobody makes. The difference from what is held moves through `economy.upkeep`: demand on the structure's owner and supply for the tapper change by the same amount, so a plant making 6 gives 3 to the Null Directive and the owner's consumption is 3 higher. The take falls to 0 within 15 ticks while the plant is disabled, comes back when it works again, and is given back in full when the Tap ends (flush, building lost). A power bonus (Plasma Injectors) is not counted in `output`.
  - **A structure that makes no power (solar.io, 2026-12-12, B3: the Fray have none):** the Mite's Tap (`idleDraw` 2, `slowPercent` 25 in the pack; the sim reads `slowFraction` 0.25) gives the tapper `idleDraw` power and slows the structure by `slowPercent`, while the structure is finished and not disabled. The owner's demand rises by the same `idleDraw` only when the owner's grid makes power (`energyProduction` above 0): the Fray, who have no grid, pay nothing, and a brown-out is never started on them. `charged` (saved) remembers what was charged to the owner so the give-back is exact. The slow (`tap/slow.ts`): the Tap marks its structure every tick it updates; a marked structure's production queue skips every 4th tick (3 of 4 ticks count, so a 180-tick Barb takes 240) and its weapons' rate of fire is multiplied by 0.75 (the weapon's whole-tick delay is `floor(delay / 0.75)`: a 5-tick gap becomes 6). The mark is derived from the Tap's saved state each tick, not saved or hashed. A power plant is not slowed and keeps its 50 percent take.
- **Mark:** every `markScanTicks`, while unmarked, a live enabled detector of the structure's owner within its detection range of the structure's centre marks the Tap (sticky until it ends) and `tapDetected` is emitted.

## Flush

Every free hacker (no upgrade is needed; hacking-roster B8), in the open or inside the owner's headquarters bay, looks every 15 ticks (ticks that are multiples of 15, so the scan does not depend on when a checkpoint rebuilt the schedule) for enemy Taps in the owner's structures within `flushRange` of the structure's edge (inside a bay: the structure it sits in). Each is killed, reason `flushed`. Nothing else ends a Tap: no other unit, no sell, no repair.

## Events

`tapPlaced { building, by, hacker }`, `tapDetected { building, owner, by }`, `tapEnded { building, owner, by, reason }`. Who is told is the UI's business (FI-5d): `tapPlaced` the tapper only, `tapDetected` the owner, `tapEnded` both.

## Skirmish AI

The abilities doctrine (`packages/sim/src/aiplayer/doctrine/abilities.ts`, feature `abilities`) gives the AI's free hackers a Tap as a mission (`doctrine/taps.ts`). A hacker picks the enemy structure it can reach without a gun covering its approach, walks a route that keeps out of guns, detectors and armed units it can see, freezes while an armed enemy passes, and goes home when the mission fails. It is reserved while on the mission: no order of its team reaches it. The AI may know only what a person could see: enemy structures, and enemy units while they are perceived (not stealthed, or detected). It keeps to the Tap limit, counting placed Taps and open missions.

The flush answers only a sign a person would have (`flush` in abilities.ts): a Tap the owner's detector marked, a Tap whose effect shows (a structure hacked by a Fray Tap, a Tap Cannon shell past its first period, power taken by a Null Directive Tap), or an enemy hacker in view within 600 of one of its structures. The sign trains a hacker when none is spare and buys nothing: clearing a Tap needs no upgrade. Each known Tap gets the nearest spare hacker; that hacker is reserved, walks to the flush range, holds for 30 ticks, then goes home. The Kiln siphon has no visible sign, so only a detector finds it. The build orders buy no flush upgrade, because there is none.

The shipped plans switch this on: each 2050 build order has `"doctrine": ["abilities", "powers"]` (the compiler writes it as the plan's `doctrine.features`), so the Taps, the flush and the other abilities rules run in every real 2050 skirmish. Which plans field a hacker at all is the build order's business: at this commit only the Null Directive's does (its Hackers team of 8 Mites for the Hack, and its Tappers team of 2 Mites that Tap from home from escalation 6, loss budget 3); the Argent, Kiln and Fray hacker teams were taken out (FI-8 D7) and `docs/plans/2050-ai-roster-d2.md` item 5 brings small ones back. The Null Directive's flush is proved on the shipped plan by `packages/sim/tests/aiplayer/ndFlush.test.ts` (a Kiln Splicer's Tap in a Reactor: Purge Protocol bought at the Fabricator, a Mite ends the Tap). `packages/mapkit/tests/aiTaps.test.ts` plays real matches and bounds the missions: pooled over its seeds at least 2 Taps per faction and at most 40 percent of missions ending with the hacker dead before its Tap is placed (a hacker removed by a flush after placing is counted apart as flushed).

## State and hashing

Saved: `building`, `since`, `nextEffectTick`, `nextMarkTick`, `marked`, `held` and `heldFrom` (the power taken and from whom). The hash adds `held` for a power Tap only, so no other Tap's hash moved. A free hacker writes one `i32(-1)`. The count of live Taps is derived by scanning the tap components (ascending id), so there is no second store to drift. The Argent shell draws two numbers from the sim's RNG per shot (more when a draw falls outside the disc) and only while a Hub can fire; no other effect draws.

## Proof

`packages/sim/scenarios/u2050/taps/*.json` with `tools/content/tests/taps.scenario.test.ts` (each effect scenario re-run on rules with one mechanism taken out, a checkpoint inside each timed effect, and a checkpoint with a field left out that must fail by name) and `packages/sim/tests/tap/tap.test.ts`.
