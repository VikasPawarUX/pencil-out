import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION, MAX_HEARTS, MECHANIC_MILESTONES } from '../src/config';
import { generateLevel, levelFingerprint } from '../src/core/generator';
import { doubleFits, mechanicTutorialAt, mechanicsFor } from '../src/core/mechanics';
import { RUBBER_ID_BASE, buildOcc, endsOf, groupOf, isRubberId, memberCheck, rubberCells, tapeAnchor, tipRay } from '../src/core/moves';
import { Rng } from '../src/core/rng';
import { solve } from '../src/core/solver';
import { LevelData } from '../src/core/types';
import { complexityTargetTime } from '../src/game/rating';
import { PuzzleState } from '../src/game/puzzleState';
import { SaveManager } from '../src/save/saveManager';

const N = 1000;
const levels: LevelData[] = [];
for (let l = 1; l <= N; l++) levels.push(generateLevel(l));
const special = levels.filter((l) => l.mechanics);
const M = MECHANIC_MILESTONES;

describe('progression', () => {
  it('keeps levels before the first milestone classic', () => {
    for (const lv of levels.slice(0, M.double.intro - 1)) {
      expect(lv.mechanics, `level ${lv.level}`).toBeUndefined();
      expect(lv.rubbers).toBeUndefined();
      expect(lv.arrows.some((a) => a.double || a.tape !== undefined)).toBe(false);
    }
  });

  it('introduces each mechanic on its own tutorial level, then explores it', () => {
    for (const m of ['double', 'rubber', 'tape'] as const) {
      const t = levels[M[m].intro - 1];
      expect(mechanicTutorialAt(t.level)).toBe(m);
      expect(t.mechanics).toContain(m);
      expect(t.profile).toBe('tutorial');
      for (let l = M[m].intro + 1; l <= M[m].exploreTo; l++) {
        const lv = levels[l - 1];
        if (l - M[m].intro === M.exploreClassicAt) expect(lv.mechanics, `classic breather ${l}`).toBeUndefined();
        else expect(lv.mechanics, `level ${l}`).toContain(m);
      }
    }
    // Double-headed pencils come before any taped pair, taped pairs only from their intro.
    expect(levels.slice(0, M.tape.intro - 1).some((l) => l.arrows.some((a) => a.tape !== undefined))).toBe(false);
    expect(levels.slice(0, M.rubber.intro - 1).some((l) => l.rubbers)).toBe(false);
  });

  it('combines at most two mechanics before allFrom, and all three later', () => {
    for (let l = M.pairsFrom; l < M.allFrom; l++) expect(mechanicsFor(l).length, `level ${l}`).toBeLessThanOrEqual(2);
    expect(levels.slice(M.allFrom - 1, 200).some((l) => (l.mechanics ?? []).length === 3)).toBe(true);
  });

  it('keeps a healthy share of classic levels', () => {
    const later = levels.slice(M.pairsFrom - 1);
    const classic = later.filter((l) => !l.mechanics).length / later.length;
    expect(classic).toBeGreaterThan(0.2);
    expect(classic).toBeLessThan(0.45);
  });

  it('places what it plans (a rare miss only where no valid spot exists)', () => {
    let planned = 0;
    let missed = 0;
    for (const lv of levels) {
      planned += mechanicsFor(lv.level).length;
      missed += (lv.mechanicNotes ?? []).length;
    }
    // Double-headed pencils need 4+ cells with tips 3+ apart, and rubbers
    // only go where they block such a pencil: some small boards have no spot.
    expect(missed / planned).toBeLessThan(0.04);
    // ...but never on a level meant to explore a mechanic.
    for (const m of ['double', 'rubber', 'tape'] as const) {
      for (let l = MECHANIC_MILESTONES[m].intro; l <= MECHANIC_MILESTONES[m].exploreTo; l++) expect(levels[l - 1].mechanicNotes, `level ${l}`).toBeUndefined();
    }
  });
});

