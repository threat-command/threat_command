// The scripted column run must not report a jam of its own making: its follower once re-ordered a unit for ever to a point already behind it, when the unit had passed a waypoint of a bend
// a little wider than the follower's reach (Coldwater's road at (2250, 930), one unit over its 60).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
/** Where the column's units ended (the dead left out). */
async function endsOf(...args: string[]): Promise<[number, number][]> {
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'tools/maps/column-run.ts', ...args], { cwd: root });
  const line = /column ends at (.*?); shot ticks/.exec(stdout)?.[1] ?? '';
  return line.split(' ').filter((p) => p !== 'dead').map((p) => p.split(',').map(Number) as [number, number]);
}
const near = (ends: [number, number][], x: number, y: number): [number, number][] => ends.filter((e) => Math.hypot(e[0] - x, e[1] - y) < 100);

describe('column run on Coldwater\'s road r001', () => {
  it('drives past the bend at (2250, 930) and on to the far end', async () => {
    const ends = await endsOf('coldwater', 'r001');
    expect(ends.length).toBeGreaterThanOrEqual(3);
    expect(near(ends, 2250, 930)).toEqual([]);
    expect(near(ends, 1095, 1900).length).toBeGreaterThanOrEqual(1);
  }, 240_000);

  it('drives the road the other way too', async () => {
    const ends = await endsOf('coldwater', 'r001', 'reverse');
    expect(ends.length).toBeGreaterThanOrEqual(3);
    expect(near(ends, 3000, 800).length).toBeGreaterThanOrEqual(1);
    expect(near(ends, 1575, 1315)).toEqual([]);
  }, 240_000);
});
