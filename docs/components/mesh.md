# Component: `aura`, Argent's Mesh

**Owner:** 2050 faction identity plan task FI-3 (`docs/plans/2050-faction-identity.md` section 4.1) · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/aura.ts`; config `AuraConfig` (`packages/packs/src/simComponents2050.ts`); numbers in `tools/content/archetypes/components.json` (`aura`, on the Command Hub) and `abilities.json` (`mesh`, the range row). Drone gate: `attackWithinAura` on `slaved` (`packages/sim/src/drones/index.ts`, `docs/components/slaved.md`). Scenarios `packages/sim/scenarios/u2050/mesh/*.json`, tests `packages/sim/tests/combat/aura.test.ts` and `tools/content/tests/mesh.scenario.test.ts`.

## The rule

- **Joining the Mesh.** A Mesh node (Command Hub, Kite, Relay Pylon) joins its owner's network while a live Command Hub of the same owner stands within **400** of it (centre to centre). The Hub is its own anchor, so it always joins. A node flown past 400 from every Hub joins nothing: it gives its neighbours nothing and changes nothing at the base. Nodes do not chain, with one exception: a **Kite** also joins while a live Relay Pylon of the same owner that is itself joined (through a Hub or a drop anchor) stands within **400** of it. So a Kite carries the Mesh one hop past the last pylon, up to 800 from the Hub with a pylon at the edge of the Hub's reach, and gives its **250** there. It is one hop: a Kite does not join through another Kite, through a pylon that is not itself joined, or through a mobile node (Forward Relay, Stratos); a pylon's own rule is unchanged (it joins through a Hub or drop anchor only). The pylon dying, or being disabled, takes the Kite's join with it within one sweep (5 ticks). The same in every mode and for every general. The one other anchor is the Relay Drop's 90 second `u2050.RelayDropAnchor` (`docs/components/drop-site.md`): the pylon and Kites it lands join through it for 90 seconds wherever they stand, then fall back to this rule.
- **The bonus.** A joined node gives its owner's weapon objects within **250** of it (centre to centre) the weapon bonus condition `mesh`: **+25 percent range** (the `gameData` row `mesh`, range 125). A Longbow's range is 400 without the Mesh and 500 with it, less the usual 2.5 for the bounding circles. Damage and fire rate are unchanged.
- **Drones.** The Conductor's swarm drones (`attackWithinAura`) fire only where a joined node reaches them, that is inside 250 of one. Outside, a drone flies back to its master (master position plus its guard offset) and holds there, even while the master attacks. The drones do not auto-acquire on their own (`ai.drone`, `autoAcquireWhenIdle` off): they fire at the master's target inside the Mesh and at nothing outside it.
- **Losing the Hub.** When the Hub dies its own sweep runs at once (`onDie`), so the condition clears the same tick for every node that depended on it.

## Numbers

| What | Value | Where |
|---|---|---|
| Anchor template | `u2050.CommandHub` | `aura.anchor` |
| Join reach (node to anchor, centre to centre) | 400 | `aura.reach` |
| Bonus radius (weapon object to node, centre to centre) | 250 | `aura.radius` |
| Range bonus | +25 percent (`mesh`, range 125) | `gameData.weaponBonuses` |
| Sweep interval | 5 ticks (`AURA_SWEEP_TICKS`) | `combat/aura.ts` |

Longbow check: the Hub at (600,500) and a Longbow at (600,620), 120 from it, has the condition; a Longbow at (600,900), 400 out, does not. A Kite at (1300,500), 700 from the Hub, joins nothing.

## Argent's other Mesh pieces

- **Kite**: a Mesh node (`aura` with `via` [`u2050.RelayPylon`]). Flown past 400 of the Hub and of every joined pylon it stops giving the bonus. Its always-on stealth detector (range 200, `kite-detects-stealth.json`) is the "ping" that reveals hidden units; it has no button. Scenario `argent/kite-carries-mesh.json` (Hub, pylon, two Kites; test `tools/content/tests/argentKite.scenario.test.ts`), unit tests in `tests/combat/aura.test.ts`.
- **Relay Pylon** (`u2050.RelayPylon`, Mason's build, $300, 10 seconds, needs the Command Hub): a Mesh node, on the Lightwall model. Two are in the Argent AI's build order, "Build Mesh Pylons" after the Foundry, and in its base layout as a fixed slot each (`tools/content/ai/build-orders/argent.json`, `buildList`).
- **Conductor**: its drones follow the gate above; a line in the Conductor's ability list says so.

## Player factors (2050 generals)

Two named per-player factors (`playerFactor`, `packages/sim/src/player/factors.ts`; the product of `playerEffects.factors` over the upgrades the player owns, 1 with none) tilt the Mesh. `mesh.reach` multiplies a Mesh node's distance to its anchor and the radius it covers (Hub join 400, coverage 250: a factor of 1.25 gives 500 and 312.5). `mesh.bonus` scales what the `mesh` condition gives: each `mesh` row of the bonus tables adds `(multiplier - 1) * factor` instead of `multiplier - 1`, so 1.5 turns +25 percent range into +37.5 (`meshBonusBoost`, applied where a weapon's bonus is computed). Both read the node's or weapon object's owner.

A node may also opt into **a second factor of its own**: `AuraConfig.reachFactor` names another `playerEffects.factors` entry that multiplies that node's reach and radius on top of `mesh.reach`. The Stratos's aura names `mesh.reach.stratos`, which is what Skyward's rank 2 Overwatch raises by 25 percent; a node that names none (the Command Hub, a Kite, a Relay Pylon, the sensor stake) reads only `mesh.reach`, so Overwatch widens the Stratos and leaves every other Skyward Mesh node at 250. The card's other half, the Stratos's guns +25 percent range, is an ordinary `upgrade.weaponBonus` on the Stratos template. The overlay, minimap and panel still draw the stock radius and reach. Tests: `packages/sim/tests/u2050/playerEffects.test.ts` and the before/after `packages/sim/tests/u2050/stratosOverwatch.test.ts`.

## What the player sees

- **The overlay** (`apps/game/src/ui/meshOverlay.ts`, a screen-space SVG like the Guard Area rings; what to draw is `meshOverlayPlan` in `packages/client/src/ui/meshModel.ts`). A cyan wash over the ground your joined nodes cover (a Dart's Sensor Stake, radius 150 with no anchor, is always joined and is part of it), with one outline round all of it, so overlaps do not darken. It shows faintly while you have armed units selected, and at full strength while you have a node selected or are placing one. With a node in hand it adds the Hub's 400 reach as a dotted ring, and a grey dashed circle for a selected node that is not joined (a Kite flown out).
- **Placing a node.** The circle the new node would cover follows the pointer: cyan when it would join, grey when it would not, with the note "Too far from your Command Hub to join the Mesh" by the pointer (`placingNote`; the label flips to the pointer's left near the window's edge).
- **The minimap** (`apps/game/src/ui/minimap.ts` `drawMesh`; what to draw is `meshMinimapLayer`). The same cover, always, whatever is selected: one cyan wash over the joined circles (filled once, so overlaps do not darken) and one outline round them over a dark halo, under the unit marks. Brighter while a node is selected or being placed. Its line widths are CSS pixels (1.25 for the outline, 2.75 for the halo), since the 2050 radar draws at 384 pixels and shows at about 140.
- **The mark on a unit** (`UnitLayer.syncMeshMark`, the rule `showMeshMark` and the place `meshMarkPlace` in `packages/client/src/render/overlayRules.ts`). An armed unit inside the Mesh wears a cyan diamond, 8 CSS pixels with a dark rim, standing one pixel above the left end of its health bar. It rides the health bar: it shows where the bar does (selected, hovered, or hurt and yours), so an idle army in the base carries none, and in a selected army the units without one are the ones outside. Nodes never wear it (a Relay Pylon in Defensive mode is told as a node, as in the panel).
- **The selection panel** (`ControlBar`, `.cb-mesh`; words from `meshLine`). Armed units: "In the Mesh: +25% range", "Outside the Mesh", or "2 of 3 in the Mesh: +25% range". Nodes alone: "Joined to the Mesh", "Not joined: too far from the Hub", or "1 of 2 joined to the Mesh". A Relay Pylon armed in Defensive mode is told as a node, not as an armed unit.
- **Where it comes from.** Each tick the worker sends your nodes, whether each is joined, the anchors, and your armed units that are not nodes and carry the `mesh` condition now (`inside`, for the mark) (`tick.mesh`, `MeshMarks`, `apps/game/src/sim/meshFacts.ts`), only for a side whose ruleset has a Mesh. The radius, reach and anchors of each node template come once in the catalog (`TemplateInfo.mesh`), and the in-the-Mesh count of the selection with the selection (`UiState.mesh`). The worker reads the joined set and the weapons' `mesh` flag; nothing is written to the world, so no hash moves.
- **Tests.** `packages/client/tests/ui/meshModel.test.ts` (outline, plan, note, minimap layer, panel line), `packages/client/tests/render/overlayRules.test.ts` (when the mark shows, where it stands), `apps/game/tests/meshMarkLayer.test.ts` (the mark in the real unit layer: shown, hidden, placed whichever way the unit faces), `apps/game/tests/minimapMesh.test.ts` (the wash, the outline, the strength, the CSS-pixel widths), `apps/game/tests/signature/hostSignature.test.ts` (the real host's catalog, marks, `inside` and selection counts), `apps/game/tests/theme2050/hooks.test.ts` (the panel line), `apps/game/tests/placementLabel.test.ts` (the note at the window's edge).
- **QA.** `window.__game.mesh()` on a dev server: the marks, what the ground overlay and the minimap draw, and how many health bars wear the mark.

## How it is built

- `AuraBody` is stateless. Each sweep is a pure function of the world at that tick: it finds the owner's joined nodes, then sets the `mesh` flag on each of the owner's weapon objects (`weapons.setBonusCondition`) by whether one of those nodes covers it. The flags are the weapons component's own, so a save carries them.
- A ruleset that does not configure `aura` registers no factory (`parts/u2050.ts`), so no Zero Hour object is touched and no Zero Hour hash moves.
- Only + - * and squared-distance comparisons: no transcendental function, so a game replays.

## Known limits

- **Owner change.** Override (`docs/components/blink-override.md`) changes a node's owner for 20 seconds and sweeps every owner's Mesh (`sweepAllAuras`) on the change and on the revert, so flags set on the old owner's weapons are cleared on the same tick and the new owner's cover starts at once.
- **Saves.** The aura has no saved state of its own. The `mesh` flags are saved with the weapons component; a checkpoint at tick 100 inside the Mesh (`longbow-in-mesh.json`) restores to the same hashes.
- **AI.** The AI builds Relay Pylons through its build order, and the doctrine pass `kiteForward` (`doctrine/kiteForward.ts`, test `tests/aiplayer/kiteForward.test.ts`) holds each Kite at the point nearest the middle of the army outside the base (armed ground units farther than 300 from the Hub) from which it is joined: 370 (reach 400 less a 30 margin) from the Hub, a drop anchor or a joined pylon. It is ordered again only when that point moves 60 or more, and told as `aiRule` `kiteForward` once for each order to a point only a pylon joins. With no army out it stays where it is while joined, else goes back inside the nearest node's reach.
- **Client mirror.** `apps/game/src/sim/meshFacts.ts` repeats the joined test for the panel and overlay, including the Kite's pylon hop. The overlay's dotted reach ring for a selected Kite still shows the Hub's 400 only.

## Not done here

- The minimap shows the cover only: not the Hub's reach while a node is in hand, not a selected node that is not joined, and not where a node being placed would reach. The ground overlay shows those.
