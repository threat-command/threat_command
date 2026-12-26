# Component: `lineRun` and the line-target order (`docs/components/line-run.md`)

**Owner:** 2050 faction identity plan task FI-6a-10 (`docs/plans/2050-faction-identity.md`, Argent "New" items) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the shared order format is marked ZH, see below).

## What they do

- **The line-target order.** `specialPower` and `specialPowerShortcut` take an optional second point `to` next to `pos` (`PowerTarget.to`). A button option `needTargetLine:<max>` makes a power's target a line from `pos` (A) to `to` (B), at most `max` long. `powerTargetVerdict` (`commands/availability.ts`, `lineVerdict`) answers for the sim, the control bar and the AI alike: both ends must be real finite numbers (a string, NaN or Infinity is refused `invalidTarget` before any arithmetic, since commands arrive from replays and the network), the line must be longer than zero and no longer than `max` (squared distances, no root), and an object target is not a line. A button without the option refuses a command that carries `to`, so no Zero Hour button ever reads it: Zero Hour commands and hashes are unchanged.
- **The Comet's run** (`lineRun`, `combat/lineRun.ts`). A press takes the Comet's orders away (status `lineRun`: `World.applyCommand` refuses every command for it `busy`, like `inFlight`) and sends it to a lead-in point `leadIn` short of A on the line. Within `arriveWithin` of that point it holds its attack locomotor set (`JetControl.holdAttackLoco`, so it flies at attack speed) and flies straight to B. The run has no damage rule of its own: the Comet's sortie rule (`dropCover`, `docs/components/drop-cover.md`) covers it until its first bomb leaves and not after, so a Lumen on the line hurts it once the first bomb is down. The weapon's six rounds fall evenly from A to B: bomb `i` is at A + i/5 of the line, dropped the tick the Comet's progress along the line reaches its point, and the blast is centred on that point whatever the Comet's own track (`weapons.forceFire`). With the last bomb (at B) the status and the hold end and a stop order sends it home, where it reloads. A run that never reaches its line (60 s) or never finishes (20 s) is abandoned and the Comet goes home.
- **The press is refused** unless the Comet is free (alive, not in a container, no run under way, not landing or returning to reload) and holds at least `bombs` rounds.
- **The AI** (`aiplayer/doctrine/abilities.ts`, rule `lineRun`). For each of the 3 most valuable perceived enemy objects (one per cluster, seeds within 120 are one cluster), a line from 200 short of it on the approach from the AI's headquarters, through it, 400 long (inside the 1600 cap). Its score is the enemy value within 60 of the six drop points (each object once) minus twice the AI's own value there. The best line goes when its score is at least 2000, after the power's own verdict accepts it. No random draw.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| button | `options: needTargetLine:<max>` | world units | the longest line the button takes (1600) |
| `lineRun` | `specialPower` | power id | the power it serves |
| `lineRun` | `slot` | weapon slot | the slot whose rounds are the bombs (`secondary`) |
| `lineRun` | `bombs` | count | rounds dropped, at least 2 (6) |
| `lineRun` | `leadIn` | world units | how far short of A the run is lined up (300) |
| `lineRun` | `arriveWithin` | world units | how near the lead-in point counts as arrived (80) |

The weapon `u2050.Weapon_CometLineRun` is an explosion, 200 damage, radius 30, six rounds, which reloads only at an airfield.

## State

- `lineRun`: the phase (idle, approach, run), the line (start, unit direction, length), the next bomb and the tick the phase began; saved, and hashed only while a run is under way. Status bit `lineRun` (appended to the status words) and the jet controller's `holdAttack` flag (hashed only while set) are saved with their owners.
- No random draw anywhere in the run; square roots and comparisons only.

## Client

The control bar reads the option into a `line` target (`packages/client/src/ui/powerModel.ts`); `packages/client/src/ui/lineTarget.ts` holds the geometry (`clampLineEnd`) and the command (`lineCommand`). The drag is handled in `apps/game/src/app.ts` (`linePress`, `lineRelease`, `updateLineCursor`): press sets A, the line follows the pointer clamped to the maximum, release issues one command, Escape or a right-click cancels. The drawing is `apps/game/src/ui/lineCursor.ts` (looks: the `.line-cursor-svg` rules in `apps/game/src/styles.css`), kept apart so it can be restyled without touching the aiming.

What the cursor shows, from `lineAim`, `lineDropPoints`, `reachArc` and `lineMarksFrom` in `lineTarget.ts` (each point worked out on the ground, then projected):

- Armed, before the press: a start ring under the pointer; the banner names the power by its button label ("Aim Line run: ...").
- Dragging: A as a ring, the track to B in the order blue with an arrowhead (the direction it is flown), and one footprint per effect on the line in the 2050 accent, sized on the ground by the weapon's `primaryRadius` and placed where the sim drops them (bomb i at i/(n-1) of the line). The count and radius come from the ruleset's `lineRun` component (`bombs`, the weapon in `slot`), so the Comet shows six 30-wide blasts; a line power with no entry in `lineMarksFrom` draws the line alone (FI-7's Hardline, Smoke Line and Deep Bore add theirs there).
- Near the cap (from 80% of it): a dotted arc of the longest reach about A, fading in.
- Past the cap: B holds on the arc and the arrowhead, a stop bar across it and the arc turn the warning amber; a dashed tail runs on to the pointer, and a MAX LENGTH tag sits beside B, moved to the other side or back along the track when the screen edge or a HUD panel would cover it.
- A footprint is drawn flat at its centre's height, so a blast on a slope reads as an ellipse rather than a torn ring.

`clampLineEnd` returns an end whose squared length is at most `max * max`, the sim's own test (`lineVerdict`). Plain `max / length` scaling lands a third of the time at 1600.0000000000002, and the sim refused those lines as an invalid target; the browser walkthrough found it. Mods that change `bombs` or the weapon's radius are not reflected in the footprints (they are read from the base rules, like the other tells).
