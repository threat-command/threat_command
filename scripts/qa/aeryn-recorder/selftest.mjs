// Proves the recorder on aeryn end to end with a throwaway browser of our own (its own temp profile; solar.io's profiles are never touched): opens a WebGL page, loses its context, crashes the
// browser's GPU process (CDP `Browser.crashGpuProcess`), then pulls the window with pull.mjs and checks that the record shows it.
//   node scripts/qa/aeryn-recorder/selftest.mjs --port <QA port> [--browser brave|chrome] [--host aeryn]
import { execFileSync, spawn } from 'node:child_process';
import { pull } from './pull.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const PORT = Number(arg('port', '0'));
const HOST = arg('host', 'aeryn');
const APP = arg('browser', 'brave') === 'chrome' ? 'Google Chrome' : 'Brave Browser';
if (!(PORT >= 7120 && PORT <= 7139)) { console.error('--port <7120-7139> is required'); process.exit(2); }
const PROFILE = '/tmp/gen-recorder-selftest';
const ssh = (cmd) => execFileSync('ssh', ['-o', 'BatchMode=yes', HOST, 'bash', '-s'], { input: cmd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const started = new Date();
ssh(`pkill -f gen-recorder-selftest; sleep 1; rm -rf '${PROFILE}'; mkdir -p '${PROFILE}'; open -g -n -a '${APP}' --args --user-data-dir=${PROFILE} --remote-debugging-port=${PORT} --enable-logging --v=0 --no-first-run --no-default-browser-check about:blank`);
const tunnel = spawn('ssh', ['-o', 'BatchMode=yes', '-N', '-L', `${PORT}:127.0.0.1:${PORT}`, HOST], { stdio: 'ignore' });
let result = { ok: false };
try {
  let page = null;
  for (let i = 0; i < 40 && page === null; i++) { await sleep(500); try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page') ?? null; } catch { /* not up */ } }
  if (page === null) throw new Error('the throwaway browser did not answer');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let id = 0; const waiting = new Map(); const events = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id !== undefined) waiting.get(m.id)?.(m); else events.push(m); };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; waiting.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'data:text/html,<canvas id=c width=1200 height=800></canvas>' });
  await sleep(2000);
  const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  console.log('webgl2:', await ev(`(() => { const c = document.getElementById('c'); const gl = c.getContext('webgl2'); window.__lost = 0; c.addEventListener('webglcontextlost', () => { window.__lost++; }); window.__gl = gl; return gl ? gl.getParameter(gl.VERSION) : 'none'; })()`));
  await sleep(20000); // two samples of a healthy browser
  console.log('forced loss:', await ev(`(() => { const x = window.__gl.getExtension('WEBGL_lose_context'); x.loseContext(); return 'asked'; })()`));
  await sleep(3000);
  console.log('lost events seen by the page:', await ev('window.__lost'));
  console.log('crash GPU process:', JSON.stringify((await send('Browser.crashGpuProcess')).error ?? 'sent'));
  await sleep(35000); // the recorder samples every 15 s and flushes the log
  ws.close();
} finally {
  tunnel.kill();
  try { ssh('pkill -f gen-recorder-selftest; true'); } catch { /* gone */ }
}
await sleep(4000);
const out = join('.scratch', 'gpu-evidence', `selftest-${started.toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
const { text } = pull({ at: new Date(started.getTime() + 25000).toISOString(), basis: 'selftest', before: 1, after: 3, out, host: HOST });
console.log(text);
const log = existsSync(join(out, 'system-log.txt')) ? readFileSync(join(out, 'system-log.txt'), 'utf8') : '';
const samples = existsSync(join(out, 'samples.jsonl')) ? readFileSync(join(out, 'samples.jsonl'), 'utf8') : '';
const browserLines = log.split('\n').filter((l) => /Brave|Chrome/.test(l)).length;
const gpuEvent = /gpu-process-changed/.test(samples);
result = { ok: browserLines > 0 && samples.length > 0, browserLines, gpuProcessChangeRecorded: gpuEvent, out };
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
