// A report as the zip the page downloads (and the dev store receives).
import { buildReportFiles } from './model';
import type { ReportFilesInput } from './model';
import { makeZip } from './zip';

export const reportZip = (input: ReportFilesInput): Uint8Array => makeZip(buildReportFiles(input));
