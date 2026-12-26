// Drive the VM's Brave over the DevTools protocol (the CDP URL printed by `vm-browser.sh up`): open a tab at <url>,
// wait <waitSeconds>, collect console errors and exceptions, evaluate [expression] (a Promise is awaited), save a PNG, close the tab.
// Usage: CDP_URL=http://127.0.0.1:<port> node cdp.mjs <url> <waitSeconds> <out.png> [expression]
import { writeFileSync } from 'node:fs';
const [url, waitS, out, evalExpr] = process.argv.slice(2);
const cdp = process.env.CDP_URL;
if (!cdp || !url || !out) { console.error('usage: CDP_URL=http://127.0.0.1:<port> node cdp.mjs <url> <waitSeconds> <out.png> [expression]'); process.exit(2); }
const t = await (await fetch(`${cdp}/json/new?` + encodeURIComponent('about:blank'), { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map(); const logs = [];
await new Promise(r => ws.onopen = r);
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(m.params.type)) logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('log: ' + m.params.entry.text.slice(0, 300) + ' ' + (m.params.entry.url ?? '')); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, Number(waitS) * 1000));
const ev = await send('Runtime.evaluate', { expression: evalExpr || `JSON.stringify({href: location.href, text: document.body.innerText.slice(0,400), canvases: document.querySelectorAll('canvas').length})`, returnByValue: true, awaitPromise: true });
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(JSON.stringify({ eval: ev.result?.result?.value ?? ev.result, logs: logs.slice(0, 25) }, null, 1));
await send('Target.closeTarget', { targetId: t.id }).catch(() => 0); ws.close(); process.exit(0);
