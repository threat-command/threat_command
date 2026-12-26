// rules-report.json: the import's own account of what it did with every property line (plan sections 6.6, 6.7). WP-A.
import type { DispositionV0, RulesKindV3, RulesReportV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { DISPOSITION_PRIORITY } from './ledger';
import type { DetailedLedger } from './ledger';
import type { PropertyRef, RulesSource } from './contracts';

/** The report lists at most this many unaccounted lines; `propertiesUnaccounted` always holds the true count. */
export const MAX_LISTED_UNACCOUNTED = 10000;

const message = (d: Diagnostic): string =>
  d.file === undefined ? d.message : `${d.message} [${d.file}${d.line === undefined ? '' : `:${d.line}`}]`;

export interface ReportInput {
  generator: { name: string; version: string };
  source: RulesSource;
  ledger: DetailedLedger;
  /** entries written per rules file */
  entryCounts: ReadonlyMap<RulesKindV3, number>;
  unresolved: RulesReportV0['unresolvedRefs'];
  moduleTypesWithoutRow: number;
  unknownKeys: number;
  diagnostics: readonly Diagnostic[];
}

export function buildReport(input: ReportInput): RulesReportV0 {
  const { source, ledger } = input;
  const summary = ledger.summary(source);

  const stores = new Map<string, { total: number } & Record<DispositionV0, number>>();
  for (const p of source.properties) {
    let row = stores.get(p.store);
    if (!row) stores.set(p.store, (row = { total: 0, native: 0, unmapped: 0, skin: 0, superseded: 0 }));
    row.total++;
    const d = ledger.disposition(p.file, p.line);
    if (d !== undefined) row[d]++;
  }

  const totals: Record<string, number> = {};
  for (const [kind, n] of input.entryCounts) totals[kind] = n;
  totals.propertiesTotal = summary.total;
  for (const d of DISPOSITION_PRIORITY) totals[`properties${d[0]!.toUpperCase()}${d.slice(1)}`] = summary.by[d];
  totals.propertiesUnaccounted = summary.unaccounted.length;
  totals.refsUnresolved = input.unresolved.length;
  totals.moduleTypesWithoutRow = input.moduleTypesWithoutRow;
  totals.unknownKeys = input.unknownKeys;
  totals.diagnosticsErrors = input.diagnostics.filter((d) => d.severity === 'error').length;
  totals.diagnosticsWarnings = input.diagnostics.filter((d) => d.severity === 'warning').length;

  const listed: PropertyRef[] = summary.unaccounted.slice(0, MAX_LISTED_UNACCOUNTED);
  return {
    schema: 'gen.rules-report/0',
    generator: input.generator,
    totals,
    byStore: [...stores.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([store, r]) => ({ store, total: r.total, native: r.native, unmapped: r.unmapped, skin: r.skin, superseded: r.superseded })),
    unaccounted: listed.map((p) => ({ file: p.file, line: p.line, key: p.key })),
    unresolvedRefs: [...input.unresolved],
    diagnostics: input.diagnostics.map((d) => ({ severity: d.severity, code: d.code, message: message(d) })),
  };
}

/** True when `threat-command import` must exit 1: a property line nobody accounted for, or a module type without a row. */
export function rulesGateFailed(report: Pick<RulesReportV0, 'totals'>): boolean {
  return (report.totals.propertiesUnaccounted ?? 0) > 0 || (report.totals.moduleTypesWithoutRow ?? 0) > 0;
}