describe('special elements', () => {
  it('double-headed pencils: both tips are valid ways out (never into their own body)', () => {
    for (const lv of special) {
      for (const a of lv.arrows.filter((x) => x.double)) {
        const own = new Set(a.cells.map((c) => `${c.x},${c.y}`));
        for (const e of [0, 1] as const) expect(tipRay(lv.width, lv.height, a, e).some((c) => own.has(`${c.x},${c.y}`)), `level ${lv.level}`).toBe(false);
        expect(doubleFits(a), `level ${lv.level} pencil ${a.id}: tips too close`).toBe(true);
        expect(a.tape).toBeUndefined();
      }
    }
  });

  it('rubbers never sit in the only path of a pencil, and each blocks a double-headed tip', () => {
    for (const lv of special.filter((l) => l.rubbers)) {
      const rc = new Set<string>();
      for (const r of lv.rubbers!) for (const c of rubberCells(r)) rc.add(`${c.x},${c.y}`);
      const occ = buildOcc(lv.width, lv.height, lv.arrows, lv.rubbers);
      for (const a of lv.arrows) {
        const open = endsOf(a).filter((e) => tipRay(lv.width, lv.height, a, e).every((c) => !rc.has(`${c.x},${c.y}`)));
        expect(open.length, `level ${lv.level} pencil ${a.id}`).toBeGreaterThan(0);
      }
      for (const r of lv.rubbers!) {
        expect(r.id).toBeGreaterThanOrEqual(RUBBER_ID_BASE);
        const blocks = lv.arrows.some((a) => a.double && [0, 1].some((e) => memberCheck(lv.width, lv.height, occ, a, e as 0 | 1).blockerId === r.id));
        expect(blocks, `level ${lv.level} rubber ${r.id}`).toBe(true);
      }
    }
  });

  it('taped pairs: exactly two plain pencils, same direction, tape clear of faces and tips', () => {
    for (const lv of special) {
      const byId = new Map(lv.arrows.map((a) => [a.id, a]));
      for (const a of lv.arrows.filter((x) => x.tape !== undefined)) {
        const p = byId.get(a.tape!)!;
        expect(p.tape).toBe(a.id);
        expect(p.dir).toBe(a.dir);
        expect(a.double || p.double).toBeFalsy();
        const anchor = tapeAnchor(a, p)!;
        expect(anchor).not.toBeNull();
        expect(anchor.ia).toBeLessThan(a.cells.length - 1);
        expect(anchor.ib).toBeLessThan(p.cells.length - 1);
      }
    }
  });

  it('keeps curved pencils dominant on special levels', () => {
    const curved = special.reduce((s, l) => s + l.metrics.composition.curved, 0);
    const total = special.reduce((s, l) => s + l.arrows.length, 0);
    expect(curved / total).toBeGreaterThan(0.6);
  });
});

