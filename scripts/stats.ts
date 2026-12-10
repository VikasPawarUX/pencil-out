/**
 * Difficulty profile per level band: `npm run stats [-- from to [version]]`.
 * Shows what players actually face: openings, dependency depth, moves open
 * at each step of the solution, forced moves and structures.
 */
import { generateLevel } from '../src/core/generator';

const from = Number(process.argv[2] ?? 1);
const to = Number(process.argv[3] ?? 300);
const version = process.argv[4] ? Number(process.argv[4]) : undefined;
const bands: [number, number][] = [[1, 5], [6, 10], [11, 20], [21, 30], [31, 50], [51, 75], [76, 100], [101, 200], [201, 400], [401, 1000]];
let worst = 0;
for (const [a0, b0] of bands) {
  const a = Math.max(a0, from);
  const b = Math.min(b0, to);
  if (a > b) continue;
  const s = { n: 0, pencils: 0, free: 0, freePct: 0, depth: 0, avail: 0, forced: 0, occ: 0, multi: 0, score: 0, ms: 0, attempts: 0, fb: 0, one: 0 };
  const structs = new Map<string, number>();
  let sample = '';
  for (let l = a; l <= b; l++) {
    const t0 = performance.now();
    const lv = generateLevel(l, version);
    const ms = performance.now() - t0;
    worst = Math.max(worst, ms);
    const m = lv.metrics;
    s.n++;
    s.pencils += m.arrowCount;
    s.free += m.initialFree;
    s.one += m.initialFree === 1 ? 1 : 0;
    s.freePct += m.initialFreePct;
    s.depth += m.depth;
    s.avail += m.avgAvailable;
    s.forced += m.forcedShare;
    s.occ += m.occupancy;
    s.multi += m.multiDeps;
    s.score += m.score;
    s.ms += ms;
    s.attempts += lv.attempts;
    s.fb += lv.fallback ? 1 : 0;
    structs.set(m.structure, (structs.get(m.structure) ?? 0) + 1);
    if (l === a + 1) sample = `L${l} ${lv.profile}/${lv.plannedStructure} ${m.arrowCount}p: ${m.stages.join(' ')}`;
  }
  const f = (v: number, d = 1) => (v / s.n).toFixed(d);
  console.log(
    `${`${a}-${b}`.padEnd(9)} pencils=${f(s.pencils)} free0=${f(s.free)} (${f(s.freePct * 100, 0)}%, single ${s.one}/${s.n}) depth=${f(s.depth)} avail=${f(s.avail, 2)} forced=${f(s.forced * 100, 0)}% multi=${f(s.multi)} occ=${f(s.occ, 2)} score=${f(s.score)} tries=${f(s.attempts)} fb=${s.fb} ms=${f(s.ms)}`,
  );
  console.log(`          ${[...structs].map(([k, v]) => `${k}:${v}`).join(' ')}   ${sample}`);
}
console.log('worst ms', worst.toFixed(1));
