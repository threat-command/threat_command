# The 2050 audit harness

`scripts/audit-2050.mjs` runs one procedure over every unit and structure of Argent, Kiln and Fray in a real browser and writes data and screenshots a reviewer can judge. It measures; it fixes nothing. A later fix pass re-runs it to see what changed.

```
cd apps/game && GEN_CONTENT_DIR=<the downloaded 2050 art, e.g. packs/2050-dist> npx vite --port 7122 --strictPort --host 127.0.0.1
node scripts/audit-2050.mjs [--faction argent|kiln|fray|all] [--only Sabre,Foundry] [--limit N] [--parallel] [--resume] [--redo] [--reports-only] [--out DIR] [--base URL] [--cdp URL]
`--resume` skips subjects already in the saved results; `--redo` re-runs the selected ones and replaces their records.
node scripts/audit-2050-selfcheck.mjs      # no browser: the harness's own judgement against injected defects
```

It needs `playwright-core` (found next to a sibling project or through `PLAYWRIGHT_CORE`) and a browser over CDP (Agent Brave through the tiler, `http://127.0.0.1:9225`). It opens one page per faction and closes it; it only disconnects from the browser. Output (never committed, no Zero Hour data) goes to `--out`, by default `/private/tmp/claude-501/tc-audit/harness/`: `results.json` (one record per subject), `<faction>/<Name>/*.png` and `contact.png` / `contact.html`, `index.html`, `findings.md` (flags by pattern and by subject) and `sounds.md` (the sound matrix).

## Procedure, identical for every subject

The roster is every `unit` and `structure` object of the three factions in `content/packs/u2050-rules` (buildable or not), with the ruleset's numbers beside it and the design document's entry (`docs/skins/2050/<faction>.json`). The game is the native 2050 skirmish (`?game=2050&mapseed=1&side=<faction>`). The faction's whole tech base stands off to one side so every build button has its prerequisites, and the player upgrades those prerequisites name (the Blackout's Escalation Protocol) are granted up front. Before each subject, every object the harness or an earlier subject left in the match (units, trained units, UI-built structures, attackers and targets) is killed and confirmed gone; the kept set is the start objects and the tech base. The other player's mobile units near the arena are killed and its cash zeroed so it cannot interfere.

1. **Spawn** the subject (units and non-buildable structures by `debug.spawn`; buildable structures through the UI, below) in an arena, and wait for its art.
2. **Idle** close-up (zoom 200 and up, pitch 30; an aircraft flies at cruise altitude, so its close-ups use the 82 degree top-down pitch), one shot at default zoom, pixel probes of the model against the ground (luminance, contrast, dark fraction).
3. **Select** with a real pointer click on the unit: the select sound and file, then the health bar, selection ring and footprint against the model's projected box in pixels (at close, default and top-down views), and a top-down shot with the ring.
4. **Range circles** (the F2 overlay): the sim's range per weapon slot against the ruleset, and its radius in pixels.
5. **Move** (units with a locomotor): a right-click order, sampled for about 3.3 s: pose, every model node's local transform (a leg, rotor, wheel or bogie that moves is a node that moved), tread belt offsets, wheel angles, the animation group (name, frame, speed), the turret node against the turret yaw. Shots while turning and while driving. Speed and turn rate in sim time against the ruleset, whether it arrived, and the direction it went against the direction it was sent.
6. **Attack** (armed subjects): a right-click on an enemy. A frame is frozen on the first `weaponFired` and on the first `damaged`. For every shot: the point the game starts fire from (the `MUZZLE` bone of the generic binding, else 5 units in front of and 6 above the model centre, as `packages/client/src/fx/dispatch.ts` does) against the geometric tip of the barrel; the turret's aim error against the target bearing; rate of fire against the ruleset; shot-to-impact ticks; the detonation point; the sound cues and resolved files for the order and the shots.
7. **Damage**: the other player's guns bring the subject to 66% and 32% of health (the sim's damaged and really-damaged thresholds are 70% and 35%); a frame at each, with which model each visual state shows.
8. **Death**: `debug.kill`, a frame on the death tick, then 0.35 s, 1.2 s and after the wreck arrives (the wreck art streams in after the unit's own art, so the harness waits for it first); death cues and files; whether a wreck stood where it died.
9. **Structures**, in addition: the builder is selected by clicking it, the build button is clicked with the real mouse, the placement ghost is shown at a site the sim answers `ok` for, the click places it, and construction is frozen and shot at 3, 25, 50, 75 and 100 percent. At each stage the builder's heading is compared with the bearing to the site (`construction.facing`); more than 45 degrees off at 25 percent or later is flagged. The Ferry, Hauler and Tinker gather check is `scripts/audit-supply.mjs` (below); run it alongside. The finished structure is then audited as above. A structure with train buttons trains its cheapest unit through the UI (exit point against the ruleset's create point and against the footprint), then sets a rally point through the UI and trains another to see it go there.

Things a harness cannot judge are left to the reviewer through the shots: whether it "looks finished", whether a laser looks like a laser, whether proportions look right. The flags are leads (`findings.md` groups the same cause across subjects); the numbers behind each are in `results.json`.

## Reading the page hooks

The page half (`scripts/audit-2050.page.js`) reads `window.__game` (dev server only) and the runtime objects behind it (`app.units`, the skin instances, `app.audio`). It changes the game only through the sim's own commands (`debug.spawn`, `debug.kill`, `debug.complete`, `debug.giveMoney`, the attack order of the other player) and the pointer events a player makes. It wraps `app.onEvent`, `app.sound`, `audio.note` and the audio catalog's `find` to record events, cues and the files they resolved to.

## Supply gathering (`scripts/audit-supply.mjs`)
One Ferry, Hauler and Tinker work the supply dock nearest the first start while a Depot takes the loads; the script photographs the Ferry at each stage (approach, line down, claw grab, lift, carry, bundle lowered, released, taken) and asserts the rig numbers at each (`UnitLayer.supplyProbe`), and checks that the ground gatherers show a crate per box carried. `node scripts/audit-supply.mjs [--base URL] [--cdp URL] [--out DIR]`; exits 1 on a failed stage. Screenshots under `--out` (default `/private/tmp/claude-501/tc-audit/supply`). Mutation proof for the whole feature: `node scripts/supply-mutations.mjs`.
