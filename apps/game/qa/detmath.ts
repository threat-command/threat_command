// Dev-only QA page (not in the build): `/qa/detmath.html?ref=<url of ref-N.bin from tools/detmath/detmath.ts>&n=100000`. Recomputes the proof inputs in THIS engine and compares them
// with the Node file bit for bit. The report is on `window.__detmath` and in the page.
import { compare, compute, fromBytes } from '../../../tools/detmath/proof';

const q = new URLSearchParams(location.search);
const n = Number(q.get('n') ?? '100000');
const ref = q.get('ref');
const out = document.getElementById('out') as HTMLElement;
try {
  const mine = compute(n);
  if (ref === null) throw new Error('?ref= missing');
  const bytes = new Uint8Array(await (await fetch(ref)).arrayBuffer());
  const there = fromBytes(bytes, n, mine.seed);
  const rows = compare(mine, there);
  const lines = [`${navigator.userAgent}`, `n=${n} per function`, '', 'fn      Math.* differs   dmath differs'];
  let detTotal = 0, nativeTotal = 0;
  for (const r of rows) {
    lines.push(`${r.name.padEnd(7)} ${String(r.nativeDiffer).padStart(10)}   ${r.detDiffer === null ? '       -' : String(r.detDiffer).padStart(8)}`);
    nativeTotal += r.nativeDiffer; detTotal += r.detDiffer ?? 0;
  }
  lines.push('', `Math.* differing results: ${nativeTotal}; dmath differing results: ${detTotal}`);
  for (const r of rows) { if (r.detFirst) lines.push(`DMATH ${r.detFirst}`); }
  for (const r of rows) { if (r.nativeFirst) lines.push(`e.g. Math ${r.nativeFirst}`); }
  out.textContent = lines.join('\n');
  (window as unknown as { __detmath: unknown }).__detmath = { rows, nativeTotal, detTotal, ua: navigator.userAgent };
} catch (e) { out.textContent = `error: ${e instanceof Error ? e.stack : String(e)}`; (window as unknown as { __detmath: unknown }).__detmath = { error: String(e) }; }
