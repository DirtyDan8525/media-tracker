import { mkdirSync, rmSync } from 'node:fs';
import { DATA_DIR, REPORT_DIR, SHOTS_DIR } from './shared';

/** A fresh audit-report/ for each run (AUDIT_KEEP=1 keeps earlier results, e.g. with AUDIT_ONLY to redo a few screens). */
export default function globalSetup() {
  if (!process.env.AUDIT_KEEP) rmSync(REPORT_DIR, { recursive: true, force: true });
  mkdirSync(SHOTS_DIR, { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });
}
