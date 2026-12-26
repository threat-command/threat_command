// Ways to win: the `surrender` command (docs/plans/ways-to-win.md section 3). The victory service does the work in its next step.
import type { Command, World } from '../contracts';
import { endMission } from '../mission/handlers';

export function registerSurrender(world: World): void {
  world.registerCommandHandler('surrender', (w: World, c: Command) => {
    if (c.type !== 'surrender') return;
    // The ordinary defeat needs the player to have owned a building and a second such player to win. A campaign mission can have neither (a crew with no base, an enemy with none), and
    // the person's surrender then did nothing: there it ends the mission as lost. Slot 1 is the person's.
    if (w.missionState !== undefined && c.player === 1 && w.services.victory.decides?.(c.player) === false) { endMission(w, 'lose'); return; }
    w.services.victory.surrender?.(c.player);
  });
}
