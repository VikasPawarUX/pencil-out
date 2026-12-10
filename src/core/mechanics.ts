import { GENERATOR_VERSION, SPECIAL_MECHANICS_GENERATOR_VERSION, STRATEGY_GENERATOR_VERSION, MECHANIC_AMOUNTS, MECHANIC_MILESTONES, themeIndexForLevel } from '../config';
import { analyzePuzzle } from './analysis';
import { diversityIssues, generateClassic, levelSeed, noRepeatIndex } from './generator';
import { composition } from './shapes';
import { countBends, puzzleGeometryErrors } from './grid';
import { RUBBER_ID_BASE, buildOcc, endsOf, isRubberId, legalMoves, memberCheck, oriented, rubberCells, tapeAnchor, tipRay } from './moves';
import { Rng } from './rng';
import { solve } from './solver';
import { MECHANIC_TUTORIALS } from './tutorialLevels';
import { STRATEGY_LEVELS } from './strategyLevels';
import { ArrowDef, Cell, LevelData, Mechanic, PuzzleStructure, Rubber } from './types';

/**
 * Generator v4: special mechanics (double-headed pencils, rubbers, taped
 * pairs) on top of the frozen v3 boards.
 *
 * Elements are placed with intent, never at random: every candidate is scored
 * by what it does to the puzzle (a trap end on a double-headed pencil, a
 * rubber right in front of a tip, a taped pair whose pencils open up at
 * different times) and accepted only if the solver, using the same move
 * rules as gameplay (core/moves), still solves the board. Every choice runs
 * on a seeded Rng with fixed iteration orders, so every device builds the
 * same level.
 */

const ORDER: Mechanic[] = ['double', 'rubber', 'tape'];

/**
 * Dev-only switches (debug panel): turn a mechanic off to compare levels
 * with and without it. Always all on in production (nothing writes them).
 */
export const mechanicSwitches: Record<Mechanic, boolean> = { double: true, rubber: true, tape: true };

/** The mechanic a level introduces with a hand-made tutorial board, if any. */
export function mechanicTutorialAt(level: number): Mechanic | null {
  return ORDER.find((m) => MECHANIC_MILESTONES[m].intro === level) ?? null;
}

/** Mechanics a level is planned to feature (empty = a classic level). */
export function mechanicsFor(level: number, version = GENERATOR_VERSION): Mechanic[] {
  const strategyMechanics = version >= STRATEGY_GENERATOR_VERSION ? STRATEGY_LEVELS[level]?.mechanics : undefined;
  if (strategyMechanics) return [...strategyMechanics];
  const M = MECHANIC_MILESTONES;
  const intro = mechanicTutorialAt(level);
  if (intro) return [intro];
  for (const m of ORDER) {
    if (level > M[m].intro && level <= M[m].exploreTo) return level - M[m].intro === M.exploreClassicAt ? [] : [m];
  }
  if (level < M.pairsFrom) return [];
  if (noRepeatIndex(level, 10, 'mech-classic') < Math.round(M.classicShare * 10)) return [];
  const [d, r, t] = ORDER;
  const options: Mechanic[][] =
    level >= M.allFrom ? [[d], [r], [t], [d, r], [d, t], [r, t], [d, r, t], [d, r, t]] : [[d, r], [d, t], [r, t]];
  return options[noRepeatIndex(level, options.length, 'mech-set')];
}

const clone = (arrows: ArrowDef[]): ArrowDef[] => arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) }));

