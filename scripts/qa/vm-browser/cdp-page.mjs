// A small Playwright-shaped page over the DevTools protocol, for running the scripts that take a Playwright `page` (scripts/context-loss-check.mjs) in the VM's Brave,
// where there is no Playwright (the repo adds no browser dependency). Only what those scripts call: url, evaluate, waitForFunction, waitForTimeout, on/off (console events are not
// forwarded), bringToFront, mouse.click.
//
//   import { openPage } from './cdp-page.mjs';
//   const page = await openPage(process.env.CDP_URL, 'http://127.0.0.1:7121/?game=2050&...', { width: 1600, height: 1000, dpr: 1 });
//   ... await page.close();
export async function openPage(cdp, url, { width = 1600, height = 1000, dpr = 1, evalTimeoutMs = 120000 } = {}) {
  const t = await (await fetch(`${cdp}/json/new?` + encodeURIComponent('about:blank'), { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const logs = [];
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300)}`);
  };
  ws.onclose = () => { for (const [, r] of pend) r({ error: { message: 'the DevTools connection closed (the page or the browser crashed)' } }); pend.clear(); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true }); // two builds can be served from one origin in turn: never a stale module
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  await send('Page.navigate', { url });
  let current = url;
  const evaluate = async (fn, arg) => {
    const expression = typeof fn === 'function' ? `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})` : String(fn);
    // a page that is stuck (a texture cache of thousands of entries, the main thread busy) must fail the call, not hang the run
    let timer;
    const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), new Promise((_, j) => { timer = setTimeout(() => j(new Error(`page did not answer in ${evalTimeoutMs} ms`)), evalTimeoutMs); })]).finally(() => clearTimeout(timer));
    if (r.error) throw new Error(`cdp: ${r.error.message}`);
    if (r.result?.exceptionDetails) throw new Error(`page: ${(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text).slice(0, 400)}`);
    return r.result?.result?.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const page = {
    logs,
    url: () => current,
    evaluate,
    waitForTimeout: sleep,
    async waitForFunction(fn, arg, opts = {}) {
      const end = Date.now() + (opts.timeout ?? 30000);
      for (;;) {
        let v;
        try { v = await evaluate(fn, arg); } catch (err) { if (Date.now() > end) throw err; v = false; }
        if (v) return v;
        if (Date.now() > end) throw new Error(`waitForFunction timed out (${(opts.timeout ?? 30000)} ms): ${fn.toString().slice(0, 120)}`);
        await sleep(opts.polling ?? 100);
      }
    },
    on: () => {},
    off: () => {},
    bringToFront: () => send('Page.bringToFront'),
    mouse: {
      async click(x, y) {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
      },
    },
    screenshot: async (path) => { const s = await send('Page.captureScreenshot', { format: 'png' }); (await import('node:fs')).writeFileSync(path, Buffer.from(s.result.data, 'base64')); },
    async close() { await send('Target.closeTarget', { targetId: t.id }).catch(() => 0); try { ws.close(); } catch { /* closed */ } },
  };
  return page;
}
