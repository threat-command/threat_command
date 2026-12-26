# Component: `commandButtonHunt` (`docs/components/command-button-hunt.md`)

**Owner:** WP-C · **Status:** partial (enter buttons are GLA) · **Phase:** normal
**Zero Hour module:** `CommandButtonHuntUpdate` (`CommandButtonHuntUpdate.cpp:84-397`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

"Hunt with this command button", the skirmish AI's `TEAM_HUNT_WITH_COMMAND_BUTTON` (WP-D calls `commandButtonHuntOf(obj).setCommandButton(buttonId)`; false when the unit has no such button). The unit goes idle (under an AI-sourced command), and while its last order is its own:
- special-power button: every 30 ticks, if idle, the ability not running and the power ready, it gives itself the `specialPower` command (source `ai`) at the closest valid target in the whole map (`ScanRange` 9999);
- switch- / fire-weapon button: it hunts and keeps that weapon slot locked until the clip is spent.
An order from anyone else ends the hunt.

## Configuration

`{}`; the scan rate (30) and range (9999) are EA's defaults. Live content: `restart`.

## Behaviour

- R1 Candidate targets: alive, not the unit, enemies (any non-ally for the infantry capture), not hiding, not already disabled for the vehicle hack, and acceptable to the button (`powerTargetVerdict`, the control bar's own check).
- R2 The closest wins (ties by id). EA's attack-priority sets are not consulted.

## State (hashed)

the button id.

## Vectors

`tests/ai/commandButtonHunt.test.ts` (the closest building is hacked, an ally's building is skipped, a button the unit lacks is refused, another order ends the hunt). Scenario coverage comes with the AI action (WP-D).

## Not covered

Hijack / car bomb / sabotage buttons (GLA).

## Enter buttons (GLA milestone, WP-C)

`hijackVehicle`, `convertToCarBomb`, `sabotageBuilding` buttons (EA `huntEnter`, `scanClosestTarget`): while idle, every 30 ticks the unit takes the nearest object that is alive, not hidden by stealth (`stealthPreventsAttack`), has the relation the button wants (enemy; a neutral for the car bomb) and that `enterCollideVerdict` accepts, and gives itself `enterAndCollide` (silent, as the power hunt). A unit with no module of the kind hunts nothing. Tests: `tests/ai/huntEnter.test.ts`.