/** Generator v4 entry point (generateLevel dispatches here). */
export function generateLevelV4(
  level: number,
  seedOffset = 0,
  plannedMechanics = mechanicsFor(level, SPECIAL_MECHANICS_GENERATOR_VERSION),
  structure?: PuzzleStructure,
  tighten?: number,
): LevelData {
  const intro = mechanicTutorialAt(level);
  if (intro && mechanicSwitches[intro]) return tutorialLevel(level, intro);
  const base = generateClassic(level, seedOffset, structure, tighten);
  const plan = plannedMechanics.filter((m) => mechanicSwitches[m]);
  const out: LevelData = { ...base, generatorVersion: SPECIAL_MECHANICS_GENERATOR_VERSION };
  if (!plan.length) return out;
  // A few seeded variants, first acceptable one wins: solvable, valid, and
  // (like the classic generator) never a pure one-way corridor on a big board.
  let built: Board | null = null;
  let m: ReturnType<typeof analyzePuzzle> | null = null;
  for (let variant = 0; variant < 4 && !built; variant++) {
    const b = addMechanics(level, base, plan, variant);
    const a = analyzePuzzle(base.width, base.height, b.arrows, b.rubbers);
    const corridor = b.arrows.length >= 10 && a.forcedShare >= 1 && base.metrics.forcedShare < 1;
    if (a.solvable && !corridor && !puzzleGeometryErrors(base.width, base.height, b.arrows, b.rubbers).length) {
      built = b;
      m = a;
    }
  }
  if (!built || !m) {
    // Deterministic, validated fallback (rare: 4 of the first 1,000 levels): the classic board.
    return { ...out, mechanicNotes: ['mechanics dropped (fallback)'] };
  }
  const { solvable: _s, cycle: _c, ...metrics } = m;
  const sp = metrics.special;
  const placed = ORDER.filter((k) => (k === 'double' ? sp.double : k === 'rubber' ? sp.rubber : sp.tape) > 0);
  return {
    ...out,
    arrows: built.arrows,
    rubbers: built.rubbers.length ? built.rubbers : undefined,
    mechanics: placed.length ? placed : undefined,
    mechanicNotes: built.misses.length ? built.misses : undefined,
    metrics,
    validation: base.profile === 'tutorial' ? [] : diversityIssues(base.profile, built.arrows.length, metrics.composition),
  };
}

function tutorialLevel(level: number, mech: Mechanic): LevelData {
  const t = MECHANIC_TUTORIALS[mech];
  const arrows = clone(t.arrows);
  const rubbers = (t.rubbers ?? []).map((r) => ({ ...r }));
  const { solvable: _s, cycle: _c, ...metrics } = analyzePuzzle(t.width, t.height, arrows, rubbers);
  return {
    level,
    width: t.width,
    height: t.height,
    arrows,
    rubbers: rubbers.length ? rubbers : undefined,
    themeIndex: themeIndexForLevel(level),
    tier: 'Tutorial',
    profile: 'tutorial',
    plannedStructure: 'chain',
    seed: 0,
    attempt: 0,
    attempts: 0,
    fallback: false,
    generatorVersion: SPECIAL_MECHANICS_GENERATOR_VERSION,
    metrics,
    validation: [],
    mechanics: [mech],
  };
}

// ------------------------------------------------------------------ placement

interface Board {
  w: number;
  h: number;
  profile: LevelData['profile'];
  /** Variety rules the classic board already passed (changes must keep them). */
  rulesOk: boolean;
  /**
   * How much a new opening or a lost dependency step costs a candidate:
   * hard boards must keep their few openings and deep chains.
   */
  strict: number;
  arrows: ArrowDef[];
  rubbers: Rubber[];
  misses: string[];
}

function addMechanics(level: number, base: LevelData, plan: Mechanic[], variant = 0): Board {
  const rng = new Rng(levelSeed(level, 7000 + variant, SPECIAL_MECHANICS_GENERATOR_VERSION));
  const b: Board = {
    w: base.width,
    h: base.height,
    profile: base.profile,
    rulesOk: (base.validation ?? []).length === 0,
    strict: base.profile === 'master' || base.profile === 'expert' ? 3 : base.profile === 'hard' ? 2 : 1,
    arrows: clone(base.arrows),
    rubbers: [],
    misses: [],
  };
  const n = b.arrows.length;
  // Tape first (it needs plain pencils side by side, and may turn one round),
  // then rubbers (they may turn a pencil double-headed to have a tip to
  // block), then double-headed pencils.
  if (plan.includes('tape') && makeTapes(b, rng, MECHANIC_AMOUNTS.tape(n)) === 0) b.misses.push('missing tape');
  if (plan.includes('rubber') && placeRubbers(b, rng, MECHANIC_AMOUNTS.rubber(n)) === 0) b.misses.push('missing rubber');
  if (plan.includes('double')) {
    const have = b.arrows.filter((a) => a.double).length;
    const want = MECHANIC_AMOUNTS.double(n);
    if (have < want && makeDoubles(b, rng, want - have) === 0 && have === 0) b.misses.push('missing double');
  }
  return b;
}

