// Prints, for each core map with armed structures, every cannon and drone tower: its distance to the nearest drawn road and the length of drawn road inside its firing zone
// (the analyser's `roadCoverage`), beside the best shortest-route coverage. Usage: `npx tsx tools/maps/road-coverage-table.ts [slug...]`. Changes no file.
import { checkCoreMap, coreSlugs, readCoreIndex } from '../../packages/mapkit/cli/coreMaps';

const index = readCoreIndex();
const slugs = process.argv.length > 2 ? process.argv.slice(2) : coreSlugs().filter((s) => index.maps[s] !== undefined);
for (const slug of slugs) {
  const { compiled, report } = await checkCoreMap(slug, index.maps[slug]);
  const roads = compiled.map.roads;
  const roadDistance = (p: readonly number[]): number => Math.min(...roads.map((r) => {
    const dx = r.to[0] - r.from[0]; const dy = r.to[1] - r.from[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0]! - r.from[0]) * dx + (p[1]! - r.from[1]) * dy) / l2));
    return Math.hypot(p[0]! - r.from[0] - t * dx, p[1]! - r.from[1] - t * dy);
  }));
  const rows = (report.objectives?.instances ?? []).filter((i) => i.role === 'cannon' || i.role === 'droneTower');
  console.log(`${slug}: ${roads.length} road segments`);
  for (const i of rows) {
    const route = Math.max(...(i.routeCoverage ?? []).map((r) => r.coverage ?? 0));
    console.log(`  ${i.role.padEnd(10)} (${i.pos.join(', ')}) road ${roadDistance(i.pos).toFixed(0)} away, drawn road in zone ${i.roadCoverage?.toFixed(0)}, best route coverage ${route.toFixed(0)}`);
  }
}
