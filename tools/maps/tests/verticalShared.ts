// What every vertical map is held to (docs/plans/maps-vertical.md section 6), run by its own test file: it compiles with no analyser error, is symmetric and deterministic, holds its three levels,
// every ramp takes a large vehicle from foot to head, no cliff leaks with the ramps shut, and every start walks to the other starts, the docks and the structures.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutRoads } from '../../../packages/client/src/map/roadJunctions';
import { roadSegments } from '../../../packages/mapkit/src/compile';
import { MAX_MAP_DECOR, validateMapSrc } from '../../../packages/packs/src';
import { analyze, compile, pocketBarFailures, sourceHashOf } from '../../../packages/mapkit/src';
import type { MapSrcFolder } from '../../../packages/mapkit/src';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { readCoreFolder, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { roadViolations } from '../hero/kit';
import type { HeroMap, Pt } from '../hero/kit';
import { FLOOR, TOP, along, images } from '../hero/levels';
import type { Ramp, Relief } from '../hero/levels';

export interface VerticalMap {
  slug: string; fold: 2 | 4; size: number;
  build: () => HeroMap;
  starts: readonly Pt[]; ramps: readonly Ramp[]; relief: Relief;
  /** A point that stands on each level the map promises, with that level. */
  levels: readonly { at: Pt; height: number }[];
}

export function describeVertical(v: VerticalMap): void {
  const m = v.build();
  const folder: MapSrcFolder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const compiled = compile(folder, { palette: loadPalette('u2050') });
  const probeOf = compiled.then((c) => createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, ...(c.roads === undefined ? {} : { roads: c.roads }) })));
  const docks = folder.doc.objects.filter((o) => o.template === 'u2050.SupplyDock').map((o) => o.pos as Pt);

  describe(`${v.slug} source`, () => {
    it('is the committed folder, byte for byte, and builds the same twice', async () => {
      expect(await sourceHashOf(await readCoreFolder(v.slug))).toBe(await sourceHashOf(folder));
      expect(await sourceHashOf(v.build().toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' }))).toBe(await sourceHashOf(folder));
    });

    it('is a valid map source (what the game checks before it loads one)', () => {
      expect(validateMapSrc(folder.doc)).toMatchObject({ ok: true });
    });

    it('is symmetric, keeps within the budgets and puts nothing on a road', () => {
      const n = m.sx; const c = n - 1; let bad = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i; const img = v.fold === 2 ? (c - j) * n + (c - i) : (c - i) * n + j;
        if (m.height[k] !== m.height[img] || m.paint[k] !== m.paint[img]) bad++;
      }
      for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
        const img = v.fold === 2 ? (c - 1 - j) * c + (c - 1 - i) : (c - 1 - i) * c + j;
        if (m.block[j * c + i] !== m.block[img]) bad++;
      }
      expect(bad).toBe(0);
      expect(folder.doc.players.map((p) => p.start)).toEqual(v.starts);
      expect(folder.doc.objects.length).toBeLessThanOrEqual(2000);
      expect((folder.doc.decor ?? []).length).toBeGreaterThan(1000);
      expect((folder.doc.decor ?? []).length).toBeLessThanOrEqual(MAX_MAP_DECOR);
      expect(roadViolations(folder.doc)).toEqual([]);
    });

    it('draws every road piece on its road (a piece that meets a road head on is flung across the map)', () => {
      const segments = roadSegments(folder.doc.roads ?? []);
      const types = JSON.parse(readFileSync('content/packs/u2050-world/roads.json', 'utf8'));
      const off = (x: number, y: number): number => Math.min(...segments.map(({ from: [ax, ay], to: [bx, by] }) => {
        const dx = bx - ax; const dy = by - ay; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - ax - t * dx, y - ay - t * dy);
      }));
      let worst = 0;
      for (const { positions } of layoutRoads(segments, types).pieces) for (let i = 0; i < positions.length; i += 3) worst = Math.max(worst, off(positions[i] as number, positions[i + 1] as number));
      expect(worst).toBeLessThan(50);
    });

    it('holds its levels, and every base pad is one level', () => {
      for (const l of v.levels) expect(Math.abs(m.heightAt(l.at[0], l.at[1]) - l.height), `at ${l.at.join(', ')}`).toBeLessThan(2);
      for (const s of v.starts) {
        const h = m.heightAt(s[0], s[1]);
        for (let x = -260; x <= 260; x += 20) for (let y = -260; y <= 260; y += 20) expect(Math.abs(m.heightAt(s[0] + x, s[1] + y) - h)).toBeLessThan(2);
      }
    });
  });

  describe(`${v.slug} on the 2050 ruleset`, () => {
    it('compiles and passes the analyser with its recorded warnings and pocket bars', async () => {
      const c = await compiled; const row = readCoreIndex().maps[v.slug];
      const report = analyze(
        { map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked },
        { palette: loadPalette('u2050'), host: u2050Host(), symmetry: { symmetry: 'rotate', players: v.starts.length, group: `c${v.fold}` as 'c2' | 'c4' }, ...(row?.pocket === undefined ? {} : { pocket: { farRadius: row.pocket.farRadius } }) },
      );
      expect(report.errors).toEqual([]);
      expect(report.warnings.map((w) => w.code).sort()).toEqual(row?.warnings ?? []);
      expect(report.symmetryResidual).toBeLessThan(0.001);
      if (row?.pocket !== undefined) expect(report.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row.pocket!.bars, `start ${i + 1}`))).toEqual([]);
    }, 120_000);

    it('has at least a fifth of its drivable ground above the floor', async () => {
      const probe = await probeOf; let clear = 0; let high = 0;
      for (let x = 5; x < v.size; x += 10) for (let y = 5; y < v.size; y += 10) if (probe.isClear(x, y)) { clear++; if (m.heightAt(x, y) > FLOOR + 30) high++; }
      expect(high / clear).toBeGreaterThan(0.2);
    }, 60_000);

    it('takes a large vehicle from foot to head on every ramp', async () => {
      const probe = await probeOf;
      v.ramps.forEach((r, i) => {
        const foot = along(r, 1.15); const head = along(r, -0.15);
        const path = probe.search({ x: foot[0], y: foot[1] }, { x: head[0], y: head[1] }, 6);
        expect(path.status, `ramp ${i} at ${r.foot.map(Math.round).join(', ')}`).toBe('found');
        // and by this ramp, not round by another: the way is hardly longer than the straight line
        const straight = Math.hypot(head[0] - foot[0], head[1] - foot[1]);
        let walked = 0; let last = { x: foot[0], y: foot[1] };
        for (const p of path.points) { walked += Math.hypot(p.x - last.x, p.y - last.y); last = p; }
        expect(walked, `ramp ${i}`).toBeLessThan(straight * 1.5);
      });
    }, 120_000);

    it('leaks over no cliff: with the ramps shut, a walk stays on its own level', async () => {
      const probe = await probeOf; const g = probe.grid; const n = g.cols * g.rows;
      const at = Array.from({ length: n }, (_, i) => probe.centerOf(i));
      // shut: the middle of every ramp, across its whole width and its walls
      const shut = (x: number, y: number): boolean => v.ramps.some((r) => {
        const dx = r.foot[0] - r.top[0]; const dy = r.foot[1] - r.top[1]; const len = Math.hypot(dx, dy);
        const t = ((x - r.top[0]) * dx + (y - r.top[1]) * dy) / (len * len); const lat = Math.abs((x - r.top[0]) * dy - (y - r.top[1]) * dx) / len;
        return t > 0.35 && t < 0.65 && lat < r.half + 45;
      });
      for (const seed of [...v.starts, ...v.levels.map((l) => l.at)]) {
        const level = m.heightAt(seed[0], seed[1]);
        const seen = new Uint8Array(n); const q = [g.index(g.cellX(seed[0]), g.cellY(seed[1]))]; seen[q[0]!] = 1; let strayed = 0;
        for (let h = 0; h < q.length; h++) {
          const cur = q[h]!; const x = cur % g.cols; const y = (cur - x) / g.cols;
          const here = at[cur]!;
          // the ramps' own slopes belong to the level they are entered from
          if (!v.relief.onRamp([here.x, here.y], 45) && Math.abs(m.heightAt(here.x, here.y) - level) > 16) strayed++;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
            const ni = ny * g.cols + nx; const p = at[ni]!;
            if (seen[ni] === 1 || !probe.isClear(p.x, p.y) || shut(p.x, p.y)) continue;
            seen[ni] = 1; q.push(ni);
          }
        }
        expect(strayed, `from ${seed.join(', ')}`).toBe(0);
      }
    }, 120_000);

    it('walks every start to every other start, dock and structure inside the pathfinder limit', async () => {
      const probe = await probeOf;
      const goals: [string, Pt][] = [...v.starts.map((s, i): [string, Pt] => [`start ${i + 1}`, s]), ...docks.map((d, i): [string, Pt] => [`dock ${i + 1}`, d])];
      for (const o of folder.doc.objects) if (/Cannon|DroneTower|WarFactory|SolarTower/.test(o.template)) goals.push([o.template, o.pos as Pt]);
      v.starts.forEach((s, i) => {
        for (const [name, g] of goals) {
          if (g === s) continue;
          // the structure or dock itself may fill its cell: walk to open ground beside it
          const near = [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70]].map(([dx, dy]) => ({ x: g[0] + (dx as number), y: g[1] + (dy as number) })).find((p) => probe.isClear(p.x, p.y))!;
          expect(probe.search({ x: s[0], y: s[1] }, near).status, `start ${i + 1} to ${name} at ${g.map(Math.round).join(', ')}`).toBe('found');
        }
      });
    }, 120_000);
  });
}

export { FLOOR, TOP, images };