const solvable = (b: Board, arrows: ArrowDef[], rubbers: Rubber[]): boolean => solve(b.w, b.h, arrows, rubbers).solvable;

/** Pencils (or pairs) with a clear move at the start. */
const openings = (b: Board, arrows: ArrowDef[], rubbers: Rubber[]): number =>
  new Set(legalMoves(b.w, b.h, buildOcc(b.w, b.h, arrows, rubbers), new Map(arrows.map((a) => [a.id, a]))).map((m) => m.id)).size;

/** A change may not break shape or direction variety rules the board passed. */
const keepsRules = (b: Board, arrows: ArrowDef[]): boolean =>
  !b.rulesOk || b.profile === 'tutorial' || diversityIssues(b.profile, arrows.length, composition(arrows)).length === 0;

/** Can `a` become double-headed (its back tip must not point into its own body)? */
function canDouble(b: Board, a: ArrowDef): boolean {
  if (a.double || a.tape !== undefined || a.cells.length < 2) return false;
  const own = new Set(a.cells.map((c) => c.y * b.w + c.x));
  return tipRay(b.w, b.h, a, 1).every((c) => !own.has(c.y * b.w + c.x));
}

/**
 * Long enough to read as two separate ends: at least DOUBLE_MIN_CELLS cells,
 * with the two tips DOUBLE_MIN_TIP_GAP or more cells apart (so no short
 * stubs, and no U whose two faces sit side by side).
 */
export const DOUBLE_MIN_CELLS = 4;
export const DOUBLE_MIN_TIP_GAP = 3;
export function doubleFits(a: ArrowDef): boolean {
  const f = a.cells[0];
  const l = a.cells[a.cells.length - 1];
  return a.cells.length >= DOUBLE_MIN_CELLS && Math.abs(f.x - l.x) + Math.abs(f.y - l.y) >= DOUBLE_MIN_TIP_GAP;
}

/** Can `a` become double-headed: reversible (see canDouble) and long enough. */
const canMakeDouble = (b: Board, a: ArrowDef): boolean => doubleFits(a) && canDouble(b, a);

/** Every pencil keeps at least one end that no rubber blocks (taped pencils: the head). */
function rubbersLeaveAWayOut(b: Board, arrows: ArrowDef[], rubberSet: Set<number>): boolean {
  for (const a of arrows) {
    const ends = endsOf(a);
    if (!ends.some((e) => tipRay(b.w, b.h, a, e).every((c) => !rubberSet.has(c.y * b.w + c.x)))) return false;
  }
  return true;
}

const RUBBER_SHAPES: [number, number][] = [
  [2, 1],
  [1, 2],
  [2, 2],
  [1, 1],
];

/**
 * Rubbers that matter: each one sits within three cells of a tip of a
 * double-headed pencil (turning a pencil double-headed for it if needed), so
 * that end is closed for good and the player has to use the other one. A
 * rubber can never sit in a single-headed pencil's path: it would be stuck.
 * Where no free cell is in reach, a short pencil in front of the tip gives
 * its place to the rubber. Returns how many were placed.
 */
