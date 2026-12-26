// A small CDP session for the environment look proof's pictures: one tab in the VM's Brave (scripts/qa/vm-browser), the page's own `window.__game` hooks, screenshots.
// Used by shoot.mjs; also importable from a one-off script. Node 22+ (global WebSocket and fetch).
import { writeFileSync } from 'node:fs';

export async function openTab(cdpUrl, url, { width = 1600, height = 1000 } = {}) {
  const t = await (await fetch(`${cdpUrl}/json/new?` + encodeURIComponent('about:blank'), { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)}`);
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300)}`);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(`log: ${m.params.entry.text.slice(0, 300)} ${m.params.entry.url ?? ''}`);
  };
  const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(`evaluate: ${r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text}`);
    return r.result?.result?.value;
  };
  return {
    logs, sleep, evaluate,
    /** Polls `expression` until it is truthy, up to `seconds`. */
    async waitFor(expression, seconds = 240) {
      const end = Date.now() + seconds * 1000;
      for (;;) {
        let v = null;
        try { v = await evaluate(expression); } catch { /* the page may still be loading */ }
        if (v) return v;
        if (Date.now() > end) throw new Error(`timeout waiting for ${expression}`);
        await sleep(1500);
      }
    },
    async shot(path) {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(path, Buffer.from(s.result.data, 'base64'));
    },
    async close() { try { await send('Target.closeTarget', { targetId: t.id }); } catch { /* gone */ } ws.close(); },
  };
}
