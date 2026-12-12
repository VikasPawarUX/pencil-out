/**
 * Checks every example puzzle with the exact solver and prints the facts the
 * proposal quotes. Run: npx vite-node research/verifyExamples.ts [id]
 */
import { EXAMPLES } from './examples';
import { apply, ascii, build, classify, freeLabels, initial, label, profile, search, tipRayStraightBlocked, type Rules } from './puzzleLab';

const only = process.argv[2];
let failures = 0;
for (const ex of EXAMPLES) {
  if (only && ex.id !== only) continue;
  const b = build(ex.spec);
  const s0 = initial(b);
  console.log(`\n=== ${ex.id} ${b.title} (${b.w}x${b.h}, rules: ${ex.rules}) ===`);
  console.log(ascii(b));
  console.log('Free at start:', freeLabels(b).join(', ') || 'none');
  const disguised = classify(b, s0).filter((c) => c.free && tipRayStraightBlocked(b, s0, c.act)).map((c) => label(b, c.act));
  if (disguised.length) console.log('Free but looks blocked (straight line hits something; a hole saves it):', disguised.join(', '));
  const traps = classify(b, s0).filter((c) => !c.free && c.traps.length);
  if (traps.length) console.log('Blocked but tempting:', traps.map((c) => `${label(b, c.act)} [${c.traps.join('+')}]`).join(', '));
  const rulesToCheck: Rules[] = ex.rules === 'current' ? ['current'] : ['current', ex.rules];
  for (const r of rulesToCheck) {
    const res = search(b, r);
    console.log(`[${r}] solvable ${res.solvable}; states ${res.states}; dead-end states ${res.deadStates}; ` +
      `decision states ${res.decisionStates}; safe first moves ${res.safeFirstMoves[0]}/${res.safeFirstMoves[1]}`);
    if (res.solvable) {
      // Replay the solution with names.
      let s = s0;
      const names: string[] = [];
      for (const act of res.solution) { names.push(label(b, act, s)); s = apply(b, s, act, r)!; }
      console.log(`[${r}] solution: ${names.join(' → ')}`);
    }
    if (r === ex.rules && !res.solvable) { failures++; console.log('!! not solvable under its own rules'); }
  }
  if (ex.rules === 'current') {
    const p = profile(b);
    console.log(`profile: free moves per step ${p.meanFree.toFixed(2)}, forced ${p.forced}/${p.steps.length}, traps ${p.traps}, waves ${p.depth}, scan-to-find ${p.meanScan.toFixed(1)} cells`);
  } else {
    // Show what a losing first move does.
    const firsts = freeLabels(b);
    for (const act of classify(b, s0).filter((c) => c.free).map((c) => c.act)) {
      const to = apply(b, s0, act, ex.rules)!;
      const res = search({ ...b, arrows: [...to.arrows.values()], holes: to.holes }, ex.rules);
      console.log(`  first move ${label(b, act)} → ${res.solvable ? 'still winnable' : 'LOST (no way to finish)'}`);
    }
    void firsts;
  }
}
if (failures) { console.log(`\n${failures} example(s) failed`); process.exit(1); }