function placeRubbers(b: Board, rng: Rng, count: number): number {
  let placed = 0;
  for (let k = 0; k < count; k++) {
    type Cand = { score: number; arrows: ArrowDef[]; rubber: Rubber };
    let ranked: (Cand & { final: number; dOpen: number })[] = [];
    // First within three cells of a tip; only if nothing fits, a relaxed
    // pass (anywhere along the tip's path, a short pencil may make room).
    for (const relaxed of [false, true]) {
      if (ranked.length) break;
      const cands: Cand[] = [];
      const occ = buildOcc(b.w, b.h, b.arrows, b.rubbers);
      const rubberCellsNow = new Set<number>();
      for (const r of b.rubbers) for (const c of rubberCells(r)) rubberCellsNow.add(c.y * b.w + c.x);
      const id = RUBBER_ID_BASE + b.rubbers.length;
      for (const a of b.arrows) {
        if (!a.double && !canMakeDouble(b, a)) continue;
        for (const end of [0, 1] as const) {
          const other = (1 - end) as 0 | 1;
          const ray = tipRay(b.w, b.h, a, end);
          if (ray.some((c) => rubberCellsNow.has(c.y * b.w + c.x))) continue; // already blocked
          if (tipRay(b.w, b.h, a, other).some((c) => rubberCellsNow.has(c.y * b.w + c.x))) continue;
          let replace: ArrowDef | null = null;
          for (let i = 0; i < Math.min(relaxed ? ray.length : 3, ray.length); i++) {
            const cell = ray[i];
            const v = occ[cell.y * b.w + cell.x];
            if (v !== -1 && v !== (replace as ArrowDef | null)?.id) {
              const q: ArrowDef | undefined = b.arrows.find((x) => x.id === v);
              // Only the first pencil in the way, short and plain, may give way
              // (normally only right at the tip; the relaxed pass looks further).
              if (!replace && (i === 0 || relaxed) && q && q.cells.length <= 3 && q.tape === undefined && !q.double && b.arrows.length > (relaxed ? 4 : 5)) replace = q;
              else break;
            }
            const freeCell = (c: Cell) => {
              if (c.x < 0 || c.y < 0 || c.x >= b.w || c.y >= b.h) return false;
              const o = occ[c.y * b.w + c.x];
              return o === -1 || (replace !== null && o === replace.id);
            };
            for (const [rw, rh] of RUBBER_SHAPES) {
              for (let ox = 0; ox < rw; ox++) {
                for (let oy = 0; oy < rh; oy++) {
                  const r: Rubber = { id, x: cell.x - ox, y: cell.y - oy, w: rw, h: rh };
                  const cells = rubberCells(r);
                  if (!cells.every(freeCell)) continue;
                  const set = new Set(rubberCellsNow);
                  for (const c of cells) set.add(c.y * b.w + c.x);
                  const arrows = b.arrows.filter((x) => x !== replace).map((x) => (x.id === a.id && !x.double ? { ...x, double: true } : x));
                  if (!rubbersLeaveAWayOut(b, arrows, set)) continue;
                  // The pencil's other end must stay a real way out.
                  const da = arrows.find((x) => x.id === a.id)!;
                  if (tipRay(b.w, b.h, da, other).some((c) => set.has(c.y * b.w + c.x))) continue;
                  let near = 0;
                  const seen = new Set<number>();
                  for (const c of cells) {
                    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                      const x = c.x + dx;
                      const y = c.y + dy;
                      if (x < 0 || y < 0 || x >= b.w || y >= b.h) continue;
                      const o = occ[y * b.w + x];
                      if (o !== -1 && !isRubberId(o) && o !== replace?.id && !seen.has(o)) {
                        seen.add(o);
                        near++;
                      }
                    }
                  }
                  const score =
                    6 - i * 1.5 + Math.min(4, cells.length) * 0.4 + Math.min(4, near) * 0.3 + (end === 0 ? 1 : 0.5) - (replace ? 1.5 : 0) - (a.double ? 0 : 0.2) + rng.next() * 0.3;
                  cands.push({ score, arrows, rubber: r });
                }
              }
            }
            // Normally a rubber takes the place of the pencil it replaces;
          // the relaxed pass may also put it further along that path.
          if (replace && !relaxed) break;
          }
        }
      }
      cands.sort((x, y) => y.score - x.score);
      // Re-rank the best few by what they do to the puzzle: new openings and
      // lost dependency steps cost more on harder boards.
      const open0 = openings(b, b.arrows, b.rubbers);
      const waves0 = solve(b.w, b.h, b.arrows, b.rubbers).waves.length;
      for (const c of cands.slice(0, 30)) {
        if (c.arrows.length !== b.arrows.length && !keepsRules(b, c.arrows)) continue;
        const rubbers = [...b.rubbers, c.rubber];
        // Every rubber must still be the first thing some tip runs into.
        const occN = buildOcc(b.w, b.h, c.arrows, rubbers);
        const firstHits = new Set<number>();
        for (const x of c.arrows) if (x.double) for (const e of [0, 1] as const) firstHits.add(memberCheck(b.w, b.h, occN, x, e).blockerId);
        if (!rubbers.every((r) => firstHits.has(r.id))) continue;
        const res = solve(b.w, b.h, c.arrows, rubbers);
        if (!res.solvable) continue;
        const dOpen = openings(b, c.arrows, rubbers) - open0;
        const lost = Math.max(0, waves0 - res.waves.length);
        // The relaxed pass is a last resort: on hard boards it may not open the puzzle up.
        if (relaxed && b.strict >= 2 && dOpen > 0) continue;
        ranked.push({ ...c, dOpen, final: c.score - b.strict * (Math.max(0, dOpen) * 1.5 + lost * 1.2) });
      }
    }
    ranked.sort((x, y) => y.final - x.final);
    // Hard boards: a spot that adds no opening wins whenever there is one.
    if (b.strict >= 2 && ranked.some((c) => c.dOpen <= 0)) ranked = ranked.filter((c) => c.dOpen <= 0);
    let ok = false;
    for (const c of ranked.slice(0, 1)) {
      b.arrows = c.arrows;
      b.rubbers.push(c.rubber);
      placed++;
      ok = true;
      break;
    }
    if (!ok) break;
  }
  return placed;
}

