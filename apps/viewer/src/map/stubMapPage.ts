// Dev-only browser harness for WP-C (Milestone 3 plan 8.3 step 3 and WP-C criterion 3): renders the stub map top-down
// and reads pixels at the planned probe points, and times a Twilight-Flame-sized synthetic grid. Served by the Vite dev
// server at /stub-map.html; it is not part of the production build and is not linked from the viewer UI.
import { Camera, Color4, Engine, FreeCamera, Matrix, Scene, Vector3 } from '@babylonjs/core';
import { buildStubMapInput, stubProbes, type StubProbe } from '@threat-command/client/map/stubMap';
import { buildSyntheticInput } from '@threat-command/client/map/syntheticGrid';
import { createMapRoot, TerrainView, type TerrainSnapshot } from '@threat-command/client/map/terrainView';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const out = document.getElementById('out') as HTMLElement;
const errors: string[] = [];
window.addEventListener('error', (e) => { errors.push(`window error: ${e.message}`); });
window.addEventListener('unhandledrejection', (e) => { errors.push(`unhandled rejection: ${String(e.reason)}`); });

const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }, false);
const scene = new Scene(engine);
scene.useRightHandedSystem = true; // same as ViewerScene
scene.clearColor = new Color4(0.05, 0.07, 0.1, 1);
const root = createMapRoot(scene);
const view = new TerrainView(scene, root);

// Top-down orthographic camera: north (+y world) is up the screen, 8 px per world unit over a 100 x 100 unit window.
const topDown = new FreeCamera('topDown', new Vector3(40, 500, -40), scene);
topDown.upVector = new Vector3(0, 0, -1);
topDown.setTarget(new Vector3(40, 0, -40));
topDown.mode = Camera.ORTHOGRAPHIC_CAMERA;
topDown.orthoLeft = -50; topDown.orthoRight = 50; topDown.orthoTop = 50; topDown.orthoBottom = -50;
topDown.minZ = 1; topDown.maxZ = 2000;
scene.activeCamera = topDown;

engine.runRenderLoop(() => scene.render());

const nextFrame = (): Promise<void> => new Promise((resolve) => { scene.onAfterRenderObservable.addOnce(() => resolve()); });

function readPixel(x: number, y: number): [number, number, number, number] {
  const copy = document.createElement('canvas');
  copy.width = canvas.width; copy.height = canvas.height;
  const ctx = copy.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0);
  const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

function screenOf(world: [number, number]): [number, number] {
  const vp = topDown.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
  const p = Vector3.Project(new Vector3(world[0], world[1], 0), root.getWorldMatrix(), scene.getTransformMatrix(), vp);
  return [p.x, p.y];
}

export interface ProbeResult { name: string; cell: [number, number]; st: [number, number]; world: [number, number]; screen: [number, number]; expected: [number, number, number]; got: [number, number, number]; maxDelta: number; pass: boolean }

async function loadStub(): Promise<TerrainSnapshot> {
  scene.activeCamera = topDown;
  engine.setSize(800, 800);
  const snap = view.load(buildStubMapInput());
  view.water.setTime(0); // pin the water wobble so the probes are repeatable
  await nextFrame();
  await nextFrame();
  return snap;
}

async function probes(tolerance = 8): Promise<{ results: ProbeResult[]; allPass: boolean; tolerance: number; errors: string[] }> {
  await nextFrame();
  const results: ProbeResult[] = stubProbes().map((p: StubProbe) => {
    const screen = screenOf(p.world);
    const px = readPixel(screen[0], screen[1]);
    const got: [number, number, number] = [px[0], px[1], px[2]];
    const maxDelta = Math.max(...got.map((v, i) => Math.abs(v - p.expected[i]!)));
    return { name: p.name, cell: p.cell, st: p.st, world: p.world, screen, expected: p.expected, got, maxDelta, pass: maxDelta <= tolerance };
  });
  return { results, allPass: results.every((r) => r.pass), tolerance, errors: [...errors] };
}

async function perf(samples = 630): Promise<Record<string, unknown>> {
  const t0 = performance.now();
  const input = buildSyntheticInput(samples);
  const genMs = performance.now() - t0;
  engine.setSize(1920, 1080);
  const size = (samples - 1 - 60) * 10;
  const cam = new FreeCamera('overview', new Vector3(size / 2, size * 0.95, -(size * 0.05)), scene);
  cam.setTarget(new Vector3(size / 2, 0, -size / 2));
  cam.minZ = 10; cam.maxZ = 40000; cam.fov = 0.8;
  scene.activeCamera = cam;

  const loadStart = performance.now();
  const snap = view.load(input);
  const loadMs = performance.now() - loadStart;
  const frameStart = performance.now();
  await nextFrame();
  const firstFrameMs = performance.now() - frameStart;
  await nextFrame();

  // frame rate: count frames over 4 seconds
  let frames = 0;
  const obs = scene.onAfterRenderObservable.add(() => { frames++; });
  const sampleStart = performance.now();
  await new Promise((r) => setTimeout(r, 4000));
  const elapsed = (performance.now() - sampleStart) / 1000;
  scene.onAfterRenderObservable.remove(obs);
  const fps = frames / elapsed;
  const gl = engine.getGlInfo();
  const result = {
    samples, cells: snap.cells, patches: snap.patches, layerSize: snap.layerSize, slots: snap.textureSlots,
    genMs: Math.round(genMs), loadMs: Math.round(loadMs), buildMsReported: Math.round(snap.buildMs), firstFrameMs: Math.round(firstFrameMs),
    fps: Math.round(fps * 10) / 10, engineFps: Math.round(engine.getFps() * 10) / 10, canvas: [canvas.width, canvas.height], gl,
    water: snap.water, errors: [...errors],
  };
  cam.dispose();
  return result;
}

declare global { interface Window { __stub: unknown } }
const ready = loadStub().then((snap) => {
  out.textContent = `stub map loaded: ${JSON.stringify(snap)}`;
  return snap;
});
window.__stub = {
  ready,
  snapshot: () => view.snapshot(),
  probes,
  pixel: (x: number, y: number) => readPixel(x, y),
  perf,
  reload: loadStub,
  errors: () => [...errors],
  matrixIdentity: Matrix.Identity().m.length,
};
ready.catch((e) => { out.textContent = `FAILED: ${e instanceof Error ? e.stack : String(e)}`; errors.push(String(e)); });
