// Owner: WP-C (Milestone 6b). `container.internetHack` (EA `InternetHackContain`, InternetHackContain.cpp:85-91): the Internet Center. It is a transport container; the one thing it adds is
// that every rider is told to hack the internet as it goes in (`onContaining` -> `aiHackInternet(CMD_FROM_AI)`). The rider's side is `ai.hackInternet`'s `onContained` hook (ai/hackInternet.ts),
// which looks for this container type, so the container itself is the transport module registered under its own type (`contain/open.ts`).
// A subdued Internet Center sends its hackers back to work when the subdual ends (ActiveBody.cpp:1295, `orderAllPassengersToHackInternet`): `combat/body.ts` calls `restartHackers`.
// `goAggressiveOnExit` (the rider leaves ready to fight) is a mood setting of the skirmish AI and has no effect in the sim. Spec: docs/components/internet-hack.md.

import type { ComponentFactory, SimObject, World } from '../contracts';
import { containInternetHackFactory } from './open';
import { hackOf } from '../ai/hackInternet';

/** EA `orderAllPassengersToHackInternet`: every rider of the object starts hacking again. */
export function restartHackers(world: World, center: SimObject): void {
  for (const id of center.slots.contain?.passengers() ?? []) {
    const rider = world.get(id);
    if (rider !== undefined) hackOf(rider)?.start();
  }
}

export const internetHackContainFactories: readonly ComponentFactory[] = [containInternetHackFactory];
