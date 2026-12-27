// Kestrel Vale, hero map 12 (docs/plans/maps-vertical.md): a river valley between two shoulders.
import { RAMPS, RELIEF, SIZE, START_POSITIONS, buildKestrelVale } from '../hero/kestrel-vale';
import { FLOOR, MIDDLE } from '../hero/levels';
import { describeVertical } from './verticalShared';

describeVertical({
  slug: 'kestrel-vale', fold: 2, size: SIZE, build: buildKestrelVale, starts: START_POSITIONS, ramps: RAMPS, relief: RELIEF,
  levels: [{ at: START_POSITIONS[0]!, height: MIDDLE }, { at: START_POSITIONS[2]!, height: MIDDLE }, { at: [2400, 2000], height: FLOOR }, { at: [1800, 2900], height: FLOOR }],
});
