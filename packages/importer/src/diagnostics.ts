import type { Diagnostic } from './contracts';

type Where = { file?: string; line?: number };

function make(severity: Diagnostic['severity'], code: string, message: string, where?: Where): Diagnostic {
  const d: Diagnostic = { severity, code, message };
  if (where?.file !== undefined) d.file = where.file;
  if (where?.line !== undefined) d.line = where.line;
  return d;
}

export const diagError = (code: string, message: string, where?: Where): Diagnostic => make('error', code, message, where);
export const diagWarning = (code: string, message: string, where?: Where): Diagnostic => make('warning', code, message, where);
export const diagInfo = (code: string, message: string, where?: Where): Diagnostic => make('info', code, message, where);

export function hasErrors(diags: readonly Diagnostic[]): boolean {
  return diags.some((d) => d.severity === 'error');
}

export function countBySeverity(diags: readonly Diagnostic[]): Record<Diagnostic['severity'], number> {
  const out = { error: 0, warning: 0, info: 0 };
  for (const d of diags) out[d.severity]++;
  return out;
}

/** 'ok' with no errors or warnings; 'partial' with warnings only; 'failed' with any error. */
export function statusOf(diags: readonly Diagnostic[]): 'ok' | 'partial' | 'failed' {
  const c = countBySeverity(diags);
  if (c.error > 0) return 'failed';
  return c.warning > 0 ? 'partial' : 'ok';
}
