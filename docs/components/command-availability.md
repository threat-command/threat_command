# Command availability (`docs/components/command-availability.md`)

**Owner:** WP-A · **Status:** ported for the Milestone 5 actions · **Phase:** pure query (`packages/sim/src/commands/availability.ts`, shared by `commands/handlers.ts` and `ui/query.ts`)
**Zero Hour source:** `ControlBarCommand.cpp:1017-1420` (`getCommandAvailability`), `BuildAssistant.cpp:1243-1349` (`isPossibleToMakeUnit`, `canMakeUnit`), `Player.cpp:2886-2956` (`canBuildMoreOfType`, `canBuild`), `ProductionPrerequisite.cpp:155-192` · **Plan:** `docs/plans/milestone-5.md` 6.2, decision M5-D1

## What it does

One function, `buttonStatus(world, obj, command) -> {state, reason?}`, decides whether a command-set button is `active`, `restricted`, `hidden`, `cantAfford` or `queued`. The control bar draws it; the handlers accept a command only when the same button is `active`.
So the client never decides what is legal, and a test (`tests/commands/availability.test.ts`) shows over 240 random states of `fixture:base` that the two agree.

## Rules (in the order the code applies them)

- **R1 (hidden).** Disabled `unmanned`, `scriptDisabled` or `scriptUnderpowered`: `hidden`. A button the sim does not know (special powers, science purchase, `fireWeapon` ...): `hidden` (`noHandler`).
- **R2 (options).** `mustBeStopped` and a moving object: restricted. `notQueueable` and a non-empty queue: restricted `busy`. `needUpgrade` and the named upgrade not owned: restricted `prerequisites`.
- **R3 (disabled).** Any disabled flag restricts every action except `sell`, `evacuate`, `exitContainer`, `setRallyPoint`, `stop` and `switchWeapon`; with only `underpowered` set a button that has `ignoresUnderpowered` stays. The reason is `underpowered` or `busy`.
  A button that would be hidden anyway stays hidden. (EA's logic does not look at disabled flags when a command arrives; here the handlers do, so the bar and the sim agree.)
- **R4 (`unitBuild`).** Hidden when the template is not buildable (or `aiOnly` for a human). Else the first refusal of `canMakeUnit`: `maxSimultaneous` (objects of the type or sharing its link key, plus units of the type queued), `notInCommandSet`, `canBuild` (buildable status, prerequisites,
  limit again), `queueFull`, `cannotAfford` (shown `cantAfford`). `ignorePrerequisites` skips the prerequisite list and the second limit test (as EA).
- **R5 (`dozerConstruct`).** As R4, but the object must have a dozer controller (`invalidTarget`), must not be building (`busy`), and the queue does not matter.
- **R6 (`playerUpgrade` / `objectUpgrade`).** Queue full; a player upgrade owned (`alreadyOwned`) or in production anywhere (`queued`); an object upgrade owned, queued here (`queued`) or taken by no module (`alreadyOwned`: a conflicting upgrade is owned);
  money (`cantAfford`); every science the button names (`prerequisites`).
- **R7 (the rest).** `sell`: finished and not being sold (`busy`). `setRallyPoint`: the object has an exit. `evacuate`: the container holds someone. `exitContainer`: the object has a container. `toggleOvercharge`: it has the module. `cancelUnitBuild` / `cancelUpgrade`: the queue is not empty.
  `dozerConstructCancel`: under construction. `stop`, `guard*` and `attackMove`: always active.
- **R8 (prerequisites).** Every science owned and, per object group, one completed object (under construction, destroyed do not count) of any template of the group.

`commandButtons` adds `count` (entries of the button's unit or upgrade in the queue) and `progress` (percent of the front entry when it is this button's); `reason` for a button that is not active.

## Vectors

`tests/commands/availability.test.ts`: the state of each button type above; the property test (seeded generator, 240 states, each with a random producer set, money, sciences, queues, upgrades and a disabled flag; one random button's command is issued and accepted exactly when the button is `active`;
the run also asserts at least 10 buttons of each of the five states and 8 distinct reasons were seen, so the property cannot pass vacuously). Fails when: a handler ignores the verdict (mutation E6), `commandButtons` returns `active` for everything (E14).

## Not covered

Special powers, science purchase, weapon buttons, shortcuts, hotkey labels.

## Milestone 6 additions (phase 0)

- **The roster filter** (`roster-filter.md`): `canMakeUnit`, `canStartBuild`, `canPlaceBuild` and `canResearch` return `notInRoster` first, before any other check, for an object or upgrade outside
  `world.content.roster`; the buttons (`unitBuild`, `dozerConstruct`, `playerUpgrade`, `objectUpgrade`) are `hidden` with that reason.
- **Parking:** `canMakeUnit` returns `noParking` when the producer has a parking slot (`obj.slots.parking`, WP-B's `parkingPlace`) that answers `hasAvailableSpaceFor(template) === false`
  (EA `ParkingPlaceBehavior::hasAvailableSpaceFor`); it comes after `queueFull` and before `cannotAfford`. The button is `restricted` with the reason.
- Both are reachable by the AI through `WorldQueries.canMakeUnit` / `canStartBuild` / `canResearch` / `inRoster`, the same functions.
