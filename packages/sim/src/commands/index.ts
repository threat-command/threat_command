// Owner: WP-A. Commands (plan 6.2; docs/components/commands.md, command-availability.md): the M5 handlers and the availability
// rules the control bar shares. `parts/a.ts` imports `commandsFactories` and `registerCommands`.
// `registerCommands` runs once with the finished world (from `EngineParts.bind`).

import type { ComponentFactory, World } from '../contracts';
import { registerHandlers } from './handlers';

/** Commands add no components. */
export const commandsFactories: readonly ComponentFactory[] = [];

export function registerCommands(world: World): void {
  registerHandlers(world);
}

export {
  actionButton, affectedByUpgrade, buildButton, buttonStatus, canBuild, canBuildMoreOfType, canMakeUnit, canPlaceBuild, canResearch, canSell, canStartBuild,
  commandSetOf, countAgainstLimit, inRoster, missingPrerequisites, missingUpgradePrerequisite, prerequisitesMet, startsUnitAbility, stateOf, upgradeButton,
} from './availability';
export type { ButtonStatus } from './availability';
