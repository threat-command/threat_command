// A component that makes its object an obstacle in the pathfinding grid (plan 7.1): the footprint of the object's
// geometry becomes obstacle cells owned by the object, and the world's `removeObject` call frees them when the
// object is destroyed. M4 uses it for synthetic walls; M5 buildings will call `addObstacle` themselves.

import type { Component, ComponentFactory, SimObject } from '../contracts';
import type { PathfinderImpl } from './queue';

export const OBSTACLE_TYPE = 'path.obstacle';

export const pathObstacleFactory: ComponentFactory = {
  type: OBSTACLE_TYPE,
  phase: 'initial',
  status: 'ported',
  create(obj: SimObject, _config, ctx): Component {
    return {
      type: OBSTACLE_TYPE,
      key: OBSTACLE_TYPE,
      onCreate() {
        (ctx.world.services.pathfinder as PathfinderImpl).addObstacle(obj);
      },
      writeHash() {},
    };
  },
};
