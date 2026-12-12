/**
 * Measures levels 1–100 as generated today: how many taps are free at each
 * step, how many blocked taps look free (traps), and whether the order of
 * successful moves ever matters. Run: npx vite-node research/measureLevels.ts
 */
import { generateLevel } from '../src/core/generator';
import { profile, search, type Board } from './puzzleLab';

const rows: string[] = [];
const totals = { n: 0, freeShare: 0, meanFree: 0, forcedShare: 0, trapsPerMove: 0, decisions: 0, safeFirst: 0, pencils: 0 };
const kinds: Record<string, number> = {};
for (let l = 1; l <= 100; l++) {
  const lv = generateLevel(l);
  const b: Board = {
    title: `L${l}`, w: lv.width, h: lv.height, mask: lv.boardMask as string[] | undefined,
    arrows: lv.arrows, rubbers: lv.rubbers ?? [], holes: lv.holes ?? [],
    names: lv.arrows.map((a) => String.fromCharCode(65 + (a.id % 26))),
  };
  const p = profile(b);
  const moves = p.steps.length || 1;
  const sr = lv.arrows.length <= 18 ? search(b, 'current', 400_000) : undefined;
  totals.n++;
  totals.pencils += p.pencils;
  totals.freeShare += p.freeShare;
  totals.meanFree += p.meanFree;
  totals.forcedShare += p.forced / moves;
  totals.trapsPerMove += p.traps / moves;
  if (sr) { totals.decisions += sr.decisionStates; totals.safeFirst += sr.safeFirstMoves[0] === sr.safeFirstMoves[1] ? 1 : 0; }
  for (const [k, v] of Object.entries(p.trapKinds)) kinds[k] = (kinds[k] ?? 0) + v;
  if (l <= 10 || l % 10 === 0) {
    rows.push(`L${String(l).padStart(3)}  pencils ${String(p.pencils).padStart(2)}  free/step ${p.meanFree.toFixed(1)}  free share ${(p.freeShare * 100).toFixed(0).padStart(3)}%  forced ${p.forced}/${moves}  traps/move ${(p.traps / moves).toFixed(2)}  depth ${p.depth}  ` +
      (sr ? `decision states ${sr.decisionStates}` : 'search skipped'));
  }
}
console.log(rows.join('\n'));
const n = totals.n;
console.log(`\nLevels 1–100: mean pencils ${(totals.pencils / n).toFixed(1)}; mean free moves per step ${(totals.meanFree / n).toFixed(2)}; ` +
  `free share ${(totals.freeShare / n * 100).toFixed(0)}%; forced steps ${(totals.forcedShare / n * 100).toFixed(0)}%; ` +
  `plausible traps per move ${(totals.trapsPerMove / n).toFixed(2)}.`);
console.log(`Reachable states where a successful move can lose: ${totals.decisions} (over every searched level).`);
console.log(`Levels where every successful first move is safe: ${totals.safeFirst}.`);
console.log('Trap kinds over all steps:', kinds);
