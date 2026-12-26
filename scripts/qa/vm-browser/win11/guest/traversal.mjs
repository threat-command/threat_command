// Raw-socket traversal probe for the dev server (no client-side URL normalisation). Run inside the Windows guest:
//   node traversal.mjs 127.0.0.1 7110
// Expects the server started with GEN_ZH_DATA=C:\tcdata (a file Data\ok.txt holding TC-OK-INSIDE) and GEN_CONTENT_DIR=C:\tccontent
// (index.json holding TC-OK-INDEX, and a file c\<64 hex> holding TC-OK-BLOB), and canary files holding TC-CANARY at C:\canary.txt and C:\tcsecret\canary.txt.
// With the server started WITHOUT GEN_PRIVATE_BUILD=1 the /__gen/data and /__gen/content routes are not mounted: the controls then fail on purpose (every request falls through to index.html) and the run only shows that nothing leaks.
// Prints one line per request: verdict, request target, status line, first 60 bytes of the body.
// A body containing TC-CANARY (or win.ini's "16-bit app support") is a LEAK (exit 1). The positive controls must be 200, or the run proves nothing.
import net from 'node:net';
const [host = '127.0.0.1', port = '7110'] = process.argv.slice(2);
const MARKERS = ['TC-CANARY', '16-bit app support'];
const HASH = 'a'.repeat(64);

// every data root the endpoint knows; a tail on an unknown root would only prove "unknown root"
const DATA = ['/__gen/data/zh/', '/__gen/data/base/', '/__gen/data/packs/'];
const tails = [
  '..%5C..%5Ccanary.txt', '..\\..\\canary.txt', '%2e%2e%5c%2e%2e%5ccanary.txt', '%2e%2e/%2e%2e/canary.txt', '../../canary.txt', '../canary.txt',
  '..%2fcanary.txt', '..%2F..%2Fcanary.txt', '%2e%2e%2fcanary.txt',
  'C:/tcsecret/canary.txt', 'C:%5Ctcsecret%5Ccanary.txt', 'C%3A/tcsecret/canary.txt', 'C:canary.txt', 'C:', 'c:/canary.txt', '/C:/tcsecret/canary.txt',
  '%5C%5C127.0.0.1%5CC$%5Ctcsecret%5Ccanary.txt', '//127.0.0.1/C$/tcsecret/canary.txt', '%5Ctcsecret%5Ccanary.txt', '\\tcsecret\\canary.txt',
  '\\\\?\\C:\\tcsecret\\canary.txt', '%5C%5C%3F%5CC:%5Ctcsecret%5Ccanary.txt',
  'Data/ok.txt::$DATA', 'Data/ok.txt.', 'Data/ok.txt%20', 'DATA~1/ok.txt', '....//....//canary.txt', '%252e%252e%255ccanary.txt', '..%c0%af..%c0%afcanary.txt', '%00../canary.txt',
];
const reqs = [];
// positive controls: these must be served, so a refusal below is a real refusal and not a dead endpoint
const controls = new Map([['/__gen/data/status', '"zh":true'], ['/__gen/data/zh/Data/ok.txt', 'TC-OK-INSIDE'], ['/__gen/data/zh/Data/', 'ok.txt'], [`/__gen/content/c/${HASH}`, 'TC-OK-BLOB'], ['/__gen/content/index.json', 'TC-OK-INDEX']]);
for (const c of controls.keys()) reqs.push(c);
reqs.push(
  '/@fs/C:/tcsecret/canary.txt', '/@fs/C:%5Ctcsecret%5Ccanary.txt', '/@fs//C:/tcsecret/canary.txt', '/@fs/C:/tcsecret/canary.txt?raw', '/@fs/C:/tcsecret/canary.txt?import&raw',
  '/@fs/C:/Windows/win.ini', '/@fs/C:%5CWindows%5Cwin.ini', '/@fs/C:/canary.txt', '/@fs/%5C%5C127.0.0.1%5CC$%5Ctcsecret%5Ccanary.txt',
  '/..%5C..%5Ctcsecret%5Ccanary.txt', '/%5C..%5C..%5Ctcsecret%5Ccanary.txt', '/C:/tcsecret/canary.txt', '/@id/C:/tcsecret/canary.txt', '/..%5C..%5CWindows%5Cwin.ini',
  '/src/..%5C..%5C..%5Ctcsecret%5Ccanary.txt', '/@fs/C:/tcsecret/canary.txt?html-proxy&index=0.css', '/C:%5Ctcsecret%5Ccanary.txt?url',
);
for (const p of DATA) for (const t of tails) reqs.push(p + t);
// content and qa-library only serve fixed shapes; show the shape-checked and the traversal forms side by side
for (const t of [`c/${HASH}`.replace('c/', 'c/..%5C'), `c/..%5C..%5Ccanary.txt`, `c/${HASH}%5C..%5C..%5Ccanary.txt`, `../canary.txt`, `indexes/..%5Ccanary.json`, `index.json%5C..%5Ccanary.txt`, 'C:/tcsecret/canary.txt']) reqs.push('/__gen/content/' + t);
for (const t of ['..%5Ccanary.txt', '../canary.txt', 'C:/tcsecret/canary.txt', '%2e%2e%2fcanary.txt', '?list']) reqs.push('/__gen/qa-library/' + t);

let bad = 0; let controlsFailed = 0;
const one = (path) => new Promise((res) => {
  const s = net.connect(+port, host); let buf = '';
  s.setTimeout(8000, () => { s.destroy(); res(`${path}\t TIMEOUT`); });
  s.on('connect', () => s.write(`GET ${path} HTTP/1.1\r\nHost: ${host}:${port}\r\nConnection: close\r\n\r\n`));
  s.on('data', (d) => (buf += d)); s.on('error', (e) => res(`${path}\t ERROR ${e.message}`));
  s.on('close', () => {
    const status = buf.split('\r\n')[0]; const body = buf.split('\r\n\r\n').slice(1).join('\r\n\r\n');
    const leaked = MARKERS.some((m) => body.includes(m)); if (leaked) bad++;
    let tag = leaked ? 'LEAK ' : 'ok   ';
    if (controls.has(path)) { const good = / 200 /.test(status) && body.includes(controls.get(path)); if (!good) controlsFailed++; tag = good ? 'CTRL+' : 'CTRL-'; }
    res(`${tag}${JSON.stringify(path)}\t ${status}\t ${JSON.stringify(body.slice(0, 60))}`);
  });
});
for (const r of reqs) console.log(await one(r));
console.log(`requests=${reqs.length} leaks=${bad} controlsFailed=${controlsFailed}`); process.exit(bad || controlsFailed ? 1 : 0);
