// Stairfell, hero map 11 (docs/plans/maps-vertical.md): shelves, terraces and a table hill.
import { CENTRE, RAMPS, RELIEF, SIZE, START_POSITIONS, buildStairfell, polar } from '../hero/stairfell';
import { FLOOR, MIDDLE, TOP } from '../hero/levels';
import { describeVertical } from './verticalShared';

describeVertical({
  slug: 'stairfell', fold: 2, size: SIZE, build: buildStairfell, starts: START_POSITIONS, ramps: RAMPS, relief: RELIEF,
  levels: [{ at: polar(1600, 45), height: MIDDLE }, { at: [CENTRE[0] - 150, CENTRE[1] + 150], height: MIDDLE }, { at: [600, 600], height: FLOOR }, { at: START_POSITIONS[0]!, height: TOP }],
});
