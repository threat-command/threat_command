import { openTab } from '../envlook/cdp-session.mjs';
const [cdp, port, out, extra = ''] = process.argv.slice(2);
const tab = await openTab(cdp, `http://127.0.0.1:${port}/?game=2050&mapseed=7&mapsize=M&res=1280x720&aq=0&quality=full&qa=bloom&${extra}`, { width: 1280, height: 720 });
try {
  await tab.waitFor('window.__game?.app?.client?.store?.tick >= 3', 420);
  await tab.sleep(3000);
  await tab.evaluate(`window.__game.app.cam = { x: ${process.env.CX ?? 1600}, y: ${process.env.CY ?? 690}, zoom: 381, yaw: 0, pitchDeg: 37.5 }`);
  await tab.sleep(1500);
  const r = await tab.evaluate(`(async () => {
    const scene = window.__game.app.gs.scene;
    const cam = window.__game.app.gs.camera;
    const t = cam.getTarget();
    const src = scene.meshes.find((m) => !m.name.startsWith('terrain_') && m.getTotalVertices() > 20);
    const stdMat = scene.materials.find((m) => m.getClassName() === 'StandardMaterial');
    const Mesh = src.getClassName() === 'Mesh' ? src.constructor : src.sourceMesh.constructor;
    const mk = (name, color, x, z, d) => {
      const m = new Mesh(name, scene);
      const h = d / 2;
      const pos = [-h,-h,-h, h,-h,-h, h,h,-h, -h,h,-h, -h,-h,h, h,-h,h, h,h,h, -h,h,h];
      const idx = [0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 2,3,7, 2,7,6, 1,2,6, 1,6,5, 3,0,4, 3,4,7];
      m.setVerticesData('position', pos); m.setIndices(idx);
      const mat = stdMat.clone(name + 'm'); mat.disableLighting = true; mat.emissiveColor.set(color[0], color[1], color[2]); mat.diffuseColor.set(0, 0, 0); mat.alpha = 1;
      mat.emissiveTexture = null; mat.diffuseTexture = null; mat.backFaceCulling = false;
      m.material = mat; m.position.set(t.x + x, t.y + 6, t.z + z); m.alwaysSelectAsActiveMesh = true;
      return m;
    };
    mk('qa-muzzle', [1, 0.95, 0.7], -70, -20, 8);
    mk('qa-fire', [1, 0.45, 0.1], 10, -50, 14);
    mk('qa-cyan', [0.1, 0.9, 1], 80, -10, 6);
    return JSON.stringify({ chain: window.__game.app.shroud?.postPassNames, key: window.__game.app.shroud?.postChain });
  })()`);
  console.log(r);
  if (process.env.DBG) await tab.evaluate(`window.__game.app.shroud.debugMode = ${process.env.DBG}`);
  await tab.sleep(1500);
  await tab.shot(out);
  if (tab.logs.length) console.log(JSON.stringify(tab.logs.slice(0, 5)).slice(0, 600));
} finally { await tab.close(); }
