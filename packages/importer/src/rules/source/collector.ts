// Shared plumbing of the resolver: diagnostics sink and the set of superseded property lines.
import type { IniBlock, IniField } from '@threat-command/formats';
import type { Diagnostic } from '../../contracts';
import type { PropertyRef, Sourced } from '../contracts';

/** Every field line of `block`, at any depth, in file order. */
export function forEachField(block: IniBlock, visit: (f: IniField) => void): void {
  for (const e of block.entries) {
    if (e.kind === 'field') visit(e);
    else forEachField(e, visit);
  }
}

/** `file:line`, the identity of a property line everywhere in the ruleset import. */
export const lineKey = (file: string, line: number): string => `${file}:${line}`;

/**
 * The lines the game overrides or clears for at least one entry. Each line is recorded once, whatever the
 * number of entries it was dropped for.
 */
export class SupersededSet {
  private readonly refs = new Map<string, PropertyRef>();

  field(file: string, f: IniField, store: string): void {
    const k = lineKey(file, f.line);
    if (!this.refs.has(k)) this.refs.set(k, { file, line: f.line, key: f.key, store });
  }

  block(file: string, b: IniBlock, store: string): void {
    forEachField(b, (f) => this.field(file, f, store));
  }

  sourcedField(s: Sourced<IniField>, store: string): void {
    this.field(s.file, s.node, store);
  }

  sourcedBlock(s: Sourced<IniBlock>, store: string): void {
    this.block(s.file, s.node, store);
  }

  list(): PropertyRef[] {
    return [...this.refs.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  }
}

/** Diagnostics sink with the position helpers every resolver module needs. */
export class DiagnosticSink {
  readonly list: Diagnostic[] = [];
  add(severity: Diagnostic['severity'], code: string, message: string, file?: string, line?: number): void {
    const d: Diagnostic = { severity, code, message };
    if (file !== undefined) d.file = file;
    if (line !== undefined) d.line = line;
    this.list.push(d);
  }
  error(code: string, message: string, file?: string, line?: number): void {
    this.add('error', code, message, file, line);
  }
  warning(code: string, message: string, file?: string, line?: number): void {
    this.add('warning', code, message, file, line);
  }
  info(code: string, message: string, file?: string, line?: number): void {
    this.add('info', code, message, file, line);
  }
}