describe('rules: gameplay, solver and hints agree', () => {
  it('a taped pair moves together, and a failed try costs exactly one heart', () => {
    const lv = levels[M.tape.intro - 1];
    const st = new PuzzleState(lv);
    const pair = lv.arrows.filter((a) => a.tape !== undefined);
    expect(pair.length).toBe(2);
    const before = [...st.arrows.keys()];
    const r = st.tap(pair[0].id);
    expect(r.kind).toBe('blocked');
    expect(st.hearts).toBe(MAX_HEARTS - 1);
    expect([...st.arrows.keys()]).toEqual(before);
    // Clear the blocker, then the pair leaves together.
    const blocker = lv.arrows.find((a) => a.tape === undefined && st.checkMove(a.id)?.free)!;
    expect(st.tap(blocker.id).kind).toBe('escape');
    const ok = st.tap(pair[1].id);
    expect(ok.kind).toBe('escape');
    if (ok.kind === 'escape') expect(ok.arrows.map((a) => a.id).sort()).toEqual(pair.map((a) => a.id).sort());
    expect(st.arrows.has(pair[0].id) || st.arrows.has(pair[1].id)).toBe(false);
  });

  it('a double-headed pencil: the blocked tip costs a heart, the other end still works', () => {
    const lv = levels[M.double.intro - 1];
    const st = new PuzzleState(lv);
    const d = lv.arrows.find((a) => a.double)!;
    const [m0, m1] = [st.checkMove(d.id, 0)!, st.checkMove(d.id, 1)!];
    expect(m0.free).not.toBe(m1.free);
    const bad = m0.free ? 1 : 0;
    expect(st.tap(d.id, bad).kind).toBe('blocked');
    expect(st.hearts).toBe(MAX_HEARTS - 1);
    expect(st.tap(d.id, (1 - bad) as 0 | 1).kind).toBe('escape');
    expect(st.arrows.has(d.id)).toBe(false);
  });

  it('tapping a rubber does nothing and costs no heart; bumping into one costs a heart', () => {
    const lv = levels[M.rubber.intro - 1];
    const st = new PuzzleState(lv);
    const r = lv.rubbers![0];
    expect(st.grid.get(r.x, r.y)).toBe(r.id);
    expect(st.tap(r.id).kind).toBe('ignored');
    expect(st.hearts).toBe(MAX_HEARTS);
    const d = lv.arrows.find((a) => a.double)!;
    const into = ([0, 1] as const).find((e) => isRubberId(st.checkMove(d.id, e)!.members[0].blockerId))!;
    const res = st.tap(d.id, into);
    expect(res.kind).toBe('blocked');
    expect(st.hearts).toBe(MAX_HEARTS - 1);
    expect(st.arrows.has(d.id)).toBe(true);
    // A level is won with the rubbers still on the board.
    const sol = solve(lv.width, lv.height, [...st.arrows.values()], lv.rubbers);
    for (const mv of sol.moves) expect(st.tap(mv.id, mv.end).kind).toBe('escape');
    expect(st.won).toBe(true);
  });

  it('no legal move ever leads to a dead end, and every clear move (any hint) is safe', () => {
    // Random play on a sample of special levels: at every step, every clear
    // move keeps the board solvable, and taking any of them never strands it.
    const sample = special.filter((_, i) => i % 9 === 0);
    for (const lv of sample) {
      const rng = new Rng(lv.level * 7919);
      const st = new PuzzleState(lv);
      let guard = 0;
      while (!st.won && guard++ < 200) {
        const moves = st.freeMoves();
        expect(moves.length, `level ${lv.level}: stuck`).toBeGreaterThan(0);
        for (const mv of moves) {
          const after = [...st.arrows.values()].filter((a) => !groupOf(st.arrows, st.arrows.get(mv.id)!).includes(a));
          expect(solve(lv.width, lv.height, after, lv.rubbers).solvable, `level ${lv.level} move ${mv.id}/${mv.end}`).toBe(true);
        }
        // A random wrong tap on the way: never changes the board.
        const blocked = [...st.arrows.values()].find((a) => !st.checkMove(a.id, 0)!.free);
        if (blocked && rng.chance(0.2) && st.hearts > 1) {
          const n = st.arrows.size;
          st.tap(blocked.id, 0);
          expect(st.arrows.size).toBe(n);
        }
        const mv = moves[Math.floor(rng.next() * moves.length)];
        expect(st.tap(mv.id, mv.end).kind).toBe('escape');
      }
      expect(st.won, `level ${lv.level}`).toBe(true);
    }
  });
});

describe('determinism, timing and saves', () => {
  it('rebuilds special levels identically', () => {
    for (const lv of special.filter((_, i) => i % 23 === 0)) {
      const again = generateLevel(lv.level);
      expect(levelFingerprint(again)).toBe(levelFingerprint(lv));
      expect(again.rubbers).toEqual(lv.rubbers);
      expect(again.metrics).toEqual(lv.metrics);
    }
  });

  it('gives special mechanics a little more target time, classic levels none', () => {
    const base = { arrowCount: 10, depth: 4, forcedMoves: 3, initialFree: 2, avgLength: 3.5 };
    const none = complexityTargetTime({ ...base, special: { regular: 10, double: 0, rubber: 0, tape: 0, initialMoves: 2, trapEnds: 0, blockingRubbers: 0, linkedTapes: 0 } });
    expect(none).toBe(complexityTargetTime(base));
    const some = complexityTargetTime({ ...base, special: { regular: 7, double: 1, rubber: 1, tape: 1, initialMoves: 2, trapEnds: 1, blockingRubbers: 1, linkedTapes: 1 } });
    expect(some).toBeGreaterThan(none);
  });

  it('keeps the classic layouts a v3-era player already reached', () => {
    const d = SaveManager.migrate({ version: 3, currentLevel: 30, highestCompleted: 29, legacyUpTo: 0, v2UpTo: 0, levels: { '29': { stars: 3, best: 40 } } });
    expect(d.v3UpTo).toBe(30);
    expect(d.seenMechanics).toEqual([]);
    const s = Object.create(SaveManager.prototype) as SaveManager;
    s.data = d;
    expect(s.generatorVersionFor(30)).toBe(3);
    expect(s.generatorVersionFor(31)).toBe(GENERATOR_VERSION);
    const fresh = SaveManager.migrate({ version: 4, v3UpTo: 0, seenMechanics: ['double', 'nonsense'] });
    expect(fresh.seenMechanics).toEqual(['double']);
  });
});
