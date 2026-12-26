// Fog-of-war checks of the post stack: a flash or relief in fogged ground puts no glow or shading into black or visible pixels.
// MODE=bloom: default fog (dark = black). A bright cube stands in the dark half right at the edge; bloom on vs off must not differ anywhere but near the second cube, far from the edge.
// MODE=ao: the lit map (dark = dimmed, not black). Relief AO on vs off must not differ anywhere in the dimmed half (the cliff ridge of the base is in it).
import { openTab } from '../envlook/cdp-session.mjs';
import { writeFileSync } from 'node:fs';
const [cdp, port, outPrefix] = process.argv.slice(2);
const mode = process.env.MODE ?? 'bloom';
const only = mode === 'bloom' ? '-postGrade%2C-postVignette%2C-postGrain%2C-postAO%2C-postSharpen' : '-postGrade%2C-postVignette%2C-postGrain%2C-postBloom%2C-postSharpen';
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&res=1280x720&aq=0&quality=full&qa=leak2&postlook=proof&look=${only}`, { width: 1280, height: 720 });
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
  await tab.sleep(3000);
  await tab.evaluate(`window.__game.app.cam = { x: 1600, y: 690, zoom: 381, yaw: 0, pitchDeg: 37.5 }`);
  await tab.sleep(1000);
  const r = await tab.evaluate(`(async () => {
    const app = window.__game.app;
    const scene = app.gs.scene, cam = app.gs.camera, t = cam.getTarget();
    const g = app.client.store.shroud;
    const cells = new Uint8Array(g.cells.length);
    for (let y = 0; y < g.cellsY; y++) for (let x = 0; x < g.cellsX; x++) cells[y * g.cellsX + x] = (x + 0.5) * g.cellSize < 1590 ? 2 : 0;
    app.shroud.setOpen(null, g.cellSize);
    app.shroud.setEnabled(true);
    ${mode === 'ao' ? "app.shroud.setLit({ unexplored: 0.4, fogged: 0.7, desaturate: 0.55 });" : ''}
    app.shroud.update({ cellsX: g.cellsX, cellsY: g.cellsY, cellSize: g.cellSize, cells }, 127);
    app.shroud.update = () => {}; app.shroud.setOpen = () => {}; app.shroud.setEnabled = () => {}; app.shroud.setLit = () => {};
    const src = scene.meshes.find((m) => !m.name.startsWith('terrain_') && m.getTotalVertices() > 20);
    const stdMat = scene.materials.find((m) => m.getClassName() === 'StandardMaterial');
    const Mesh = src.getClassName() === 'Mesh' ? src.constructor : src.sourceMesh.constructor;
    const proj = (m) => { const M = scene.getTransformMatrix(); const I = M.constructor.Identity(); const w = app.gs.engine.getRenderWidth(), h = app.gs.engine.getRenderHeight(); const v = m.position.constructor.Project(m.position, I, M, cam.viewport.toGlobal(w, h)); return [Math.round(v.x), Math.round(v.y)]; };
    const mk = (name, color, x, z, d) => {
      const m = new Mesh(name, scene); const h = d / 2;
      m.setVerticesData('position', [-h,-h,-h, h,-h,-h, h,h,-h, -h,h,-h, -h,-h,h, h,-h,h, h,h,h, -h,h,h]);
      m.setIndices([0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 2,3,7, 2,7,6, 1,2,6, 1,6,5, 3,0,4, 3,4,7]);
      const mat = stdMat.clone(name + 'm'); mat.disableLighting = true; mat.emissiveColor.set(color[0], color[1], color[2]); mat.diffuseColor.set(0, 0, 0); mat.emissiveTexture = null; mat.diffuseTexture = null; mat.backFaceCulling = false;
      m.material = mat; m.position.set(t.x + x, t.y + 6, t.z + z); m.alwaysSelectAsActiveMesh = true; (window.__qaProj ??= []).push(name + ' ' + JSON.stringify(proj(m)));
    };
    ${mode === 'bloom' ? "mk('qa-a', [1, 0.95, 0.7], -45, Number(window.__QZ ?? 60), 60); mk('qa-b', [1, 0.45, 0.1], 190, -30, 22);" : ''}
    return JSON.stringify(window.__qaProj ?? []);
  })()`);
  if (process.env.DBG) await tab.evaluate(`window.__game.app.shroud.debugMode = ${process.env.DBG}`);
  const shoot = async (name) => { await tab.sleep(1500); await tab.shot(`${outPrefix}-${name}.png`); };
  await shoot('on');
  await shoot('on2');
  await tab.evaluate(`(() => { const a = window.__game.app; a.qualityPost = { bloom: false, grain: false, ao: false }; a.applyPostLook(); })()`);
  await shoot('off');
  console.log(mode, r, tab.logs.filter((l) => String(l).includes('QA cube')).join(' / '));
} finally { await tab.close(); }
