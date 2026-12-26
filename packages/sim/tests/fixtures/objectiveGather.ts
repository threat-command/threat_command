import type { SimObject, World } from '../../src';

/** Close a real wall around an infantry unit after it receives its gather order. */
export function enclose(world: World, unit: SimObject): void {
  const { x, y } = unit.pos;
  const wall = (dx: number, dy: number, yaw: number): void => {
    const segment = world.create('u2050.ArgentWall', 1, { x: x + dx, y: y + dy, z: 0 }, yaw);
    world.buildComplete(segment);
  };
  for (const dx of [-48, -24, 0, 24, 48]) for (const dy of [-48, 48]) wall(dx, dy, 0);
  for (const dx of [-48, 48]) for (const dy of [-36, -12, 12, 36]) wall(dx, dy, Math.PI / 2);
}