/**
 * Double-headed pencils that give the player a real decision: preferably one
 * tip blocked while the other is the way out (a wrong tap costs a heart), and
 * never ones whose extra exit flattens the puzzle's dependency chain.
 */
function makeDoubles(b: Board, rng: Rng, count: number): number {
  let made = 0;
  for (let k = 0; k < count; k++) {
    const before = solve(b.w, b.h, b.arrows, b.rubbers).waves.length;
    const occ = buildOcc(b.w, b.h, b.arrows, b.rubbers);
    let best: { score: number; id: number } | null = null;
    for (const a of b.arrows) {
      if (!canMakeDouble(b, a)) continue;
      const d = { ...a, double: true };
      const m0 = memberCheck(b.w, b.h, occ, d, 0);
      const m1 = memberCheck(b.w, b.h, occ, d, 1);
      let score = 0;
      if (isRubberId(m0.blockerId) || isRubberId(m1.blockerId)) score += 4;
      else if (m0.free !== m1.free) score += 4;
      else if (m0.free && m1.free) score -= 3;
      else score += 1;
      if (countBends(a) > 0) score += 0.8; // curved pencils stay the star of the show
      if (a.cells.length >= 3) score += 0.3;
      // Don't let the extra exit flatten the puzzle: a back tip that opens
      // a new way out at the start, or shortens the chain, costs more on
      // harder boards (a trap on an end that was already the way out is best).
      const arrows = b.arrows.map((x) => (x.id === a.id ? d : x));
      const after = solve(b.w, b.h, arrows, b.rubbers).waves.length;
      score -= Math.max(0, before - after) * 1.2 * b.strict;
      if (!m0.free && m1.free) score -= 2.5 * b.strict;
      // Spread them out: not right next to another double-headed pencil.
      if (b.arrows.some((x) => x.double && x.cells.some((c) => a.cells.some((e) => Math.abs(c.x - e.x) + Math.abs(c.y - e.y) === 1)))) score -= 1;
      score += rng.next() * 0.3;
      if (!best || score > best.score) best = { score, id: a.id };
    }
    if (!best) break;
    b.arrows = b.arrows.map((x) => (x.id === best!.id ? { ...x, double: true } : x));
    made++;
  }
  return made;
}

