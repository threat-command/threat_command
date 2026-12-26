// Mission 1.1 "Landfall" on the page's start path: `missionHost.ts` with Landfall's name on it.
import { missionDoc, missionSetupOf, restoreMission, startMission } from './missionHost';
import type { Options, Run } from './missionHost';

export { ROOT, gameOverOf, lastMission, planOf } from './missionHost';
export type { Options, Run } from './missionHost';

export const landfallDoc = () => missionDoc('landfall');
export const landfallSetup = (o: Options) => missionSetupOf('landfall', o);
export const startLandfall = (o: Options): Promise<Run> => startMission('landfall', o);
export const restoreLandfall = (o: Options, plan: Parameters<typeof restoreMission>[2]) => restoreMission('landfall', o, plan);
