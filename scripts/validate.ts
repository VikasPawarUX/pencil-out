/** Batch validation of generated levels: `npm run validate [-- from to]` (default 1-1000). */
import { BatchValidator, formatReport } from '../src/debug/batchValidate';

const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 1000);
const v = new BatchValidator();
for (let l = from; l <= to; l++) v.add(l);
const r = v.report();
console.log(formatReport(r));
if (r.unsolvable.length || r.duplicates.length || r.invalid.length || r.allStraight.length || r.mechanicErrors.length) process.exitCode = 1;
