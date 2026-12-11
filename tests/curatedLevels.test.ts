import { describe, expect, it } from 'vitest';
import { CURATED_GENERATOR_VERSION, EARLY_LEVELS_GENERATOR_VERSION, LEVEL_COUNT } from '../src/config';
import { boardPlacementErrors, tapedPortalConflicts } from '../src/core/boardLayout';
import { generateLevel, levelFingerprint } from '../src/core/generator';
import { puzzleGeometryErrors } from '../src/core/grid';
import { checkLevel } from '../src/core/levelCheck';
import { CURATED, curatedLevel } from '../src/levels/curated';
import { PuzzleState } from '../src/game/puzzleState';
import { PLAN } from '../scripts/curate/plan';
import { gateIssues, unlinkedMechanics } from '../scripts/curate/curate';
import { doubleFits } from '../src/core/mechanics';
import { campaignMechanicErrors, ghostLayoutErrors } from '../src/core/ghostLayout';

const levels = CURATED.map((c) => curatedLevel(c.level)!);
const reports = levels.map((l) => checkLevel(l));
const generated = (i: number) => !CURATED[i].hand;
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('curated levels 1-100 (generator v7)', () => {
  it('are exactly levels 1 to 100, built from the plan', () => {
    expect(LEVEL_COUNT).toBe(CURATED.length);
    expect(CURATED.map((c) => c.level)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(PLAN.map((s) => s.level)).toEqual(CURATED.map((c) => c.level));
    CURATED.forEach((c, i) => expect(c.idea).toBe(PLAN[i].idea));
  });

  it('have valid geometry, inside the board paper, with holes on empty cells', () => {
    for (const l of levels) {
      expect(puzzleGeometryErrors(l.width, l.height, l.arrows, l.rubbers), `level ${l.level}`).toEqual([]);
      expect(boardPlacementErrors(l), `level ${l.level}`).toEqual([]);
      expect(tapedPortalConflicts(l), `level ${l.level}`).toEqual([]);
      const taken = new Set([...l.arrows.flatMap((a) => a.cells), ...(l.rubbers ?? []).flatMap((r) => [{ x: r.x, y: r.y }])].map((c) => `${c.x},${c.y}`));
      const holeCells = (l.holes ?? []).flatMap((h) => [h.entrance, h.exit]).map((c) => `${c.x},${c.y}`);
      expect(new Set(holeCells).size, `level ${l.level}`).toBe(holeCells.length);
      for (const c of holeCells) expect(taken.has(c), `level ${l.level} hole at ${c}`).toBe(false);
    }
  });

  it('are all winnable, checked exactly over every reachable position', () => {
    reports.forEach((r, i) => {
      expect(r.overBudget, `level ${i + 1}`).toBe(false);
      expect(r.solvable, `level ${i + 1}`).toBe(true);
      expect(r.startSafe, `level ${i + 1}`).toBeGreaterThanOrEqual(1);
    });
  });

  it('pass every quality gate: each rubber, hole, double and tape matters; no tapping at random', () => {
    const failing = levels.map((l, i) => (generated(i) ? [l.level, gateIssues(reports[i], l, PLAN[i])] as const : null))
      .filter((x): x is readonly [number, string[]] => !!x && x[1].length > 0);
    expect(failing).toEqual([]);
  });

  it('play through in the game: following safe moves always wins, and a losing move is caught', () => {
    for (const l of levels) {
      const st = new PuzzleState(l);
      let guard = 0;
      while (!st.won && guard++ < 50) {
        const m = st.safeMoves()[0];
        expect(m, `level ${l.level}`).toBeDefined();
        expect(st.tap(m.id, m.end).kind, `level ${l.level}`).toBe('escape');
        expect(st.stuck, `level ${l.level}`).toBe(false);
      }
      expect(st.won, `level ${l.level}`).toBe(true);
    }
    // Wherever the check found a losing clear move, the game sees it as one too.
    let checked = 0;
    levels.forEach((l, i) => {
      if (!reports[i].startTraps) return;
      const st = new PuzzleState(l);
      const safe = new Set(st.safeMoves().map((m) => `${m.id}:${m.end}`));
      const trap = st.freeMoves().find((m) => !safe.has(`${m.id}:${m.end}`))!;
      st.tap(trap.id, trap.end);
      expect(st.stuck, `level ${l.level}`).toBe(true);
      checked++;
    });
    expect(checked).toBeGreaterThan(10);
  });

  it('teach each mechanic on its own level before it appears anywhere else', () => {
    const first = (has: (i: number) => boolean) => levels.findIndex((_, i) => has(i)) + 1;
    expect(first((i) => levels[i].arrows.some((a) => a.double))).toBe(3);
    expect(first((i) => (levels[i].rubbers ?? []).length > 0)).toBe(6);
    expect(first((i) => (levels[i].holes ?? []).length > 0)).toBe(10);
    expect(first((i) => levels[i].arrows.some((a) => a.tape !== undefined))).toBe(15);
    expect(first((i) => levels[i].arrows.some((a) => a.ghostFrom !== undefined))).toBe(20);
    expect(levels[19].profile).toBe('tutorial');
    levels.forEach((l, i) => expect(campaignMechanicErrors(l, reports[i].usage), `Level ${l.level}`).toEqual([]));
    expect(CURATED.filter((c) => c.hand).map((c) => c.level)).toEqual([1, 2, 3, 6, 10, 15]);
  });

  it('spreads portal and ghost combinations across the campaign', () => {
    const combined = levels.filter((level) => level.level > 20 && level.holes?.length &&
      level.arrows.some((a) => a.ghostFrom !== undefined));
    expect(combined.length).toBeGreaterThanOrEqual(20);
    for (const start of [21, 41, 61, 81]) {
      expect(combined.filter(({ level }) => level >= start && level < start + 20).length).toBeGreaterThanOrEqual(4);
    }
    // Ghost pairs follow the plan, every ghost matters, and levels without holes rely on one.
    PLAN.filter((s) => s.level > 20).forEach((s) => {
      expect(levels[s.level - 1].arrows.filter((a) => a.ghostFrom !== undefined), `level ${s.level}`).toHaveLength(s.ghosts);
    });
  });

  it('never uses a ghost as decoration: each one waits for its stuck match or blocks another pencil', () => {
    levels.forEach((l, i) => l.arrows.forEach((a, k) => {
      if (a.ghostFrom !== undefined) expect(reports[i].usage.ghostMatters[k], `level ${l.level} ghost ${a.id}`).toBe(true);
    }));
    // Two ghosts on a level are there to chain (one match waits for the other ghost) or to share the work with doubles.
    PLAN.filter((s) => s.ghosts >= 2).forEach((s) => {
      expect(reports[s.level - 1].interactions.some((x) => x === 'GG' || x === 'DG'), `level ${s.level}`).toBe(true);
    });
  });

  it('keeps the Level 20 ghost solid but immobile until its matching pencil escapes', () => {
    const level = levels[19];
    const ghost = level.arrows.find((a) => a.ghostFrom !== undefined)!;
    const state = new PuzzleState(level);
    expect(state.grid.get(ghost.cells[0].x, ghost.cells[0].y)).toBe(ghost.id);
    expect(state.safeMoves().some((m) => m.id === ghost.id)).toBe(false);
    expect(state.tap(ghost.id).kind).toBe('ignored');
    expect(state.hearts).toBe(3);
    expect(state.tap(ghost.ghostFrom!).kind).toBe('escape');
    expect(state.safeMoves().some((m) => m.id === ghost.id)).toBe(true);
    expect(state.tap(ghost.id).kind).toBe('escape');
  });

  it('rejects a ghost paired with a ghost, a taped pencil, or a double-headed pencil', () => {
    const arrows = levels[19].arrows;
    const ghost = arrows.find((a) => a.ghostFrom !== undefined)!;
    const invalidOwners = [{ ghostFrom: ghost.id }, { tape: 99 }, { double: true }];
    for (const invalid of invalidOwners) {
      expect(ghostLayoutErrors(arrows.map((a) => a.id === ghost.ghostFrom ? { ...a, ...invalid } : a))).not.toEqual([]);
    }
  });

  it('make mechanics work on each other: every level shows its planned interactions, and no mechanic is just decoration', () => {
    PLAN.forEach((s, i) => {
      for (const f of s.focus) expect(reports[i].interactions, `level ${s.level}`).toContain(f);
      if (!s.hand) expect(unlinkedMechanics(reports[i], s), `level ${s.level}`).toEqual([]);
    });
    // Each level after a teaching level explores something: no two neighbours share the same recipe and focus.
    for (let i = 1; i < 100; i++) {
      const a = PLAN[i - 1];
      const b = PLAN[i];
      if (a.hand || b.hand) continue;
      const key = (s: typeof a) => `${s.doubles}${s.rubbers}${s.tapes}${s.holes}|${s.focus.join(',')}`;
      expect(key(a), `levels ${a.level} and ${b.level}`).not.toBe(key(b));
    }
    // From 16 every mechanic is in play, and the combined levels use all of them in different mixes.
    const mixes = new Set(PLAN.filter((s) => s.level >= 16 && !s.hand).map((s) => `${+!!s.doubles}${+!!s.rubbers}${+!!s.tapes}${+!!s.holes}`));
    expect(mixes.size).toBeGreaterThanOrEqual(8);
  });

  it('never leave a gap inside the board: every cut-out touches the edge', () => {
    for (const l of levels) {
      const mask = l.boardMask;
      if (!mask) continue;
      const w = l.width;
      const h = l.height;
      const off = (x: number, y: number) => mask[y][x] === '.';
      // Flood the cut-out cells from the board's edge; any left over are enclosed.
      const seen = new Set<number>();
      const stack: [number, number][] = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && off(x, y)) stack.push([x, y]);
      while (stack.length) {
        const [x, y] = stack.pop()!;
        if (seen.has(y * w + x)) continue;
        seen.add(y * w + x);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && off(nx, ny) && !seen.has(ny * w + nx)) stack.push([nx, ny]);
        }
      }
      const enclosed: string[] = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (off(x, y) && !seen.has(y * w + x)) enclosed.push(`${x},${y}`);
      expect(enclosed, `level ${l.level}`).toEqual([]);
    }
  });

  it('make every double-headed pencil long enough to read: 4+ cells with tips 3+ apart', () => {
    for (const l of levels) for (const a of l.arrows) if (a.double) expect(doubleFits(a), `level ${l.level} pencil ${a.id}`).toBe(true);
  });

  it('keep difficulty out of size: compact boards and short pencils throughout', () => {
    for (const l of levels) {
      expect(l.width * l.height, `level ${l.level}`).toBeLessThanOrEqual(64);
      expect(l.arrows.length, `level ${l.level}`).toBeLessThanOrEqual(12);
      for (const a of l.arrows) expect(a.cells.length, `level ${l.level}`).toBeLessThanOrEqual(4);
    }
  });

  it('use one-use, two-way holes on every level with holes, and real decisions after level 40', () => {
    for (const l of levels) {
      const has = (l.holes ?? []).length > 0;
      expect(!!l.oneUseHoles, `level ${l.level}`).toBe(has);
      expect(!!l.twoWayHoles, `level ${l.level}`).toBe(has);
    }
    PLAN.forEach((s, i) => {
      if (s.traps) expect(reports[i].trapPositions, `level ${s.level}`).toBeGreaterThanOrEqual(s.traps);
    });
    // Most hole levels from 41 hold a clear move that would lose.
    const late = PLAN.filter((s) => s.level > 40 && s.holes > 0);
    expect(late.filter((s) => reports[s.level - 1].trapPositions > 0).length / late.length).toBeGreaterThan(0.85);
  });

  it('get harder steadily, with breathers and no sudden spikes', () => {
    const think = reports.map((r) => r.thinking);
    const band = (a: number, b: number) => avg(think.slice(a - 1, b).filter((_, k) => generated(a - 1 + k)));
    expect(band(5, 24)).toBeLessThan(band(25, 49));
    expect(band(25, 49)).toBeLessThan(band(50, 74));
    expect(band(50, 74)).toBeLessThan(band(75, 100));
    for (let i = 4; i < 100; i++) {
      if (!generated(i)) continue;
      const before = [];
      for (let k = i - 1; k >= 0 && before.length < 4; k--) if (generated(k) && !CURATED[k].breather) before.push(think[k]);
      // A level is never far harder than the hardest of the last few (no difficulty wall).
      if (before.length) expect(think[i], `level ${i + 1}`).toBeLessThanOrEqual(Math.max(...before) * 1.35 + 1);
      // Breathers are easier than the levels around them.
      if (CURATED[i].breather) expect(think[i], `level ${i + 1}`).toBeLessThan(avg([think[i - 1], think[i + 1]]));
    }
  });

  it('vary from level to level: board, shape and contents', () => {
    const fps = levels.map((l) => levelFingerprint(l));
    expect(new Set(fps).size).toBe(100);
    for (let i = 5; i < 100; i++) {
      const a = PLAN[i - 1];
      const b = PLAN[i];
      if (a.hand || b.hand) continue;
      expect(`${a.w}x${a.h} ${a.shape}`, `levels ${i} and ${i + 1}`).not.toBe(`${b.w}x${b.h} ${b.shape}`);
    }
    // Plenty of shaped boards, and every shape used.
    expect(new Set(PLAN.filter((s) => !s.hand).map((s) => s.shape)).size).toBe(9);
    expect(levels.filter((l) => l.boardMask).length).toBeGreaterThan(50);
  });

  it('carry no time goal: stars come from hearts only', () => {
    for (const c of CURATED) expect('targetTime' in c, `level ${c.level}`).toBe(false);
  });

  it('are what generateLevel serves, and later levels keep their v6 layouts', () => {
    for (const n of [1, 10, 36, 50, 100]) {
      const l = generateLevel(n);
      expect(l.generatorVersion).toBe(CURATED_GENERATOR_VERSION);
      expect(levelFingerprint(l)).toBe(levelFingerprint(levels[n - 1]));
    }
    for (const n of [101, 150, 400]) {
      expect(levelFingerprint(generateLevel(n))).toBe(levelFingerprint(generateLevel(n, EARLY_LEVELS_GENERATOR_VERSION)));
    }
  });
});
