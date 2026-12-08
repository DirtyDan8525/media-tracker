import { relative } from 'node:path';
import { buildReport } from './report';

/** Writes audit-report/index.html from whatever results the run left (also after a partial or failed run). */
export default function globalTeardown() {
  const r = buildReport();
  console.log(`\nScreen audit: ${r.screens} screens, ${r.open} open findings (${r.accepted} accepted).\nOpen ${relative(process.cwd(), r.file) || r.file}\n`);
}