/**
 * Taped pairs: two neighbouring pencils facing the same way (one may be
 * turned round to match), taped where the tape covers neither face nor tip.
 * Preferred: pairs whose pencils would open up at different times on their
 * own, so the tape creates a new dependency.
 */
function makeTapes(b: Board, rng: Rng, count: number): number {
  let made = 0;
  for (let k = 0; k < count; k++) {
    const res = solve(b.w, b.h, b.arrows, b.rubbers);
    const wave = new Map<number, number>();
    res.waves.forEach((ids, i) => ids.forEach((id) => wave.set(id, i)));
    type Cand = { score: number; a: ArrowDef; b2: ArrowDef };
    const cands: Cand[] = [];
    const eligible = b.arrows.filter((a) => !a.double && a.tape === undefined);
    const rubberSet = new Set<number>();
    for (const r of b.rubbers) for (const c of rubberCells(r)) rubberSet.add(c.y * b.w + c.x);
    const turned = (x: ArrowDef): ArrowDef | null => {
      if (!canDouble(b, x)) return null; // reversible = its back end is a valid tip
      const { double: _d, ...rest } = oriented(x, 1);
      return rest;
    };
    for (let i = 0; i < eligible.length; i++) {
      for (let j = i + 1; j < eligible.length; j++) {
        // 0: as they are; 1: second one turned round; 2: first one turned round.
        for (const flipMode of [0, 1, 2]) {
          const flip = flipMode > 0;
          const a = flipMode === 2 ? turned(eligible[i]) : eligible[i];
          const raw = eligible[j];
          const q = flipMode === 1 ? turned(raw) : raw;
          if (!a || !q) continue;
          if (q.dir !== a.dir) continue;
          const anchor = tapeAnchor(a, q);
          if (!anchor) continue;
          const cellsA = new Set(a.cells.map((c) => c.y * b.w + c.x));
          const cellsQ = new Set(q.cells.map((c) => c.y * b.w + c.x));
          const rayA = tipRay(b.w, b.h, a, 0);
          const rayQ = tipRay(b.w, b.h, q, 0);
          // Each must not drive into its partner, and neither into a rubber.
          if (rayA.some((c) => cellsQ.has(c.y * b.w + c.x)) || rayQ.some((c) => cellsA.has(c.y * b.w + c.x))) continue;
          if ([...rayA, ...rayQ].some((c) => rubberSet.has(c.y * b.w + c.x))) continue;
          const wa = wave.get(a.id) ?? 0;
          const wq = wave.get(q.id) ?? 0;
          let score = anchor.score * 0.5;
          if (wa !== wq) score += 3 + Math.min(2, Math.abs(wa - wq)) * 0.5;
          else if (wa === 0) score -= 2;
          if (flip) score -= 0.7;
          score += rng.next() * 0.3;
          cands.push({ score, a, b2: q });
        }
      }
    }
    cands.sort((x, y) => y.score - x.score);
    let ok = false;
    for (const c of cands.slice(0, 40)) {
      const arrows = b.arrows.map((x) => (x.id === c.a.id ? { ...c.a, tape: c.b2.id } : x.id === c.b2.id ? { ...c.b2, tape: c.a.id } : x));
      if (puzzleGeometryErrors(b.w, b.h, arrows, b.rubbers).length) continue;
      if (!keepsRules(b, arrows)) continue;
      if (!solvable(b, arrows, b.rubbers)) continue;
      b.arrows = arrows;
      made++;
      ok = true;
      break;
    }
    if (!ok) break;
  }
  return made;
}
